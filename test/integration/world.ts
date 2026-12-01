import { bindAccount, createSession, followAccountSwitch, guestLogin, newDeviceSecret, type LinkDeps, type Session } from '../../src/account/index.ts';
import { createApiClient, newKey, type ApiClient } from '../../src/api/index.ts';
import type { RunOutcome } from '../../src/games/contract.ts';
import { finishRun, playStore, startPlay } from '../../src/play/index.ts';
import { createSyncQueue, emitLocalReset, refreshMe, resetLocal, type SyncQueue } from '../../src/sync/index.ts';
import { bindWallet } from '../../src/wallet/index.ts';
import { bindEntitlement } from '../../src/entitlement/index.ts';
import { memoryStore } from '../helpers/memory-store.ts';
import { importServer } from '../../tools/catalog-snapshot.ts';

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

const { testDb } = await importServer<{ testDb(): Promise<{ db: unknown; close(): Promise<void> }> }>('test/helpers/db.ts');
const { call } = await importServer<{
  call(handler: Handler, method: string, path: string, opts?: { token?: string; body?: unknown; headers?: Record<string, string> }): Promise<CallResult>;
}>('test/helpers/http.ts');
const { fakeClock } = await importServer<{ fakeClock(iso: string): FakeClock }>('test/helpers/clock.ts');
const { testConfig } = await importServer<{ testConfig: Record<string, unknown> }>('test/account/helpers.ts');
const { seed } = await importServer<{ seed(db: unknown): Promise<unknown> }>('src/seed.ts');
const { buildServer } = await importServer<{ buildServer(deps: Record<string, unknown>): Handler }>('src/server.ts');
const { devVerifier } = await importServer<{ devVerifier(): unknown }>('src/account/index.ts');
const { allCommands } = await importServer<{ allCommands(db: unknown, actor: string, env: { dataDir: string; bundlePublicKey: string }): unknown[] }>('src/commands.ts');
const { runCli } = await importServer<{ runCli(argv: string[], commands: unknown[], io: unknown): Promise<number> }>('src/shared/cli/index.ts');
const { fakeIo } = await importServer<{ fakeIo(): { text(): string } }>('test/helpers/cli.ts');

export { call };
export type { Handler };

/** 기기 하나: 저장소 둘(일반·비밀값)과 그 위의 세션·대기열. 서버는 같은 것을 함께 쓴다 */
export interface Device {
  /** 기기의 일반 저장소와 비밀값 저장소 (가짜 둘) */
  storage: ReturnType<typeof memoryStore>;
  secrets: ReturnType<typeof memoryStore>;
  api: ApiClient;
  session: Session;
  queue: SyncQueue;
  /** 대기열이 예약한 다시 보내기 */
  timers: Array<{ fn: () => void; ms: number }>;
  /**
   * 예약된 다시 보내기를 차례로 돌린다. 기다리는 만큼 서버 시계도 흐른다. 돌린 간격을 돌려준다.
   * 예약이 부른 보내기만 기다린다 (대기열이 거둔 예약은 아무것도 하지 않는다)
   */
  runTimers(limit?: number): Promise<number[]>;
  /** 핀볼 한 판을 마친다 (게임이 GameHost.finishRun을 부르는 것과 같다) */
  playPinball(coins: number, score: number): RunOutcome;
  /**
   * 앱을 껐다 켠다: 같은 저장소로 세션과 대기열을 새로 만든다.
   * 화면의 저장소(지갑·보유·기록)는 모듈 하나라 기기 둘이 함께 쓴다: 켠 기기가 화면에 보이는 기기다
   */
  restart(): Promise<void>;
  /**
   * 계정 흐름(연결·로그아웃·삭제)에 넘길 것. googleSignIn과 kakao.signIn은 개발용 확인기와 짝인 `dev:<이름>:<nonce>`를 준다
   * (카카오 이름은 따로 주지 않으면 구글과 같다. 서버는 공급자마다 다른 계정으로 본다). 부품의 로그아웃은 signOuts에 남는다
   */
  linkDeps(googleName: string, kakaoName?: string): LinkDeps;
  /** 계정 흐름이 부른 부품의 로그아웃 ('google', 'kakao') */
  signOuts: string[];
  /** 서버에 바로 묻는다 (앱을 거치지 않고, 이 기기의 세션 토큰으로) */
  ask(method: string, path: string, body?: unknown): Promise<CallResult>;
  /** 세션이 서버에서 다른 사용자로 바뀐 것을 안 횟수 (켤 때의 boot와 같은 처리: followAccountSwitch) */
  switches(): number;
  /** 그 처리(대기열 멈춤 → 기기 비움 → 내 상태)가 끝날 때까지 */
  switching(): Promise<void>;
}

export interface World extends Device {
  handler: Handler;
  clock: FakeClock;
  /** 연결: false면 모든 요청이 서버에 닿지 않는다. gate에 둔 경로는 그 약속이 풀릴 때까지 서버에 가지 않는다 */
  net: { online: boolean; offlinePaths: Set<string>; loseAnswer: Set<string>; requests: string[]; gate: Map<string, Promise<void>> };
  /** 같은 서버를 쓰는 새 기기 (새 폰, 다시 깐 앱). 화면은 그 기기로 바뀐다 */
  newDevice(): Promise<Device>;
  /** 운영 명령을 이 서버에 낸다 (예: ['product', 'update', 'game.minesweeper', '--status', 'hidden', '--reason', '시험', '--yes']) */
  admin(argv: string[]): Promise<{ code: number; text: string }>;
  close(): Promise<void>;
}

const settle = () => new Promise((r) => setTimeout(r, 0));

