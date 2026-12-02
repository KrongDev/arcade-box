import { ApiError, type ApiClient, type Provider, type SessionGrant } from '../api/index.ts';
import type { KakaoAccountFns } from '../platform/types.ts';
import { readMe } from '../sync/index.ts';
import { accountStore } from './store.ts';

/**
 * 구글·카카오 연결, 이미 기록이 있는 계정, 로그아웃, 계정 삭제 (스펙 5.6, 계획 Task 14, 광고·카카오 설계 5.2). 차례가 곧 규칙이다.
 * 카카오는 구글과 같은 차례·같은 서버 경로이고 `provider`만 다르다. 한 기록에는 둘 가운데 하나만 잇는다 (buttons.ts, 서버는 `409 already_linked` → 'error'):
 *
 * - 연결: 대기열 비우기 → `POST /v2/auth/nonce` → 그 공급자의 로그인 창(받은 nonce로) → `POST /v2/auth/link`
 * - 이어 하기(충돌에서 "Google 계정 기록으로 이어 하기"): 대기열 멈춤 → `POST /v2/auth/link/resolve` → 새 세션 →
 *   기기의 보관 자료와 대기열 비우기 → 내 상태 다시 받기. 고르기 전에는 아무것도 바꾸지 않는다. 두 기록을 합치지 않는다
 * - 로그아웃: 대기열 비우기(못 보낸 판이 그 계정에 들어간 다음에) → 멈춤 → `POST /v2/auth/logout` → 구글·카카오 부품 로그아웃(기다리지 않음) →
 *   세션과 비밀값 지움 → 기기 비우기 → 새 손님
 * - 삭제: 멈춤 → `DELETE /v2/me` → 같은 차례 (버리는 것이라 대기열을 비우지 않는다). 카카오 연결 끊기는 서버가 하므로 앱은 카카오를 부르지 않는다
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
  /** 손님에게 아무것도 없어서 묻지 않고 Google 계정 기록으로 이어 했다 (새 폰에서 예전 계정으로 로그인) */
  | { kind: 'continued' }
  /** 다시 해도 소용없는 거절로 끝났다 (로그인이 끝남 등). 처음부터 다시 로그인해야 한다 */
  | { kind: 'restart' }
  /** 그 계정에 이미 기록이 있다. mine은 이 폰의 손님 기록, theirs는 Google 계정의 기록. useTheirs는 두 번 불러도 요청은 한 번이다 */
  | { kind: 'conflict'; mine: Summary; theirs: Summary; useTheirs(): Promise<ResolveResult> }
  /** 이 Google 계정은 다른 계정이 연결된 기록에 붙어 있다 */
  | { kind: 'elsewhere' }
  | { kind: 'canceled' }
  | { kind: 'offline' }
  /** 이 기기·빌드에서는 Google 로그인을 쓸 수 없다 (로그인 기능이 없거나 설정값이 비었다) */
  | { kind: 'unavailable' }
  /** 이 폰에 Google 계정이 없다 (기다려도 안 된다: 폰 설정에서 계정을 더해야 한다) */
  | { kind: 'noAccount' }
  /** 구글 로그인 창이 사용자가 닫지 않았는데 실패했다 (Google Play 서비스가 설정 오류를 취소로 알린 것 등) */
  | { kind: 'googleFailed' }
  /** 카카오 로그인 창이 사용자가 닫지 않았는데 실패했다 (카카오의 글은 싣지 않는다) */
  | { kind: 'kakaoFailed' }
  /** 못 보낸 판을 판 사이 3초 규칙에 맞춰 보내다가 30초가 지났다. 잠시 뒤 다시 하면 된다 */
  | { kind: 'slow' }
  /** 쓰는 도중 서버가 그 로그인을 꺼 두었다 (403 feature_off, 카카오 스위치). 화면은 목록을 다시 받아 버튼을 숨긴다 */
  | { kind: 'off' }
  | { kind: 'error' };

/** 로그아웃·삭제의 결과. offline이면 연결된 뒤에 다시 하라고 알리고, error면 서버가 거절했다. 둘 다 아무것도 지우지 않았다 */
export type AccountResult = 'done' | 'offline' | 'slow' | 'error';

/** 연결·로그아웃이 화면에 알리는 진행: 'sending'은 못 보낸 판을 판 사이 간격을 두며 보내는 중 (기다리기 시작할 때 한 번) */
export type AccountProgress = 'sending';

