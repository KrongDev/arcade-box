import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, createApiClient, newKey } from '../../src/api/index.ts';

/** 부른 요청을 남기고, 정해 둔 답을 차례로 주는 가짜 fetch */
function fakeFetch(answers: Array<Response | Error | (() => Promise<Response>)>) {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body: string | null }> = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    calls.push({ url: String(input), method: init?.method ?? 'GET', headers, body: typeof init?.body === 'string' ? init.body : null });
    const next = answers.shift();
    if (!next) throw new Error('답을 더 준비하지 않았다');
    if (next instanceof Error) throw next;
    if (typeof next === 'function') return next();
    return next;
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fail = (status: number, code: string, message = '안 돼요') => json(status, { error: { code, message } });

function client(answers: Parameters<typeof fakeFetch>[0], opts: { token?: string | null; renew?: () => Promise<boolean>; timeoutMs?: number } = {}) {
  const f = fakeFetch(answers);
  let token = opts.token === undefined ? 'tok-1' : opts.token;
  let renews = 0;
  const staleTokens: Array<string | null> = [];
  const api = createApiClient({
    base: 'https://api.example.test',
    fetch: f.fetch,
    token: () => token,
    renew:
      opts.renew ??
      (async (stale: string | null) => {
        renews++;
        staleTokens.push(stale);
        token = 'tok-2';
        return true;
      }),
    timeoutMs: opts.timeoutMs,
  });
  return { api, calls: f.calls, renews: () => renews, staleTokens };
}

async function caught(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (err) {
    assert.ok(err instanceof ApiError, `ApiError가 아니다: ${String(err)}`);
    return err;
  }
  assert.fail('던지지 않았다');
}

test('오류 답 { error: { code: "insufficient_coins", message } }와 409는 ApiError(409, "insufficient_coins")가 된다', async () => {
  const { api } = client([fail(409, 'insufficient_coins', '코인이 모자라요')]);
  const err = await caught(api.post('/v2/shop/purchase', { productId: 'game.breakout' }, { auth: true }));
  assert.equal(err.status, 409);
  assert.equal(err.code, 'insufficient_coins');
  assert.equal(err.retryable, false);
});

test('연결 실패와 시간 넘김은 ApiError(0, "network")이고 retryable이다', async () => {
  const { api } = client([new TypeError('fetch failed')]);
  const err = await caught(api.get('/v2/catalog'));
  assert.equal(err.status, 0);
  assert.equal(err.code, 'network');
  assert.equal(err.retryable, true);

  // 답이 오지 않는 요청: 시간 제한이 지나면 끊는다
  const hanging = (async (_input: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })) as typeof fetch;
  const api2 = createApiClient({ base: 'https://api.example.test', fetch: hanging, token: () => null, renew: async () => false, timeoutMs: 20 });
  const late = await caught(api2.get('/v2/catalog'));
  assert.equal(late.status, 0);
  assert.equal(late.code, 'network');
  assert.equal(late.retryable, true);
});

test('500과 429는 retryable이고 400·403·404·409는 아니다', async () => {
  for (const [status, retryable] of [
    [500, true],
    [503, true],
    [429, true],
    [400, false],
    [403, false],
    [404, false],
    [409, false],
  ] as const) {
    const { api } = client([fail(status, 'x')]);
    const err = await caught(api.get('/v2/catalog'));
    assert.equal(err.status, status);
    assert.equal(err.retryable, retryable, `${status}`);
  }
});

test('auth: true면 Authorization: Bearer <토큰>을 붙이고, 토큰이 없으면 붙이지 않는다', async () => {
  const withToken = client([json(200, { ok: 1 }), json(200, { ok: 2 })]);
  assert.deepEqual(await withToken.api.get('/v2/me', { auth: true }), { ok: 1 });
  assert.equal(withToken.calls[0].headers.authorization, 'Bearer tok-1');
  assert.equal(withToken.calls[0].url, 'https://api.example.test/v2/me');
  // auth를 적지 않으면 토큰을 붙이지 않는다
  await withToken.api.get('/v2/catalog');
  assert.equal(withToken.calls[1].headers.authorization, undefined);

  const noToken = client([json(200, {})], { token: null });
  await noToken.api.post('/v2/me/runs', { boardId: 'pinball' }, { auth: true });
  assert.equal(noToken.calls[0].headers.authorization, undefined);
  assert.equal(noToken.calls[0].headers['content-type'], 'application/json');
  assert.equal(noToken.calls[0].body, JSON.stringify({ boardId: 'pinball' }));
});