export async function world(): Promise<World> {
  const { db, close } = await testDb();
  await seed(db);
  // 2026-11-27 10:00 KST
  const clock = fakeClock('2026-11-27T01:00:00Z');
  const handler = buildServer({ db, config: testConfig, now: clock, verify: devVerifier() });
  const net: World['net'] = { online: true, offlinePaths: new Set<string>(), loseAnswer: new Set<string>(), requests: [], gate: new Map() };

  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    if (!net.online || net.offlinePaths.has(url.pathname)) throw new TypeError('fetch failed');
    const gate = net.gate.get(`${method} ${url.pathname}`);
    if (gate) await gate;
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    net.requests.push(`${method} ${url.pathname}`);
    const res = await call(handler, method, url.pathname + url.search, { headers, body: typeof init?.body === 'string' ? init.body : undefined });
    // 서버는 받아 반영했지만 답이 오는 길에 끊겼다 (한 번만)
    const lost = `${method} ${url.pathname}`;
    if (net.loseAnswer.delete(lost)) throw new TypeError('connection reset');
    return new Response(res.status === 204 ? null : (res.raw as Uint8Array<ArrayBuffer>), { status: res.status, headers: res.headers });
  }) as typeof globalThis.fetch;

  // 화면의 저장소를 잇는 것 (모듈 하나라 지금 화면에 보이는 기기 하나만 잇는다)
  const unbinds: Array<() => void> = [];
  const devices: Device[] = [];

  function makeDevice(): Device {
    const storage = memoryStore();
    const secrets = memoryStore();
    const timers: Device['timers'] = [];
    const signOuts: string[] = [];
    const schedule = (fn: () => void, ms: number) => timers.push({ fn, ms });
    let session!: Session;
    let switchCount = 0;
    let switchingNow: Promise<void> = Promise.resolve();
    const api = createApiClient({ base: 'http://arcade.test', fetch, token: () => session.token(), renew: (stale) => session.renew(stale) });
    const d: Device = {
      storage,
      secrets,
      api,
      session: null as unknown as Session,
      queue: null as unknown as SyncQueue,
      timers,
      async runTimers(limit = 50) {
        const delays: number[] = [];
        for (let i = 0; i < limit && timers.length > 0; i++) {
          const timer = timers.shift()!;
          delays.push(timer.ms);
          clock.advance(timer.ms);
          timer.fn();
          await settle();
          await d.queue.whenIdle();
        }
        return delays;
      },
      playPinball(coins, score) {
        return finishRun({ report: { boardId: 'pinball', coins, score }, value: score }, { queue: d.queue, ordering: 'higher', newKey, gameVersion: 0 });
      },
      async restart() {
        // 앞 대기열 객체가 늦게 알리지 않게 멈춘다 (저장은 그대로라 새 대기열이 이어 받는다)
        if (d.queue) await d.queue.whenIdle();
        for (const off of unbinds.splice(0)) off();
        timers.length = 0;
        session = createSession({
          secrets,
          guest: guestLogin(api),
          randomSecret: newDeviceSecret,
          onSwitched: () => {
            switchCount++;
            switchingNow = followAccountSwitch({ queue: d.queue, resetLocal: () => resetLocal({ storage, queue: d.queue }), refreshMe: () => refreshMe({ api, storage, queue: d.queue }) });
          },
        });
        await session.load();
        const queue = createSyncQueue({ api, storage, schedule });
        d.session = session;
        d.queue = queue;
        unbinds.push(bindWallet(), bindEntitlement(), bindAccount(), await startPlay(storage));
        await queue.start();
        await settle();
      },
      signOuts,
      linkDeps(googleName, kakaoName = googleName) {
        return {
          api,
          session: d.session,
          queue: d.queue,
          googleSignIn: async (nonce) => ({ idToken: `dev:${googleName}:${nonce}` }),
          googleSignOut: async () => void signOuts.push('google'),
          kakao: { signIn: async (nonce) => ({ idToken: `dev:${kakaoName}:${nonce}` }), signOut: async () => void signOuts.push('kakao') },
          resetLocal: () => resetLocal({ storage, queue: d.queue }),
          refreshMe: () => refreshMe({ api, storage, queue: d.queue }),
          // 판 사이 간격을 기다리는 것은 서버 시계로 흐른다
          wait: async (ms) => {
            clock.advance(ms);
          },
          now: () => clock().getTime(),
        };
      },
      ask: (method, path, body) => call(handler, method, path, { token: session.token() ?? undefined, body }),
      switches: () => switchCount,
      switching: async () => {
        await switchingNow;
        await d.queue.whenIdle();
      },
    };
    devices.push(d);
    return d;
  }

  const first = makeDevice();
  const w: World = Object.assign(first, {
    handler,
    clock,
    net,
    async newDevice() {
      const d = makeDevice();
      await d.restart();
      return d;
    },
    async admin(argv: string[]) {
      const io = fakeIo();
      const code = await runCli(argv, allCommands(db, 'test-ops', { dataDir: String(testConfig.dataDir ?? '/tmp/arcade-test'), bundlePublicKey: String(testConfig.bundlePublicKey ?? '') }), io);
      return { code, text: io.text() };
    },
    async close() {
      // 보내는 중인 요청과 그 뒤의 다시 받기가 끝난 뒤에 DB를 닫는다 (닫힌 DB에 요청이 가서 다음 테스트로 새지 않게)
      for (const d of devices) {
        d.timers.length = 0;
        await d.queue.clear();
      }
      for (const off of unbinds.splice(0)) off();
      emitLocalReset();
      playStore.set({ server: {}, local: {} });
      await close();
    },
  });
  // 저장소는 모듈 하나라 처음 상태에서 시작한다
  emitLocalReset();
  playStore.set({ server: {}, local: {} });
  await w.restart();
  return w;
}