/**
 * 이어 하기의 결과. 'offline'은 연결 문제·서버 오류라 같은 토큰으로 다시 해 볼 수 있다.
 * 'restart'는 다시 해도 소용없는 거절(nonce가 끝남·이미 쓰임, 그사이 계정이 지워짐 등)이라 토큰을 놓았다: 처음부터 다시 로그인해야 한다
 */
export type ResolveResult = 'done' | 'offline' | 'restart';

/** platform.googleSignIn의 모양. 설정값이 비어 쓸 수 없으면 code가 'not_configured'인 오류를 던진다 */
export type GoogleSignIn = (nonce: string) => Promise<{ idToken: string } | 'canceled'>;

/** 앱이 잇는 로그인 공급자 (손님·애플은 연결 버튼이 없다) */
export type LinkProvider = Extract<Provider, 'google' | 'kakao'>;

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
    /** 남은 것이 판 사이 3초 규칙 때문에 기다리는 것인지 (연결 문제가 아니다) */
    throttled(): boolean;
  };
  /** 못 쓰는 곳이면 null (화면은 버튼을 숨긴다) */
  googleSignIn: GoogleSignIn | null;
  /** 구글 로그인 부품이 기억한 로그인 상태를 지운다 (platform.googleSignOut). 부품을 쓰지 않는 곳이면 null */
  googleSignOut: (() => Promise<void>) | null;
  /** 카카오 로그인 (platform.kakao). 키가 비었거나 부품이 없는 껍데기면 null (화면은 버튼을 숨긴다) */
  kakao: KakaoAccountFns | null;
  /** 기기의 보관 자료와 대기열을 비운다 (sync의 resetLocal) */
  resetLocal(): Promise<void>;
  refreshMe(): Promise<boolean>;
  /** 기다린다 (판 사이 간격). 없으면 setTimeout */
  wait?: (ms: number) => Promise<void>;
  /** 지금 시각(ms). 기다림의 상한을 잰다. 없으면 Date.now */
  now?: () => number;
}

/** 판 사이 간격을 두며 기다릴 때 한 번에 기다리는 시간 (대기열의 TOO_FAST_DELAY_MS와 같다) */
const THROTTLE_WAIT_MS = 3500;
/** 못 보낸 판을 보내며 기다리는 상한. 넘으면 멈추고 잠시 뒤 다시 하라고 알린다 */
const SEND_ALL_LIMIT_MS = 30_000;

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

const PROVIDERS: readonly string[] = ['guest', 'google', 'kakao', 'apple'] satisfies Provider[];

/**
 * 못 보낸 것을 모두 보낸다. 판 사이 3초 규칙(too_fast)으로 남은 것은 연결 문제가 아니라서 다 갈 때까지 기다린다:
 * 기다리기 시작할 때 progress('sending')를 한 번 부르고, 30초가 넘으면 'slow'. 연결 실패·서버 오류로 남았으면 'offline'.
 */
async function sendAll(deps: LinkDeps, progress?: (p: AccountProgress) => void): Promise<'sent' | 'offline' | 'slow'> {
  const now = deps.now ?? Date.now;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = now() + SEND_ALL_LIMIT_MS;
  let told = false;
  for (;;) {
    if (await deps.queue.flush()) return 'sent';
    if (!deps.queue.throttled()) return 'offline';
    if (now() + THROTTLE_WAIT_MS > deadline) return 'slow';
    if (!told) {
      told = true;
      progress?.('sending');
    }
    await wait(THROTTLE_WAIT_MS);
  }
}

/**
 * 대기열을 다 보내고 멈춘다. 비운 뒤 멈추기를 기다리는 사이 새 항목이 들어왔으면 다시 연 뒤 한 번 더 보낸다.
 * 보내지 못했으면(연결 없음, 너무 오래 걸림) 그 까닭을 주고 멈추지 않는다.
 */
async function drainAndPause(deps: LinkDeps, progress?: (p: AccountProgress) => void): Promise<(() => void) | 'offline' | 'slow'> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const sent = await sendAll(deps, progress);
    if (sent !== 'sent') return sent;
    const resume = await deps.queue.pause();
    if (deps.queue.state().size === 0) return resume;
    resume();
  }
  return 'offline';
}

/**
 * 부품의 로그인 상태를 지운다: 다음 로그인에서 계정을 다시 고를 수 있게.
 * 기다리지 않는다. 실패하거나 끝나지 않아도 로그아웃·삭제는 끝난다 (서버에서는 이미 끝났다)
 */
function forget(signOut: (() => Promise<void>) | null | undefined): void {
  if (!signOut) return;
  try {
    void signOut().catch(() => undefined);
  } catch {
    // 부품이 곧바로 던져도 이어 간다
  }
}

