import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountStore, deleteAccount, linkGoogle, logout, type LinkDeps } from '../../src/account/index.ts';
import { ApiError, type ApiClient, type SessionGrant } from '../../src/api/index.ts';

/**
 * 구글 연결, 이미 기록이 있는 계정, 로그아웃, 계정 삭제 (스펙 5.6, 계획 Task 14).
 * 차례가 곧 규칙이라서, 부른 것을 한 줄로 남겨 차례를 본다.
 * 서버 답을 받지 못하면 기기의 것을 아무것도 지우지 않는다 (c3).
 */

const grant: SessionGrant = { userId: 'user-account', token: 'tok-account', expiresAt: '2026-12-27T00:00:00.000Z' };
const offline = () => new ApiError(0, 'network', '서버에 연결하지 못했어요');

type Answer = unknown | ApiError | (() => Promise<unknown>);

function setup(opts: { answers?: Record<string, Answer>; flush?: boolean[]; signIn?: LinkDeps['googleSignIn']; queueSize?: () => number } = {}) {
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
    get: async () => {
      throw new Error('GET은 부르지 않는다');
    },
    post: async <T,>(path: string, body?: unknown, o?: { auth?: boolean }) => (await answer(`POST ${path}`, body, o?.auth)) as T,
    put: async () => {
      throw new Error('PUT은 부르지 않는다');
    },
    del: async <T,>(path: string, o?: { auth?: boolean }) => (await answer(`DELETE ${path}`, undefined, o?.auth)) as T,
  };
  const flushes = [...(opts.flush ?? [])];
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
    },
    googleSignIn:
      opts.signIn === undefined
        ? async (nonce) => {
            calls.push(`googleSignIn ${nonce}`);
            return { idToken: `dev:tester:${nonce}` };
          }
        : opts.signIn,
    resetLocal: async () => void calls.push('resetLocal'),
    refreshMe: async () => (calls.push('refreshMe'), true),
  };
  return { deps, calls, bodies, paused: () => paused };
}

test('linkGoogle: 대기열 비우기 → nonce → 로그인 창(받은 nonce로) → link 차례로 부른다', async () => {
  const t = setup();
  const result = await linkGoogle(t.deps);
  assert.deepEqual(result, { kind: 'linked' });
  assert.deepEqual(t.calls, ['queue.flush', 'POST /v2/auth/nonce', 'googleSignIn nonce-1', 'POST /v2/auth/link', 'refreshMe']);
  assert.deepEqual(t.bodies.find((b) => b.what === 'POST /v2/auth/link')?.body, { provider: 'google', idToken: 'dev:tester:nonce-1' });
  assert.deepEqual(accountStore.get().providers, ['guest', 'google'], '연결한 것이 화면에 바로 보인다 (내 상태를 받지 못해도)');
  accountStore.set({ userId: null, providers: [] });
});

test('linkGoogle: 로그인 창을 닫으면 canceled이고 서버의 link를 부르지 않는다', async () => {
  const t = setup({
    signIn: async () => {
      t.calls.push('googleSignIn');
      return 'canceled';
    },
  });
  assert.deepEqual(await linkGoogle(t.deps), { kind: 'canceled' });
  assert.deepEqual(t.calls, ['queue.flush', 'POST /v2/auth/nonce', 'googleSignIn']);
});

test('linkGoogle: 409 link_conflict면 양쪽 요약을 주고, useTheirs를 부르기 전에는 아무것도 바뀌지 않는다', async () => {
  const conflict = new ApiError(409, 'link_conflict', '이미 다른 기록이 있는 계정이에요', { account: { coins: 5400, games: 3 }, device: { coins: 120, games: 1 } });
  const t = setup({ answers: { 'POST /v2/auth/link': conflict } });
  const result = await linkGoogle(t.deps);
  assert.equal(result.kind, 'conflict');
  if (result.kind !== 'conflict') return;
  assert.deepEqual(result.mine, { coins: 120, games: 1 });
  assert.deepEqual(result.theirs, { coins: 5400, games: 3 });
  assert.deepEqual(t.calls, ['queue.flush', 'POST /v2/auth/nonce', 'googleSignIn nonce-1', 'POST /v2/auth/link'], '세션·기기 자료·대기열을 건드리지 않았다');
  assert.equal(t.paused(), 0, '대기열도 멈춰 두지 않는다 (취소하면 손님 그대로)');
});

