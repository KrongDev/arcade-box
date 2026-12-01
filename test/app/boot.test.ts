import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { startApp, type AppServices } from '../../src/app/boot.ts';
import { BUILTIN_CATALOG, CATALOG_KEY, catalogStore } from '../../src/catalog/index.ts';
import { emitLocalReset, noteServerWrite, STORAGE_KEYS, writeEpoch } from '../../src/sync/index.ts';
import { syncStatusOf } from '../../src/settings/index.ts';
import { walletStore } from '../../src/wallet/index.ts';
import { memoryStore } from '../helpers/memory-store.ts';
import { sampleMe } from '../helpers/sample-me.ts';

/**
 * 켜는 순서 (스펙 5.2·5.7): 기기에 있는 것(내 상태, 목록, 세션)을 먼저 펴서 화면을 띄우고,
 * 연결되면 손님 세션 → 내 상태 → 목록 차례로 받는다. 연결이 없거나 저장값이 깨져 있어도 죽지 않는다.
 */

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakeServer(opts: { online?: boolean; gate?: Promise<void> } = {}) {
  const requests: string[] = [];
  const state = { balance: 4250, online: opts.online !== false };
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    await opts.gate;
    if (!state.online) throw new TypeError('fetch failed');
    const url = new URL(String(input));
    const what = `${init?.method ?? 'GET'} ${url.pathname}`;
    requests.push(what);
    if (what === 'POST /v2/auth/guest') return json(200, { userId: '11111111-1111-4111-8111-111111111111', token: 'tok-boot', expiresAt: '2027-01-01T00:00:00Z' });
    if (what === 'GET /v2/me') return json(200, sampleMe({ balance: state.balance }));
    if (what === 'POST /v2/me/runs') {
      state.balance += 65;
      return json(200, { boardId: 'pinball', recordValue: 900, isBest: true, firstClear: false, coins: 65, coinsLeftToday: 1435, balance: state.balance, replayed: false });
    }
    if (what === 'GET /v2/catalog') return json(200, { ...BUILTIN_CATALOG, serverDate: '2026-11-27' });
    return json(404, { error: { code: 'not_found', message: 'x' } });
  }) as typeof globalThis.fetch;
  return { fetch, requests, state };
}

let running: AppServices | null = null;

async function boot(deps: Parameters<typeof startApp>[0]): Promise<AppServices> {
  running = await startApp(deps);
  return running;
}

afterEach(async () => {
  // 저장소를 처음 상태로 돌린 뒤에 끊는다 (끊은 뒤에는 되돌리기 알림을 받지 않는다)
  emitLocalReset();
  running?.stop();
  running = null;
  catalogStore.set({ catalog: BUILTIN_CATALOG, fetchedAt: null });
});

const base = { apiBase: 'http://arcade.test', bundleVersion: 0, schedule: () => undefined, now: () => 1_000_000 };

test('켜기: 저장된 내 상태를 먼저 펴서 화면을 띄우고, 연결되면 손님 세션 → 내 상태 → 목록 차례로 받는다', async () => {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const server = fakeServer({ gate });
  const storage = memoryStore({ [STORAGE_KEYS.me]: JSON.stringify(sampleMe({ balance: 1250 })) });
  const app = await boot({ ...base, storage, secrets: memoryStore(), fetch: server.fetch });
  // 서버의 답을 기다리지 않고 저장된 내 상태로 뜬다
  assert.equal(walletStore.get().confirmed, 1250);
  open();
  assert.equal(await app.online, true);
  assert.deepEqual(server.requests, ['POST /v2/auth/guest', 'GET /v2/me', 'GET /v2/catalog']);
  assert.equal(walletStore.get().confirmed, 4250);
  assert.equal(catalogStore.get().fetchedAt, 1_000_000);
  assert.equal(app.session.token(), 'tok-boot');
});

