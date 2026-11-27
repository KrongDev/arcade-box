import { createSession, guestLogin, newDeviceSecret, type Session } from '../../src/account/index.ts';
import { createApiClient, newKey, type ApiClient } from '../../src/api/index.ts';
import type { RunOutcome } from '../../src/games/contract.ts';
import { finishRun, playStore, startPlay } from '../../src/play/index.ts';
import { createSyncQueue, emitLocalReset, type SyncQueue } from '../../src/sync/index.ts';
import { bindWallet } from '../../src/wallet/index.ts';
import { bindEntitlement } from '../../src/entitlement/index.ts';
import { memoryStore } from '../helpers/memory-store.ts';

/**
 * 서버를 이 프로세스 안에서 띄우고(PGlite, 처음 자료) 앱의 자료층을 그 서버에 잇는다.
 * 앱의 fetch 자리에 서버 테스트 도우미 `call`을 끼운다: 요청마다 127.0.0.1의 빈 포트에 잠깐 떴다 닫힌다 (정한 포트를 열지 않는다).
 *
 * 서버 소스는 경로를 값으로 넘겨 가져온다: 이 저장소 루트의 타입 검사가 서버 소스(와 서버만 설치하는 패키지)를 따라가지 않게
 * (test/parity.test.ts와 같다). 그래서 쓰는 만큼의 모양은 아래에 적어 둔다. 서버의 의존성(server/node_modules)이 있어야 돈다.
 */

type Handler = (req: unknown, res: unknown) => Promise<void>;
interface CallResult {
  status: number;
  body: unknown;
  headers: Record<string, string>;
  raw: Uint8Array;
}
interface FakeClock {
  (): Date;
  set(iso: string): void;
  advance(ms: number): void;
}

const server = (path: string) => new URL(`../../server/${path}`, import.meta.url).href;
const { testDb } = (await import(server('test/helpers/db.ts'))) as { testDb(): Promise<{ db: unknown; close(): Promise<void> }> };
const { call } = (await import(server('test/helpers/http.ts'))) as {
  call(handler: Handler, method: string, path: string, opts?: { token?: string; body?: unknown; headers?: Record<string, string> }): Promise<CallResult>;
};
const { fakeClock } = (await import(server('test/helpers/clock.ts'))) as { fakeClock(iso: string): FakeClock };
const { testConfig } = (await import(server('test/account/helpers.ts'))) as { testConfig: Record<string, unknown> };
const { seed } = (await import(server('src/seed.ts'))) as { seed(db: unknown): Promise<unknown> };
const { buildServer } = (await import(server('src/server.ts'))) as { buildServer(deps: Record<string, unknown>): Handler };
const { devVerifier } = (await import(server('src/account/index.ts'))) as { devVerifier(): unknown };

export { call };
export type { Handler };

export interface World {
  handler: Handler;
  clock: FakeClock;
  /** 기기의 일반 저장소와 비밀값 저장소 (가짜 둘) */
  storage: ReturnType<typeof memoryStore>;
  secrets: ReturnType<typeof memoryStore>;
  api: ApiClient;
  session: Session;
  queue: SyncQueue;
  /** 연결: false면 모든 요청이 서버에 닿지 않는다 */
  net: { online: boolean; offlinePaths: Set<string>; loseAnswer: Set<string>; requests: string[] };
  /** 대기열이 예약한 다시 보내기 */
  timers: Array<{ fn: () => void; ms: number }>;
  /** 예약된 다시 보내기를 차례로 돌린다. 기다리는 만큼 서버 시계도 흐른다. 돌린 간격을 돌려준다 */
  runTimers(limit?: number): Promise<number[]>;
  /** 핀볼 한 판을 마친다 (게임이 GameHost.finishRun을 부르는 것과 같다) */
  playPinball(coins: number, score: number): RunOutcome;
  /** 앱을 껐다 켠다: 같은 저장소로 세션과 대기열을 새로 만든다 */
  restart(): Promise<void>;
  /** 서버에 바로 묻는다 (앱을 거치지 않고, 이 기기의 세션 토큰으로) */
  ask(method: string, path: string, body?: unknown): Promise<CallResult>;
  close(): Promise<void>;
}

const settle = () => new Promise((r) => setTimeout(r, 0));

export async function world(): Promise<World> {
  const { db, close } = await testDb();
  await seed(db);
  // 2026-11-27 10:00 KST
  const clock = fakeClock('2026-11-27T01:00:00Z');
  const handler = buildServer({ db, config: testConfig, now: clock, verify: devVerifier() });
  const net = { online: true, offlinePaths: new Set<string>(), loseAnswer: new Set<string>(), requests: [] as string[] };

  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    if (!net.online || net.offlinePaths.has(url.pathname)) throw new TypeError('fetch failed');
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    net.requests.push(`${method} ${url.pathname}`);
    const res = await call(handler, method, url.pathname + url.search, { headers, body: typeof init?.body === 'string' ? init.body : undefined });
    // 서버는 받아 반영했지만 답이 오는 길에 끊겼다 (한 번만)
    const lost = `${method} ${url.pathname}`;
    if (net.loseAnswer.delete(lost)) throw new TypeError('connection reset');
    return new Response(res.status === 204 ? null : (res.raw as Uint8Array<ArrayBuffer>), { status: res.status, headers: res.headers });
  }) as typeof globalThis.fetch;

  const storage = memoryStore();
  const secrets = memoryStore();
  const timers: World['timers'] = [];
  const schedule = (fn: () => void, ms: number) => timers.push({ fn, ms });

  let session!: Session;
  const api = createApiClient({ base: 'http://arcade.test', fetch, token: () => session.token(), renew: () => session.renew() });
  const unbinds: Array<() => void> = [];

  const w: World = {
    handler,
    clock,
    storage,
    secrets,
    api,
    session: null as unknown as Session,
    queue: null as unknown as SyncQueue,
    net,
    timers,
    async runTimers(limit = 50) {
      const delays: number[] = [];
      for (let i = 0; i < limit && timers.length > 0; i++) {
        const timer = timers.shift()!;
        delays.push(timer.ms);
        clock.advance(timer.ms);
        timer.fn();
        await w.queue.flush();
        await settle();
      }
      return delays;
    },
    playPinball(coins, score) {
      return finishRun({ report: { boardId: 'pinball', coins, score }, value: score }, { queue: w.queue, ordering: 'higher', newKey, gameVersion: 0 });
    },
    async restart() {
      for (const off of unbinds.splice(0)) off();
      timers.length = 0;
      session = createSession({ secrets, guest: guestLogin(api), randomSecret: newDeviceSecret });
      await session.load();
      const queue = createSyncQueue({ api, storage, schedule });
      w.session = session;
      w.queue = queue;
      unbinds.push(bindWallet(), bindEntitlement(), await startPlay(storage));
      await queue.start();
      await settle();
    },
    ask: (method, path, body) => call(handler, method, path, { token: session.token() ?? undefined, body }),
    async close() {
      for (const off of unbinds.splice(0)) off();
      emitLocalReset();
      playStore.set({ server: {}, local: {} });
      await close();
    },
  };
  // 저장소는 모듈 하나라 처음 상태에서 시작한다
  emitLocalReset();
  playStore.set({ server: {}, local: {} });
  await w.restart();
  return w;
}