test('linkGoogle: 요약의 모양이 틀린 충돌 답은 error (모르는 값으로 창을 띄우지 않는다)', async () => {
  const t = setup({ answers: { 'POST /v2/auth/link': new ApiError(409, 'link_conflict', 'x', { account: { coins: 'many' } }) } });
  assert.deepEqual(await linkGoogle(t.deps), { kind: 'error' });
});

test('useTheirs: resolve → 새 세션으로 바꿈 → 기기의 보관 자료와 대기열을 비움 → 내 상태를 다시 받음', async () => {
  const conflict = new ApiError(409, 'link_conflict', 'x', { account: { coins: 5400, games: 3 }, device: { coins: 120, games: 1 } });
  const t = setup({ answers: { 'POST /v2/auth/link': conflict } });
  const result = await linkGoogle(t.deps);
  assert.equal(result.kind, 'conflict');
  if (result.kind !== 'conflict') return;
  t.calls.length = 0;
  // 두 번 눌러도 요청은 한 번이다
  const [a, b] = await Promise.all([result.useTheirs(), result.useTheirs()]);
  assert.equal(a, true);
  assert.equal(b, true);
  assert.deepEqual(t.calls, ['queue.pause', 'POST /v2/auth/link/resolve', 'session.adopt user-account', 'resetLocal', 'queue.resume', 'refreshMe']);
  assert.deepEqual(t.bodies.find((x) => x.what === 'POST /v2/auth/link/resolve')?.body, { provider: 'google', idToken: 'dev:tester:nonce-1' });
  // 이미 끝났으면 다시 보내지 않는다
  assert.equal(await result.useTheirs(), true);
  assert.equal(t.calls.filter((c) => c === 'POST /v2/auth/link/resolve').length, 1);
});

test('useTheirs: 연결이 없으면 false이고 세션·기기 자료를 바꾸지 않는다. 대기열은 다시 연다', async () => {
  const conflict = new ApiError(409, 'link_conflict', 'x', { account: { coins: 5400, games: 3 }, device: { coins: 120, games: 1 } });
  const t = setup({ answers: { 'POST /v2/auth/link': conflict, 'POST /v2/auth/link/resolve': offline() } });
  const result = await linkGoogle(t.deps);
  if (result.kind !== 'conflict') return assert.fail('충돌이어야 한다');
  t.calls.length = 0;
  assert.equal(await result.useTheirs(), false);
  assert.deepEqual(t.calls, ['queue.pause', 'POST /v2/auth/link/resolve', 'queue.resume']);
  assert.equal(t.paused(), 0);
});

test('linkGoogle: 409 linked_elsewhere면 elsewhere', async () => {
  const t = setup({ answers: { 'POST /v2/auth/link': new ApiError(409, 'linked_elsewhere', 'x') } });
  assert.deepEqual(await linkGoogle(t.deps), { kind: 'elsewhere' });
  assert.ok(!t.calls.includes('refreshMe'));
});

test('linkGoogle: 로그인 기능이 없거나(null) 설정이 비어 로그인 창이 실패하면 unavailable·error로 알린다', async () => {
  const none = setup({ signIn: null });
  assert.deepEqual(await linkGoogle(none.deps), { kind: 'unavailable' });
  assert.deepEqual(none.calls, [], '서버를 부르지 않는다');
  const unconfigured = setup({
    signIn: async () => {
      throw Object.assign(new Error('구글 로그인 설정(googleWebClientId)이 비어 있어요'), { code: 'not_configured' });
    },
  });
  assert.deepEqual(await linkGoogle(unconfigured.deps), { kind: 'unavailable' });
  const broken = setup({
    signIn: async () => {
      throw new Error('구글 로그인을 하지 못했어요');
    },
  });
  assert.deepEqual(await linkGoogle(broken.deps), { kind: 'error' });
  assert.ok(!broken.calls.includes('POST /v2/auth/link'));
});

test('logout: 대기열을 비우고 서버에 알리고 세션을 지우고 기기를 비운 뒤 새 비밀값으로 손님이 된다', async () => {
  const t = setup();
  assert.equal(await logout(t.deps), 'done');
  assert.deepEqual(t.calls, ['queue.flush', 'queue.pause', 'POST /v2/auth/logout', 'session.reset', 'resetLocal', 'queue.resume', 'session.ensure', 'refreshMe']);
});