test('켜기: 연결 없이 처음 켜도 죽지 않고 묶음에 넣은 목록과 빈 지갑으로 뜬다 (세션 없음)', async () => {
  const server = fakeServer({ online: false });
  const app = await boot({ ...base, storage: memoryStore(), secrets: memoryStore(), fetch: server.fetch });
  assert.equal(await app.online, false);
  assert.equal(app.session.token(), null);
  assert.equal(walletStore.get().confirmed, 0);
  assert.deepEqual(catalogStore.get(), { catalog: BUILTIN_CATALOG, fetchedAt: null });
});

test('켜기: 저장값이 깨져 있거나 읽기에 실패해도 죽지 않는다', async () => {
  const storage = memoryStore({ [STORAGE_KEYS.me]: '{broken', [CATALOG_KEY]: '"x"', [STORAGE_KEYS.queue]: '[1,2', [STORAGE_KEYS.records]: 'nope' });
  const app = await boot({ ...base, storage, secrets: memoryStore(), fetch: fakeServer({ online: false }).fetch });
  assert.equal(await app.online, false);
  app.stop();

  const unreadable = memoryStore();
  unreadable.failReads(true);
  const secrets = memoryStore();
  secrets.failReads(true);
  const again = await boot({ ...base, storage: unreadable, secrets, fetch: fakeServer().fetch });
  assert.equal(await again.online, false, '비밀값을 읽지 못하면 새 손님을 만들지 않는다');
  assert.equal(catalogStore.get().catalog, BUILTIN_CATALOG);
});

test('켜기: 앞으로 돌아오면 대기열을 보내고 내 상태를 다시 받는다 (켜 둔 채 날이 바뀐 것을 알도록)', async () => {
  const server = fakeServer();
  const hook: { resume: ((awayMs: number) => void) | null } = { resume: null };
  const app = await boot({ ...base, storage: memoryStore(), secrets: memoryStore(), fetch: server.fetch, onResume: (h) => ((hook.resume = h), () => (hook.resume = null)) });
  await app.online;
  server.requests.length = 0;
  assert.ok(hook.resume);
  hook.resume(60_000);
  await app.whenSettled();
  assert.ok(server.requests.includes('GET /v2/me'));
  app.stop();
  assert.equal(hook.resume, null, '멈추면 등록을 거둔다');
});

test('켜기: 켤 때의 목록 받기와 메인 화면을 열 때의 받기가 겹쳐도 목록은 한 번만 받는다', async () => {
  const server = fakeServer();
  const app = await boot({ ...base, storage: memoryStore(), secrets: memoryStore(), fetch: server.fetch });
  await Promise.all([app.refreshCatalogIfStale(), app.refreshCatalogIfStale(), app.online]);
  assert.equal(server.requests.filter((r) => r === 'GET /v2/catalog').length, 1);
  // 받은 지 10분이 안 됐으면 다시 받지 않는다
  await app.refreshCatalogIfStale();
  assert.equal(server.requests.filter((r) => r === 'GET /v2/catalog').length, 1);
});

test('켜기: 판을 보내면 내 상태를 다시 받아 저장해 둔다 (껐다 켰을 때 연결이 없어도 보이는 코인이 줄지 않게)', async () => {
  const server = fakeServer();
  const storage = memoryStore();
  const app = await boot({ ...base, storage, secrets: memoryStore(), fetch: server.fetch });
  await app.online;
  app.queue.enqueue({ kind: 'run', key: 'boot-run-1', report: { boardId: 'pinball', coins: 65, score: 900 }, expected: 65, day: '2026-11-27', gameVersion: null, value: 900 });
  await app.whenSettled();
  assert.equal(walletStore.get().confirmed, 4315);
  const cached = JSON.parse(storage.data.get(STORAGE_KEYS.me) ?? '{}') as { balance?: number };
  assert.equal(cached.balance, 4315);
});

test('켜기: 켜는 단계 하나가 던져도(앞으로 돌아옴 등록 실패 등) 화면을 띄울 수 있게 끝까지 간다', async () => {
  const errors: unknown[] = [];
  const app = await boot({
    ...base,
    storage: memoryStore(),
    secrets: memoryStore(),
    fetch: fakeServer({ online: false }).fetch,
    onResume: () => {
      throw new Error('등록 실패');
    },
    onError: (e) => errors.push(e),
  });
  assert.equal(await app.online, false);
  assert.equal(errors.length, 1);
});