/**
 * 서버가 앞 계정을 끝냈다 (로그아웃, 삭제): 부품의 로그인 상태를 지우고, 세션과 비밀값, 기기의 보관 자료와 대기열을 비우고 새 손님이 된다.
 * 삭제도 구글 로그인 상태를 지운다: 연결이 서버에서 지워졌으니 이 폰이 그 계정을 기억할 까닭이 없다 (손님의 "내 기록 지우기"에서는 지울 것이 없어 아무 일도 없다).
 * 카카오는 로그아웃 때만 부른다 (signOutKakao): 계정을 지우면 서버가 카카오 연결을 끊는다 (광고·카카오 설계 5.2)
 */
async function becomeNewGuest(deps: LinkDeps, resume: () => void, opts: { signOutKakao: boolean }): Promise<void> {
  forget(deps.googleSignOut);
  const kakao = deps.kakao;
  if (opts.signOutKakao && kakao) forget(() => kakao.signOut());
  try {
    await deps.session.reset().catch(() => undefined);
    await deps.resetLocal();
  } finally {
    resume();
  }
  // 새 손님을 받지 못하면(그 순간 연결이 끊김) 다음에 연결될 때 받는다
  if (await deps.session.ensure()) await deps.refreshMe();
}

/** 그 공급자의 로그인 창. 못 쓰는 곳이면 null */
function signInOf(deps: LinkDeps, provider: LinkProvider): GoogleSignIn | null {
  const kakao = deps.kakao;
  if (provider === 'kakao') return kakao ? (nonce) => kakao.signIn(nonce) : null;
  return deps.googleSignIn;
}

/** 로그인 창의 실패를 결과로 바꾼다. 오류의 글은 버린다 (부품이 넣은 글에 무엇이 들었는지 모른다): 설정이 빈 것, (구글) 계정이 없는 것만 가른다 */
function signInFailure(provider: LinkProvider, error: unknown): LinkResult {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  if (code === 'not_configured') return { kind: 'unavailable' };
  if (provider === 'kakao') return { kind: 'kakaoFailed' };
  return { kind: code === 'no_account' ? 'noAccount' : 'googleFailed' };
}

/** 구글 또는 카카오로 로그인해 지금 기록(손님)에 잇는다. 이미 기록이 있는 계정이면 충돌을 주고 고르게 한다 */
export async function linkAccount(deps: LinkDeps, provider: LinkProvider, progress?: (p: AccountProgress) => void): Promise<LinkResult> {
  const signIn = signInOf(deps, provider);
  if (!signIn) return { kind: 'unavailable' };
  // 못 보낸 판이 지금 계정(손님)에 먼저 들어가게 한다. 보내지 못하면 로그인 창도 띄우지 않는다
  const sent = await sendAll(deps, progress);
  if (sent !== 'sent') return { kind: sent };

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
    return signInFailure(provider, error);
  }
  if (signed === 'canceled') return { kind: 'canceled' };
  // 이어 하기에 같은 토큰을 다시 보낸다. 끝나면(이어 하기가 되거나 이 결과를 버리면) 놓는다
  let idToken: string | null = signed.idToken;

  try {
    const answer = await deps.api.post<{ providers?: unknown } | null>('/v2/auth/link', { provider, idToken }, { auth: true });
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
      let choosing: Promise<ResolveResult> | null = null;
      let ended: ResolveResult | null = null;
      const continueWithAccount = (): Promise<ResolveResult> => {
        if (ended) return Promise.resolve(ended);
        choosing ??= resolveConflict().finally(() => (choosing = null));
        return choosing;
      };
      const resolveConflict = async (): Promise<ResolveResult> => {
        if (idToken === null) return 'restart';
        const resume = await deps.queue.pause();
        let next: SessionGrant;
        try {
          next = await deps.api.post<SessionGrant>('/v2/auth/link/resolve', { provider, idToken }, { auth: true });
        } catch (error) {
          resume();
          // 연결 문제·서버 오류는 같은 토큰으로 다시 해 볼 수 있다. 그 밖의 거절은 다시 해도 소용없어 토큰을 놓는다
          if (unreachable(error) || (error instanceof ApiError && error.retryable)) {
            // 서버는 했는데 답만 잃었을 수 있다: 내 상태를 다시 받아 보면 세션이 계정이 바뀐 것을 알아채 기기를 맞춘다
            if (unreachable(error)) await deps.refreshMe().catch(() => false);
            return 'offline';
          }
          idToken = null;
          ended = 'restart';
          return 'restart';
        }
        idToken = null;
        ended = 'done';
        try {
          // 새 세션을 저장하지 못해도 이 실행에서는 새 세션이다. 다음에 켤 때는 같은 기기 비밀값으로 그 계정의 세션을 받는다
          await deps.session.adopt(next).catch(() => undefined);
          await deps.resetLocal();
        } finally {
          resume();
        }
        await deps.refreshMe();
        return 'done';
      };
      // 손님에게 정말 아무것도 없으면 묻지 않고 이어 한다 (빈 손님에게 "지워져요" 경고는 지나치다). 판단할 수 없으면 묻는다
      if (mine.coins === 0 && mine.games === 0 && (await guestIsEmpty(deps.api))) {
        const result = await continueWithAccount();
        if (result === 'done') return { kind: 'continued' };
        if (result === 'restart') return { kind: 'restart' };
      }
      return { kind: 'conflict', mine, theirs, useTheirs: continueWithAccount };
    }
    idToken = null;
    if (error instanceof ApiError && error.status === 409 && error.code === 'linked_elsewhere') return { kind: 'elsewhere' };
    if (error instanceof ApiError && error.status === 403 && error.code === 'feature_off') return { kind: 'off' };
    return { kind: unreachable(error) ? 'offline' : 'error' };
  }
}