test('401을 받으면 renew를 한 번 부르고 같은 요청을 다시 보낸다. 다시 401이면 그대로 던진다 (renew는 한 번만)', async () => {
  const ok = client([fail(401, 'unauthorized'), json(200, { balance: 5 })]);
  assert.deepEqual(await ok.api.put('/v2/me/settings', { sound: false }, { auth: true }), { balance: 5 });
  assert.equal(ok.renews(), 1);
  assert.equal(ok.calls.length, 2);
  assert.equal(ok.calls[1].headers.authorization, 'Bearer tok-2', '다시 받은 토큰으로 보낸다');
  assert.deepEqual(ok.staleTokens, ['tok-1'], '실패한 요청이 쓴 토큰을 알려 준다 (그사이 바뀌었으면 다시 받지 않게)');
  assert.equal(ok.calls[1].method, 'PUT');
  assert.equal(ok.calls[1].body, JSON.stringify({ sound: false }));

  const twice = client([fail(401, 'unauthorized'), fail(401, 'unauthorized')]);
  const err = await caught(twice.api.get('/v2/me', { auth: true }));
  assert.equal(err.status, 401);
  assert.equal(twice.renews(), 1);
  assert.equal(twice.calls.length, 2);

  // renew가 실패하면(연결 없음) 다시 보내지 않고 처음 401을 던진다
  const cannot = client([fail(401, 'unauthorized')], { renew: async () => false });
  assert.equal((await caught(cannot.api.get('/v2/me', { auth: true }))).status, 401);
  assert.equal(cannot.calls.length, 1);

  // 로그인이 필요 없는 요청의 401과, 세션이 아닌 ID 토큰을 거절한 401(token_invalid)은 세션을 다시 받지 않는다
  const guest = client([fail(401, 'unauthorized')]);
  await caught(guest.api.post('/v2/auth/guest', { deviceSecret: 'x' }));
  assert.equal(guest.renews(), 0);
  const link = client([fail(401, 'token_invalid')]);
  await caught(link.api.post('/v2/auth/link', { provider: 'google', idToken: 'x' }, { auth: true }));
  assert.equal(link.renews(), 0);
});

test('JSON이 아닌 답(HTML 오류 페이지)은 ApiError(status, "bad_response")가 된다', async () => {
  const html = (status: number) => new Response('<html>502 Bad Gateway</html>', { status, headers: { 'content-type': 'text/html' } });
  const { api } = client([html(502), html(200)]);
  const err = await caught(api.get('/v2/catalog'));
  assert.equal(err.status, 502);
  assert.equal(err.code, 'bad_response');
  assert.equal(err.retryable, true);
  const ok200 = await caught(api.get('/v2/catalog'));
  assert.equal(ok200.status, 200);
  assert.equal(ok200.code, 'bad_response');
});

test('오류 글에 토큰이 들어가지 않는다', async () => {
  const { api } = client([fail(401, 'unauthorized'), fail(401, 'unauthorized')]);
  const err = await caught(api.get('/v2/me', { auth: true }));
  assert.ok(!err.message.includes('tok-'), err.message);
  assert.ok(!String(err).includes('tok-'));
  assert.ok(!JSON.stringify(err).includes('tok-'));
});

test('newKey는 ^[A-Za-z0-9_-]{8,64}$에 맞고 두 번 부르면 다르다', () => {
  const a = newKey();
  const b = newKey();
  assert.match(a, /^[A-Za-z0-9_-]{8,64}$/);
  assert.equal(a.length, 22);
  assert.notEqual(a, b);
  // 난수 자리를 바꿔 끼우면 그 값으로 만든다 (모든 바이트 값이 글자로 바뀐다)
  assert.equal(newKey((n) => new Uint8Array(n).fill(255)), '_____________________w');
  assert.equal(newKey((n) => new Uint8Array(n)), 'AAAAAAAAAAAAAAAAAAAAAA');
});

