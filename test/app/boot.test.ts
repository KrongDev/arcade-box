import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { startApp, type AppServices } from '../../src/app/boot.ts';
import { BUILTIN_CATALOG, CATALOG_KEY, catalogStore } from '../../src/catalog/index.ts';
import { emitLocalReset, STORAGE_KEYS } from '../../src/sync/index.ts';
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
  const state = { balance: 4250 };
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    await opts.gate;
    if (opts.online === false) throw new TypeError('fetch failed');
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