/**
 * 지금 손님에게 정말 아무것도 없는지 (엄격하게): 방금 받은 내 상태에서 잔액 0, 가진 것 없음, 모든 순위표 기록이 비어 있음.
 * 받지 못했거나 모양이 틀리면 거짓 (모르면 묻는다). 못 보낸 판은 연결 전에 이미 다 보냈다
 */
async function guestIsEmpty(api: ApiClient): Promise<boolean> {
  try {
    const me = readMe(await api.get<unknown>('/v2/me', { auth: true }));
    if (!me) return false;
    const noRecords = Object.values(me.boards).every((b) => b.best === null && b.bestSeconds === null && !b.cleared);
    return me.balance === 0 && me.owned.length === 0 && noRecords;
  } catch {
    return false;
  }
}

export async function logout(deps: LinkDeps, progress?: (p: AccountProgress) => void): Promise<AccountResult> {
  // 못 보낸 판의 코인이 그 계정에 들어간 다음에 로그아웃한다. 보내지 못하면 로그아웃하지 않고 알린다
  const resume = await drainAndPause(deps, progress);
  if (typeof resume !== 'function') return resume;
  try {
    await deps.api.post('/v2/auth/logout', undefined, { auth: true });
  } catch (error) {
    resume();
    if (!unreachable(error)) return 'error';
    // 서버는 로그아웃했는데 답만 잃었을 수 있다: 내 상태를 다시 받아 보면 세션이 새 손님이 된 것을 알아채 기기를 맞춘다
    await deps.refreshMe().catch(() => false);
    return 'offline';
  }
  await becomeNewGuest(deps, resume, { signOutKakao: true });
  return 'done';
}

/** 계정 삭제 (연결한 사람) · 내 기록 지우기 (손님). 서버에서 같은 일이다 */
export async function deleteAccount(deps: LinkDeps): Promise<AccountResult> {
  const resume = await deps.queue.pause();
  try {
    await deps.api.del('/v2/me', { auth: true });
  } catch (error) {
    resume();
    if (!unreachable(error)) return 'error';
    // 서버는 지웠는데 답만 잃었을 수 있다: 내 상태를 다시 받아 보면 세션이 새 손님이 된 것을 알아채 기기를 맞춘다
    await deps.refreshMe().catch(() => false);
    return 'offline';
  }
  await becomeNewGuest(deps, resume, { signOutKakao: false });
  return 'done';
}

/**
 * 서버에서 계정이 바뀐 것을 세션이 알았을 때 (session의 onSwitched: 이어 하기·로그아웃·삭제의 답을 잃었거나 다른 폰에서 계정을 지움).
 * 앞 계정 때 넣은 판이 새 사용자에게 가지 않게 대기열을 멈추고, 기기의 보관 자료와 대기열을 비운 뒤 새 사용자의 내 상태를 받는다 (스펙 5.7).
 */
export async function followAccountSwitch(deps: Pick<LinkDeps, 'queue' | 'resetLocal' | 'refreshMe'>): Promise<void> {
  const resume = await deps.queue.pause();
  try {
    await deps.resetLocal();
  } finally {
    resume();
  }
  await deps.refreshMe();
}
