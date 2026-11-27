import { ApiError, type ApiClient, type Provider, type SessionGrant } from '../api/index.ts';
import { accountStore } from './store.ts';

/**
 * 구글 연결, 이미 기록이 있는 계정, 로그아웃, 계정 삭제 (스펙 5.6, 계획 Task 14). 차례가 곧 규칙이다:
 *
 * - 연결: 대기열 비우기 → `POST /v2/auth/nonce` → 구글 로그인 창(받은 nonce로) → `POST /v2/auth/link`
 * - 이어 하기(충돌에서 "Google 계정 기록으로 이어 하기"): 대기열 멈춤 → `POST /v2/auth/link/resolve` → 새 세션 →
 *   기기의 보관 자료와 대기열 비우기 → 내 상태 다시 받기. 고르기 전에는 아무것도 바꾸지 않는다. 두 기록을 합치지 않는다
 * - 로그아웃: 대기열 비우기(못 보낸 판이 그 계정에 들어간 다음에) → 멈춤 → `POST /v2/auth/logout` → 세션과 비밀값 지움 →
 *   기기 비우기 → 새 손님
 * - 삭제: 멈춤 → `DELETE /v2/me` → 같은 차례 (버리는 것이라 대기열을 비우지 않는다)
 *
 * 서버가 받았다고 답한 뒤에야 기기의 것을 지운다. 답을 못 받으면 아무것도 지우지 않는다 (c3).
 * 세션을 바꾸는 동안에는 대기열을 멈춘다: 옛 세션으로 출발한 판이 401을 받고 다시 받은 세션(새 계정)으로 다시 가지 않게.
 *
 * ID 토큰은 저장하지 않는다. 충돌 창이 떠 있는 동안만 메모리에 두고(이어 하기에 같은 토큰을 다시 보낸다) 쓰고 나면 놓는다.
 * 토큰에서 이메일이나 이름을 꺼내지 않는다. 오류 글과 결과에도 넣지 않는다.
 */

/** 충돌 창에 보여 주는 한쪽 기록의 요약 */
export interface Summary {
  coins: number;
  games: number;
}

export type LinkResult =
  | { kind: 'linked' }
  /** 그 계정에 이미 기록이 있다. mine은 이 폰의 손님 기록, theirs는 Google 계정의 기록. useTheirs는 두 번 불러도 요청은 한 번이다 */
  | { kind: 'conflict'; mine: Summary; theirs: Summary; useTheirs(): Promise<boolean> }
  /** 이 Google 계정은 다른 계정이 연결된 기록에 붙어 있다 */
  | { kind: 'elsewhere' }
  | { kind: 'canceled' }
  | { kind: 'offline' }
  /** 이 기기·빌드에서는 Google 로그인을 쓸 수 없다 (로그인 기능이 없거나 설정값이 비었다) */
  | { kind: 'unavailable' }
  | { kind: 'error' };

/** 로그아웃·삭제의 결과. offline이면 연결된 뒤에 다시 하라고 알리고, error면 서버가 거절했다. 둘 다 아무것도 지우지 않았다 */
export type AccountResult = 'done' | 'offline' | 'error';

/** platform.googleSignIn의 모양. 설정값이 비어 쓸 수 없으면 code가 'not_configured'인 오류를 던진다 */
export type GoogleSignIn = (nonce: string) => Promise<{ idToken: string } | 'canceled'>;

export interface LinkDeps {
  api: ApiClient;
  session: {
    adopt(next: SessionGrant): Promise<void>;
    /** 세션과 기기 비밀값을 지운다 (다음 ensure가 새 비밀값으로 새 손님을 받는다) */
    reset(): Promise<void>;
    ensure(): Promise<boolean>;
  };
  queue: {
    /** 다 보냈으면 참 */
    flush(): Promise<boolean>;
    /** 보내는 중인 것을 기다리고 멈춘다. 돌려준 함수로 다시 연다 */
    pause(): Promise<() => void>;
    state(): { size: number };
  };
  /** 못 쓰는 곳이면 null (화면은 버튼을 숨긴다) */
  googleSignIn: GoogleSignIn | null;
  /** 기기의 보관 자료와 대기열을 비운다 (sync의 resetLocal) */
  resetLocal(): Promise<void>;
  refreshMe(): Promise<boolean>;
}

/** 서버에 닿지 못한 실패인지 (연결 없음, 시간 넘김, 앞단의 HTML 페이지) */
function unreachable(error: unknown): boolean {
  return error instanceof ApiError && (error.code === 'network' || error.code === 'bad_response');
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function readSummary(v: unknown): Summary | null {
  if (typeof v !== 'object' || v === null) return null;
  const { coins, games } = v as Record<string, unknown>;
  return isCount(coins) && isCount(games) ? { coins, games } : null;
}

const PROVIDERS: readonly string[] = ['guest', 'google', 'apple'] satisfies Provider[];

/**
 * 대기열을 다 보내고 멈춘다. 비운 뒤 멈추기를 기다리는 사이 새 항목이 들어왔으면 다시 연 뒤 한 번 더 보낸다.
 * 보내지 못했으면(연결 없음) null이고 멈추지 않는다.
 */
async function drainAndPause(queue: LinkDeps['queue']): Promise<(() => void) | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!(await queue.flush())) return null;
    const resume = await queue.pause();
    if (queue.state().size === 0) return resume;
    resume();
  }
  return null;
}