test('오류 답의 code·message 밖의 값은 detail로 실린다 (link_conflict의 양쪽 요약). 없으면 detail도 없다', async () => {
  const { api } = client([
    json(409, { error: { code: 'link_conflict', message: '이미 다른 기록이 있는 계정이에요', account: { coins: 5400, games: 3 }, device: { coins: 120, games: 1 } } }),
    fail(409, 'linked_elsewhere'),
  ]);
  const conflict = await caught(api.post('/v2/auth/link', { provider: 'google', idToken: 'x' }, { auth: true }));
  assert.equal(conflict.code, 'link_conflict');
  assert.deepEqual(conflict.detail, { account: { coins: 5400, games: 3 }, device: { coins: 120, games: 1 } });
  const elsewhere = await caught(api.post('/v2/auth/link', { provider: 'google', idToken: 'x' }, { auth: true }));
  assert.equal(elsewhere.detail, undefined);
});

test('요청마다 서버에 닿았는지 알린다: 서버의 답(오류 답 포함)이면 참, 연결 실패·시간 넘김·서버가 아닌 답(HTML)이면 거짓', async () => {
  const seen: boolean[] = [];
  const f = fakeFetch([
    json(200, { ok: true }),
    new TypeError('fetch failed'),
    new Response('<html>공용 와이파이 로그인</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    fail(409, 'insufficient_coins'),
    new Response('<html>502 Bad Gateway</html>', { status: 502 }),
  ]);
  const api = createApiClient({ base: 'https://api.example.test', fetch: f.fetch, token: () => null, renew: async () => false, onReach: (reached) => seen.push(reached) });
  await api.get('/v2/catalog');
  await api.get('/v2/catalog').catch(() => undefined);
  await api.get('/v2/catalog').catch(() => undefined);
  await api.get('/v2/catalog').catch(() => undefined);
  await api.get('/v2/catalog').catch(() => undefined);
  assert.deepEqual(seen, [true, false, false, true, false]);
});

/** 다시 받을 때마다 새 토큰(tok-2, tok-3, …)을 주는 세션 흉내 */
function renewingClient(answers: Parameters<typeof fakeFetch>[0]) {
  const f = fakeFetch(answers);
  let token: string | null = 'tok-1';
  let renews = 0;
  const api = createApiClient({
    base: 'https://api.example.test',
    fetch: f.fetch,
    token: () => token,
    renew: async () => {
      renews++;
      token = `tok-${renews + 1}`;
      return true;
    },
  });
  return { api, calls: f.calls, renews: () => renews, setToken: (t: string) => (token = t) };
}

const expired = () => fail(401, 'unauthorized');

test('세션이 계속 401이면: 다시 받은 세션도 곧바로 401인 뒤로는 그 세션으로 다시 받지 않는다 (손님 등록을 되풀이하지 않는다)', async () => {
  const t = renewingClient(Array.from({ length: 6 }, expired));
  for (let i = 0; i < 5; i++) assert.equal((await caught(t.api.get('/v2/me', { auth: true }))).status, 401);
  assert.equal(t.renews(), 1, '처음 한 번만 다시 받았다');
  assert.deepEqual(
    t.calls.map((c) => c.headers.authorization),
    ['Bearer tok-1', 'Bearer tok-2', 'Bearer tok-2', 'Bearer tok-2', 'Bearer tok-2', 'Bearer tok-2'],
    '다시 받은 뒤로는 요청마다 한 번씩만 보낸다',
  );
});

test('정상 401(세션이 끝남)은 그대로: 다시 받은 세션이 통했으면 나중에 그 세션이 끝나도 다시 받는다', async () => {
  const t = renewingClient([expired(), json(200, { ok: 1 }), json(200, { ok: 2 }), expired(), json(200, { ok: 3 })]);
  assert.deepEqual(await t.api.get('/v2/me', { auth: true }), { ok: 1 });
  assert.deepEqual(await t.api.get('/v2/me', { auth: true }), { ok: 2 });
  assert.deepEqual(await t.api.get('/v2/me', { auth: true }), { ok: 3 }, 'tok-2가 끝나 tok-3을 받았다');
  assert.equal(t.renews(), 2);
});

test('다시 받지 않던 중에도 세션이 바뀌면(로그아웃·이어 하기로 새 세션) 그 세션의 401은 다시 받는다', async () => {
  const t = renewingClient([expired(), expired(), expired(), expired(), json(200, { ok: true })]);
  await caught(t.api.get('/v2/me', { auth: true }));
  await caught(t.api.get('/v2/me', { auth: true }));
  assert.equal(t.renews(), 1);
  t.setToken('tok-new-account');
  assert.deepEqual(await t.api.get('/v2/me', { auth: true }), { ok: true });
  assert.equal(t.renews(), 2);
});
