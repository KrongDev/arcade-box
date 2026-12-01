import { type LinkDeps } from '../../src/account/index.ts';
import { ApiError, type ApiClient, type SessionGrant } from '../../src/api/index.ts';

/**
 * 계정 흐름(연결·이어 하기·로그아웃·삭제) 테스트의 가짜 서버·세션·대기열 (link.test.ts, kakao.test.ts가 함께 쓴다).
 * 부른 것을 한 줄씩 calls에 남겨 차례를 본다. 서버 답은 answers로 바꾼다 (ApiError면 그 실패, 함수면 그 결과).
 */

export const grant: SessionGrant = { userId: 'user-account', token: 'tok-account', expiresAt: '2026-12-27T00:00:00.000Z' };
export const offline = () => new ApiError(0, 'network', '서버에 연결하지 못했어요');

type Answer = unknown | ApiError | (() => Promise<unknown>);

export function setup(
  opts: {
    answers?: Record<string, Answer>;
    flush?: boolean[];
    signIn?: LinkDeps['googleSignIn'];
    signOut?: LinkDeps['googleSignOut'];
    /** 카카오 로그인 (없으면 null: 카카오를 쓸 수 없는 곳) */
    kakao?: LinkDeps['kakao'];
    queueSize?: () => number;
    throttled?: () => boolean;
  } = {},
) {
  const calls: string[] = [];
  const answers: Record<string, Answer> = {
    'POST /v2/auth/nonce': { nonce: 'nonce-1' },
    'POST /v2/auth/link': { linked: true, providers: ['guest', 'google'] },
    'POST /v2/auth/link/resolve': grant,
    'POST /v2/auth/logout': { loggedOut: true },
    'DELETE /v2/me': { deleted: true },
    ...opts.answers,
  };
  const bodies: Array<{ what: string; body: unknown }> = [];
  const answer = async (what: string, body: unknown, auth: boolean | undefined) => {
    calls.push(`${what}${auth ? '' : ' (토큰 없음)'}`);
    bodies.push({ what, body });
    const a = answers[what];
    if (a instanceof ApiError) throw a;
    if (typeof a === 'function') return (a as () => Promise<unknown>)();
    if (a === undefined) throw new Error(`준비하지 않은 요청 ${what}`);
    return a;
  };
  const api: ApiClient = {
    get: async <T,>(path: string, o?: { auth?: boolean }) => (await answer(`GET ${path}`, undefined, o?.auth)) as T,
    post: async <T,>(path: string, body?: unknown, o?: { auth?: boolean }) => (await answer(`POST ${path}`, body, o?.auth)) as T,
    put: async () => {
      throw new Error('PUT은 부르지 않는다');
    },
    del: async <T,>(path: string, o?: { auth?: boolean }) => (await answer(`DELETE ${path}`, undefined, o?.auth)) as T,
  };
  const flushes = [...(opts.flush ?? [])];
  let clock = 0;
  let paused = 0;
  const deps: LinkDeps = {
    api,
    session: {
      async adopt(next) {
        calls.push(`session.adopt ${next.userId}`);
      },
      async reset() {
        calls.push('session.reset');
      },
      async ensure() {
        calls.push('session.ensure');
        return true;
      },
    },
    queue: {
      async flush() {
        calls.push('queue.flush');
        return flushes.length > 0 ? flushes.shift()! : true;
      },
      async pause() {
        calls.push('queue.pause');
        paused++;
        let done = false;
        return () => {
          if (done) return;
          done = true;
          paused--;
          calls.push('queue.resume');
        };
      },
      state: () => ({ size: opts.queueSize?.() ?? 0 }),
      throttled: () => opts.throttled?.() ?? false,
    },
    wait: async (ms) => {
      calls.push(`wait ${ms}`);
      clock += ms;
    },
    now: () => clock,
    googleSignIn:
      opts.signIn === undefined
        ? async (nonce) => {
            calls.push(`googleSignIn ${nonce}`);
            return { idToken: `dev:tester:${nonce}` };
          }
        : opts.signIn,
    googleSignOut:
      opts.signOut === undefined
        ? async () => {
            calls.push('googleSignOut');
          }
        : opts.signOut,
    kakao: opts.kakao ?? null,
    resetLocal: async () => void calls.push('resetLocal'),
    refreshMe: async () => (calls.push('refreshMe'), true),
  };
  return { deps, calls, bodies, paused: () => paused };
}