test('켜기: 내 상태를 세 번 받아도 그사이 쓰기가 끼어 펴지 못하면 잠시 뒤 다시 받아, 결국 서버 값과 같아진다', async () => {
  const server = fakeServer();
  const timers: Array<() => void> = [];
  const app = await boot({ ...base, storage: memoryStore(), secrets: memoryStore(), fetch: server.fetch, schedule: (fn) => void timers.push(fn) });
  await app.online;
  // 이제부터 GET /v2/me가 가는 동안 매번 다른 쓰기의 답이 온다
  let busy = true;
  const originalGet = app.api.get.bind(app.api);
  app.api.get = (async <T,>(path: string, opts?: { auth?: boolean }) => {
    const answer = await originalGet<T>(path, opts);
    if (busy && path === '/v2/me') noteServerWrite(writeEpoch());
    return answer;
  }) as typeof app.api.get;
  server.state.balance = 5000;
  assert.equal(await app.refreshMe(), false);
  assert.notEqual(walletStore.get().confirmed, 5000, '낡았을 수 있는 답은 펴지 않는다');
  assert.ok(timers.length > 0, '다시 받기를 예약했다');
  busy = false;
  timers.splice(0).forEach((fn) => fn());
  await app.whenSettled();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(walletStore.get().confirmed, 5000);
});

const runOp = (key: string) => ({ kind: 'run' as const, key, report: { boardId: 'pinball', coins: 65, score: 900 }, expected: 65, day: '2026-11-27', gameVersion: null, value: 900 });

test('켜기: 연결 없음으로 기다리는 중에 브라우저·웹뷰의 online 알림이 오면 예약을 기다리지 않고 바로 보낸다', async () => {
  const server = fakeServer();
  const timers: Array<{ fn: () => void; ms: number }> = [];
  const hook: { online: (() => void) | null } = { online: null };
  const app = await boot({ ...base, storage: memoryStore(), secrets: memoryStore(), fetch: server.fetch, schedule: (fn, ms) => void timers.push({ fn, ms }), onOnline: (h) => ((hook.online = h), () => (hook.online = null)) });
  await app.online;
  server.state.online = false;
  app.queue.enqueue(runOp('online-run-1'));
  await app.whenSettled();
  assert.equal(walletStore.get().online, false, '연결되면 +65');
  assert.ok(timers.length > 0, '원래 간격으로 다시 보내기를 예약했다');
  server.state.online = true;
  hook.online!();
  await app.whenSettled();
  assert.equal(app.queue.state().size, 0, '예약을 기다리지 않고 보냈다');
  assert.equal(walletStore.get().online, true);
  assert.equal(walletStore.get().confirmed, 4315);
  app.stop();
  assert.equal(hook.online, null, '멈추면 등록을 거둔다');
});

test('켜기: nudge(게임에서 메인으로 돌아올 때)는 남은 것이 있고 보내는 중이 아니면 바로 보내 본다. 실패하면 원래 간격으로', async () => {
  const server = fakeServer();
  const timers: Array<{ fn: () => void; ms: number }> = [];
  const app = await boot({ ...base, storage: memoryStore(), secrets: memoryStore(), fetch: server.fetch, schedule: (fn, ms) => void timers.push({ fn, ms }) });
  await app.online;
  server.state.online = false;
  app.queue.enqueue(runOp('nudge-run-1'));
  await app.whenSettled();
  const before = server.requests.length;
  // 아직 연결이 없다: 보내 보고 실패하면 그대로 남는다
  app.nudge();
  await app.whenSettled();
  assert.equal(app.queue.state().size, 1);
  server.state.online = true;
  app.nudge();
  await app.whenSettled();
  assert.equal(app.queue.state().size, 0);
  assert.ok(server.requests.slice(before).includes('POST /v2/me/runs'));
  // 남은 것이 없으면 아무것도 보내지 않는다
  const after = server.requests.length;
  app.nudge();
  await app.whenSettled();
  assert.equal(server.requests.length, after);
});