/** 서버가 앞 계정을 끝냈다 (로그아웃, 삭제): 세션과 비밀값, 기기의 보관 자료와 대기열을 비우고 새 손님이 된다 */
async function becomeNewGuest(deps: LinkDeps, resume: () => void): Promise<void> {
  try {
    await deps.session.reset().catch(() => undefined);
    await deps.resetLocal();
  } finally {
    resume();
  }
  // 새 손님을 받지 못하면(그 순간 연결이 끊김) 다음에 연결될 때 받는다
  if (await deps.session.ensure()) await deps.refreshMe();
}

export async function linkGoogle(deps: LinkDeps): Promise<LinkResult> {
  const signIn = deps.googleSignIn;
  if (!signIn) return { kind: 'unavailable' };
  // 못 보낸 판이 지금 계정(손님)에 먼저 들어가게 한다. 보내지 못하면 로그인 창도 띄우지 않는다
  if (!(await deps.queue.flush())) return { kind: 'offline' };

  let nonce: string;
  try {
    const answer = await deps.api.post<{ nonce?: unknown } | null>('/v2/auth/nonce', undefined, { auth: true });
    if (typeof answer?.nonce !== 'string' || answer.nonce === '') return { kind: 'error' };
    nonce = answer.nonce;
  } catch (error) {
    return { kind: unreachable(error) ? 'offline' : 'error' };
  }

  let signed: { idToken: string } | 'canceled';
  try {
    signed = await signIn(nonce);
  } catch (error) {
    // 오류의 글은 버린다 (부품이 넣은 글에 무엇이 들었는지 모른다). 설정이 빈 것만 가른다
    const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
    return { kind: code === 'not_configured' ? 'unavailable' : 'error' };
  }
  if (signed === 'canceled') return { kind: 'canceled' };
  // 이어 하기에 같은 토큰을 다시 보낸다. 끝나면(이어 하기가 되거나 이 결과를 버리면) 놓는다
  let idToken: string | null = signed.idToken;

  try {
    const answer = await deps.api.post<{ providers?: unknown } | null>('/v2/auth/link', { provider: 'google', idToken }, { auth: true });
    idToken = null;
    const providers = Array.isArray(answer?.providers) ? answer.providers.filter((p): p is string => typeof p === 'string' && PROVIDERS.includes(p)) : null;
    // 연결한 것이 바로 보이게 한다 (내 상태를 받지 못해도)
    if (providers) accountStore.set((s) => ({ ...s, providers }));
    await deps.refreshMe();
    return { kind: 'linked' };
  } catch (error) {
    if (error instanceof ApiError && error.status === 409 && error.code === 'link_conflict') {
      const mine = readSummary(error.detail?.device);
      const theirs = readSummary(error.detail?.account);
      if (!mine || !theirs) return { kind: 'error' };
      let choosing: Promise<boolean> | null = null;
      let done = false;
      const useTheirs = (): Promise<boolean> => {
        if (done) return Promise.resolve(true);
        choosing ??= resolveConflict().finally(() => (choosing = null));
        return choosing;
      };
      const resolveConflict = async (): Promise<boolean> => {
        if (idToken === null) return false;
        const resume = await deps.queue.pause();
        let next: SessionGrant;
        try {
          next = await deps.api.post<SessionGrant>('/v2/auth/link/resolve', { provider: 'google', idToken }, { auth: true });
        } catch {
          resume();
          return false;
        }
        idToken = null;
        done = true;
        try {
          // 새 세션을 저장하지 못해도 이 실행에서는 새 세션이다. 다음에 켤 때는 같은 기기 비밀값으로 그 계정의 세션을 받는다
          await deps.session.adopt(next).catch(() => undefined);
          await deps.resetLocal();
        } finally {
          resume();
        }
        await deps.refreshMe();
        return true;
      };
      return { kind: 'conflict', mine, theirs, useTheirs };
    }
    idToken = null;
    if (error instanceof ApiError && error.status === 409 && error.code === 'linked_elsewhere') return { kind: 'elsewhere' };
    return { kind: unreachable(error) ? 'offline' : 'error' };
  }
}

export async function logout(deps: LinkDeps): Promise<AccountResult> {
  // 못 보낸 판의 코인이 그 계정에 들어간 다음에 로그아웃한다. 보내지 못하면 로그아웃하지 않고 알린다
  const resume = await drainAndPause(deps.queue);
  if (!resume) return 'offline';
  try {
    await deps.api.post('/v2/auth/logout', undefined, { auth: true });
  } catch (error) {
    resume();
    return unreachable(error) ? 'offline' : 'error';
  }
  await becomeNewGuest(deps, resume);
  return 'done';
}

/** 계정 삭제 (연결한 사람) · 내 기록 지우기 (손님). 서버에서 같은 일이다 */
export async function deleteAccount(deps: LinkDeps): Promise<AccountResult> {
  const resume = await deps.queue.pause();
  try {
    await deps.api.del('/v2/me', { auth: true });
  } catch (error) {
    resume();
    return unreachable(error) ? 'offline' : 'error';
  }
  await becomeNewGuest(deps, resume);
  return 'done';
}