test('logout: 비운 뒤 멈추는 사이에 새 항목이 들어오면 다시 비우고 멈춘다', async () => {
  let size = 1;
  const t = setup({ queueSize: () => size });
  const flush = t.deps.queue.flush;
  t.deps.queue.flush = async () => {
    const ok = await flush();
    // 두 번째 비우기에서 남은 것이 모두 갔다
    if (t.calls.filter((c) => c === 'queue.flush').length === 2) size = 0;
    return ok;
  };
  assert.equal(await logout(t.deps), 'done');
  assert.deepEqual(t.calls.slice(0, 5), ['queue.flush', 'queue.pause', 'queue.resume', 'queue.flush', 'queue.pause']);
});

test('deleteAccount: DELETE /v2/me 뒤 같은 차례 (대기열은 비우지 않고 멈추기만 한다)', async () => {
  const t = setup();
  assert.equal(await deleteAccount(t.deps), 'done');
  assert.deepEqual(t.calls, ['queue.pause', 'DELETE /v2/me', 'session.reset', 'resetLocal', 'queue.resume', 'session.ensure', 'refreshMe']);
});

test('연결이 없으면 linkGoogle·logout·deleteAccount는 offline이고 기기의 것을 지우지 않는다', async () => {
  const destructive = ['session.adopt', 'session.reset', 'resetLocal'];
  const touched = (calls: string[]) => calls.filter((c) => destructive.some((d) => c.startsWith(d)));

  // 대기열을 비우지 못하면 로그인 창도 띄우지 않는다
  const linkNoQueue = setup({ flush: [false] });
  assert.deepEqual(await linkGoogle(linkNoQueue.deps), { kind: 'offline' });
  assert.deepEqual(linkNoQueue.calls, ['queue.flush']);
  const linkNoNonce = setup({ answers: { 'POST /v2/auth/nonce': offline() } });
  assert.deepEqual(await linkGoogle(linkNoNonce.deps), { kind: 'offline' });
  assert.ok(!linkNoNonce.calls.some((c) => c.startsWith('googleSignIn')));
  const linkNoLink = setup({ answers: { 'POST /v2/auth/link': offline() } });
  assert.deepEqual(await linkGoogle(linkNoLink.deps), { kind: 'offline' });
  assert.deepEqual(touched(linkNoLink.calls), []);

  const logoutNoQueue = setup({ flush: [false] });
  assert.equal(await logout(logoutNoQueue.deps), 'offline');
  assert.deepEqual(logoutNoQueue.calls, ['queue.flush'], '못 보낸 판이 있으면 로그아웃하지 않는다');
  const logoutNoServer = setup({ answers: { 'POST /v2/auth/logout': offline() } });
  assert.equal(await logout(logoutNoServer.deps), 'offline');
  assert.deepEqual(touched(logoutNoServer.calls), []);
  assert.equal(logoutNoServer.paused(), 0, '대기열을 다시 연다');

  const deleteNoServer = setup({ answers: { 'DELETE /v2/me': offline() } });
  assert.equal(await deleteAccount(deleteNoServer.deps), 'offline');
  assert.deepEqual(touched(deleteNoServer.calls), []);
  assert.equal(deleteNoServer.paused(), 0);

  // 서버가 거절한 것(연결 문제가 아님)은 error이고, 역시 아무것도 지우지 않는다
  const refused = setup({ answers: { 'POST /v2/auth/logout': new ApiError(409, 'guest_cannot_logout', 'x'), 'DELETE /v2/me': new ApiError(500, 'internal', 'x') } });
  assert.equal(await logout(refused.deps), 'error');
  assert.equal(await deleteAccount(refused.deps), 'error');
  assert.deepEqual(touched(refused.calls), []);
});

test('ID 토큰은 link·resolve 요청에만 실리고 오류 글이나 결과에 남지 않는다', async () => {
  const conflict = new ApiError(409, 'link_conflict', 'x', { account: { coins: 1, games: 1 }, device: { coins: 0, games: 0 } });
  const t = setup({ answers: { 'POST /v2/auth/link': conflict } });
  const result = await linkGoogle(t.deps);
  assert.ok(!JSON.stringify(result).includes('dev:tester'), '결과 객체에 토큰이 보이지 않는다');
  const elsewhere = setup({ answers: { 'POST /v2/auth/link': new ApiError(409, 'linked_elsewhere', 'x') } });
  assert.ok(!JSON.stringify(await linkGoogle(elsewhere.deps)).includes('dev:'));
});