test('켜기: 잠시 뒤 다시 받는 내 상태도 whenSettled가 기다린다 (screens 검토)', async () => {
  const server = fakeServer();
  const timers: Array<() => void> = [];
  const app = await boot({ ...base, storage: memoryStore(), secrets: memoryStore(), fetch: server.fetch, schedule: (fn) => void timers.push(fn) });
  await app.online;
  let busy = true;
  const originalGet = app.api.get.bind(app.api);
  app.api.get = (async <T,>(path: string, opts?: { auth?: boolean }) => {
    const answer = await originalGet<T>(path, opts);
    if (busy && path === '/v2/me') noteServerWrite(writeEpoch());
    return answer;
  }) as typeof app.api.get;
  server.state.balance = 6000;
  assert.equal(await app.refreshMe(), false);
  busy = false;
  timers.splice(0).forEach((fn) => fn());
  await app.whenSettled();
  assert.equal(walletStore.get().confirmed, 6000, '다시 받기가 끝난 뒤에 whenSettled가 끝난다');
});

test('켜기: 세션이 서버에서 다른 사용자로 바뀐 것을 알면(답을 잃은 로그아웃 등) 기기 자료와 대기열을 비우고 새 사용자의 내 상태를 받고 화면에 알린다', async () => {
  let user = { userId: '11111111-1111-4111-8111-111111111111', token: 'tok-old', balance: 900 };
  const requests: string[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const what = `${init?.method ?? 'GET'} ${url.pathname}`;
    const token = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '') ?? null;
    requests.push(what);
    if (what === 'POST /v2/auth/guest') return json(200, { userId: user.userId, token: user.token, expiresAt: '2027-01-01T00:00:00Z' });
    if (token !== null && token !== user.token) return json(401, { error: { code: 'unauthorized', message: '다시 로그인해 주세요' } });
    if (what === 'GET /v2/me') return json(200, sampleMe({ userId: user.userId, balance: user.balance }));
    if (what === 'GET /v2/catalog') return json(200, { ...BUILTIN_CATALOG, serverDate: '2026-11-27' });
    if (what === 'POST /v2/me/runs') return json(200, { boardId: 'pinball', recordValue: 900, isBest: true, firstClear: false, coins: 65, coinsLeftToday: 1435, balance: user.balance + 65, replayed: false });
    return json(404, { error: { code: 'not_found', message: 'x' } });
  }) as typeof globalThis.fetch;
  const storage = memoryStore();
  const app = await boot({ ...base, storage, secrets: memoryStore(), fetch });
  await app.online;
  assert.equal(walletStore.get().confirmed, 900);
  let told = 0;
  app.onAccountSwitched(() => told++);

  // 서버에서는 이 기기가 새 손님이 됐다 (로그아웃은 됐는데 답을 잃음)
  user = { userId: '22222222-2222-4222-8222-222222222222', token: 'tok-new', balance: 0 };
  app.queue.enqueue(runOp('key-switch1'));
  await app.queue.flush();
  await app.whenSettled();
  assert.equal(told, 1);
  assert.equal(app.session.userId(), user.userId);
  assert.equal(requests.filter((r) => r === 'POST /v2/me/runs').length, 1, '앞 사용자의 판을 새 사용자로 다시 보내지 않았다');
  assert.equal(app.queue.state().size, 0, '앞 사용자 때 넣은 판은 버렸다');
  assert.equal(walletStore.get().confirmed, 0);
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEYS.me) ?? '{}').userId, user.userId);
});

test('지금 버전 묻기(fetchRelease): 저장된 세션이 있으면 토큰을 붙이고, 알릴 실패가 있으면 ?failed=를 붙인다 (스펙 5.2)', async () => {
  const seen: Array<{ url: string; auth: string | null }> = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/v2/app/release') {
      seen.push({ url: url.pathname + url.search, auth: new Headers(init?.headers).get('authorization') });
      return json(200, { version: null, minSupportedShellApi: 2 });
    }
    throw new TypeError('fetch failed');
  }) as typeof globalThis.fetch;
  const secrets = memoryStore({ 'arcade-box.session': JSON.stringify({ userId: '11111111-1111-4111-8111-111111111111', token: 'tok-saved', expiresAt: '2027-01-01T00:00:00Z' }) });
  const app = await boot({ ...base, storage: memoryStore(), secrets, fetch });
  assert.deepEqual(await app.fetchRelease(26112701, 3000), { version: null, minSupportedShellApi: 2 });
  await app.fetchRelease(null, 3000);
  assert.deepEqual(seen, [
    { url: '/v2/app/release?failed=26112701', auth: 'Bearer tok-saved' },
    { url: '/v2/app/release', auth: 'Bearer tok-saved' },
  ]);
  await app.whenSettled();
});

test('지금 버전 묻기(fetchRelease): 세션이 없으면 토큰 없이 묻는다 (손님 등록을 기다리지 않는다)', async () => {
  const seen: Array<string | null> = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === '/v2/app/release') {
      seen.push(new Headers(init?.headers).get('authorization'));
      return json(200, { version: null, minSupportedShellApi: 2 });
    }
    throw new TypeError('fetch failed');
  }) as typeof globalThis.fetch;
  const app = await boot({ ...base, storage: memoryStore(), secrets: memoryStore(), fetch });
  await app.fetchRelease(null, 3000);
  assert.deepEqual(seen, [null]);
  await app.whenSettled();
});

test('켜기: 보낼 것이 없어도 서버에 닿지 못하면 기록 저장이 맞춰져 있다고 하지 않고, 연결이 돌아와 서버 답을 받으면 다시 맞춰져 있다', async () => {
  const server = fakeServer({ online: false });
  const hook: { online: (() => void) | null } = { online: null };
  const app = await boot({ ...base, storage: memoryStore(), secrets: memoryStore(), fetch: server.fetch, onOnline: (h) => ((hook.online = h), () => (hook.online = null)) });
  assert.equal(await app.online, false);
  assert.equal(app.queue.state().size, 0, '보낼 것은 없다');
  assert.equal(syncStatusOf(walletStore.get()), 'unreachable');
  server.state.online = true;
  hook.online!();
  await app.whenSettled();
  assert.equal(syncStatusOf(walletStore.get()), 'synced');
  // 켜 둔 채 서버가 꺼지면(내 상태를 받지 못함) 다시 맞춰져 있다고 하지 않는다
  server.state.online = false;
  await app.refreshMe();
  assert.equal(syncStatusOf(walletStore.get()), 'unreachable');
});

test('켜기: 세션이 계속 401이어도(서버가 새 세션도 받지 않음) 손님 등록을 되풀이하지 않는다. 판은 버리지 않는다', async () => {
  let guests = 0;
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const what = `${init?.method ?? 'GET'} ${new URL(String(input)).pathname}`;
    if (what === 'POST /v2/auth/guest') {
      guests++;
      return json(200, { userId: '11111111-1111-4111-8111-111111111111', token: `tok-${guests}`, expiresAt: '2027-01-01T00:00:00Z' });
    }
    if (what === 'GET /v2/catalog') return json(200, { ...BUILTIN_CATALOG, serverDate: '2026-11-27' });
    return json(401, { error: { code: 'unauthorized', message: '로그인이 필요해요' } });
  }) as typeof globalThis.fetch;
  const app = await boot({ ...base, storage: memoryStore(), secrets: memoryStore(), fetch });
  await app.online;
  const afterBoot = guests;
  assert.ok(afterBoot <= 2, `켤 때 손님 등록 ${afterBoot}번 (세션 받기 한 번, 401에 다시 받기 한 번까지)`);
  app.queue.enqueue(runOp('always-401-run'));
  for (let i = 0; i < 5; i++) {
    await app.refreshMe();
    app.nudge();
    await app.whenSettled();
  }
  assert.equal(guests, afterBoot, '그 뒤로 요청이 몇 번이어도 손님 등록은 늘지 않는다');
  assert.equal(app.queue.state().size, 1, '401로 못 보낸 판은 남긴다');
});
