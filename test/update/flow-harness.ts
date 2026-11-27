import { generateKeyPairSync, sign } from 'node:crypto';
import type { Updater } from '../../src/platform/types.ts';
import { DownloadError } from '../../src/platform/types.ts';
import { APPLIED_KEY, BUILTIN_KEY, nativeKey, RECORD_KEY, runStartup, type FlowDeps, type FlowState } from '../../src/update/flow.ts';
import { manifestText } from '../../src/update/manifest.ts';
import { EMPTY_RECORD, readRecord, type UpdateRecord } from '../../src/update/record.ts';
import { verifyOffer } from '../../src/update/verify.ts';
import { memoryStore } from '../helpers/memory-store.ts';

/**
 * 켤 때의 흐름 테스트의 도구 (flow.test.ts): 가짜 시계, 서명한 답, 가짜 부품과 저장소.
 * 들어 있던 묶음은 100, 받은 묶음은 150·200처럼 쓴다. 네이티브 앱은 2.0.0(껍데기 2), 빌드 번호 1이다.
 */

/** 기록을 비우는 기준: 버전 이름 2.0.0, 빌드 번호 1 */
export const NATIVE = nativeKey('2.0.0', '1');

// ── 가짜 시계 ─────────────────────────────────────────────────

export function fakeClock() {
  let now = 0;
  const timers: Array<{ at: number; seq: number; fire: () => void }> = [];
  let seq = 0;
  /** 진짜 비동기 일(서명 확인의 SHA-512)이 끝나기 전에는 시계를 움직이지 않는다 */
  const real = new Set<Promise<unknown>>();
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      while (real.size > 0) await Promise.allSettled([...real]);
      await new Promise((r) => setImmediate(r));
    }
  };
  const at = (ms: number, fire: () => void) => timers.push({ at: now + ms, seq: seq++, fire });
  const fireNext = () => {
    timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
    const next = timers.shift()!;
    now = next.at;
    next.fire();
  };
  return {
    now: () => now,
    at,
    sleep: (ms: number) => new Promise<void>((resolve) => at(ms, resolve)),
    track<T>(p: Promise<T>): Promise<T> {
      real.add(p);
      void p.finally(() => real.delete(p)).catch(() => undefined);
      return p;
    },
    /** 약속이 끝날 때까지 시계를 다음 타이머로 옮겨 가며 돌린다 */
    async run<T>(p: Promise<T>): Promise<T> {
      let done = false;
      void p.then(
        () => (done = true),
        () => (done = true),
      );
      for (;;) {
        await settle();
        if (done) return p;
        if (timers.length === 0) throw new Error('멈춤: 기다리는 타이머가 없다');
        fireNext();
      }
    },
    /** 시계를 ms만큼 옮긴다 (그사이 타이머를 차례로) */
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        await settle();
        timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
        if (timers.length === 0 || timers[0].at > end) break;
        fireNext();
      }
      now = end;
      await settle();
    },
  };
}

// ── 서명한 답 ─────────────────────────────────────────────────

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const PUBLIC_KEY = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');

export function answer(version: number, over: Record<string, unknown> = {}) {
  const m = { version, sha256: 'ab'.repeat(32), sizeBytes: 1200, minShellApi: 2, ...over } as { version: number; sha256: string; sizeBytes: number; minShellApi: number };
  const signature = sign(null, Buffer.from(manifestText(m), 'utf8'), privateKey).toString('base64');
  return { url: `/v2/app/bundles/${version}.zip`, channel: 'live', minSupportedShellApi: 2, signature, ...m, ...over };
}

// ── 가짜 부품 ─────────────────────────────────────────────────

type Outcome = 'ok' | 'corrupt' | 'network' | 'hang';
export interface DownloadPlan {
  /** 받기를 시작한 뒤 끝나는 때 */
  ms: number;
  outcome: Outcome;
}

export interface Setup {
  record?: Partial<UpdateRecord> | string;
  current?: number | null;
  downloaded?: number[];
  /** 서버 답 (없으면 지금 버전과 같은 100) */
  release?: unknown;
  /** 답이 오는 때 (ms). 'never'면 오지 않는다. 'fail'이면 연결 실패 */
  releaseAt?: number | 'never' | 'fail';
  downloads?: DownloadPlan[];
  updater?: 'none';
  publicKey?: string;
  storageReadsFail?: boolean;
  setNextFails?: boolean;
  /** 저장된 "들어 있던 묶음" 버전 */
  builtinStored?: { native: string; version: number };
  /** 이 묶음의 config.bundleVersion (들어 있던 묶음이면 100, 받은 묶음이면 그 버전) */
  bundleVersion?: number;
  /** 앞으로 돌아와 다시 밟는 것 (켤 때가 아님) */
  resumed?: boolean;
  /** 네이티브 빌드 번호 (기본 '1') */
  nativeBuild?: string;
  /** 흐름을 시작할 때 페이지가 뜬 뒤 이미 지난 ms (기본 0). 느린 폰 흉내 */
  elapsedAtStart?: number;
  /** 지금 버전 묻기 코드가 예상하지 못한 예외를 던진다 (깨진 묶음 흉내) */
  releaseThrows?: boolean;
  reloadFails?: boolean;
  /** 저장된 갈아 끼운 묶음의 채널·크기 */
  appliedStored?: Record<string, { channel: string; sizeBytes: number }>;
}

export function harness(setup: Setup = {}, shared?: { clock: ReturnType<typeof fakeClock>; storage: ReturnType<typeof memoryStore> }) {
  const clock = shared?.clock ?? fakeClock();
  const initial: Record<string, string> = {};
  if (setup.record !== undefined) initial[RECORD_KEY] = typeof setup.record === 'string' ? setup.record : JSON.stringify({ ...EMPTY_RECORD, native: NATIVE, ...setup.record });
  if (setup.builtinStored) initial[BUILTIN_KEY] = JSON.stringify(setup.builtinStored);
  if (setup.appliedStored) initial[APPLIED_KEY] = JSON.stringify(setup.appliedStored);
  const storage = shared?.storage ?? memoryStore(initial);
  if (setup.storageReadsFail) storage.failReads(true);
  const log: string[] = [];
  const current = setup.current === undefined ? null : setup.current;
  const downloaded = new Set((setup.downloaded ?? []).map(String));
  const plans = [...(setup.downloads ?? [])];
  const progress: Array<[number, number]> = [];

  const updater: Updater = {
    async currentBundleId() {
      return current === null ? null : String(current);
    },
    async downloadedBundleIds() {
      return [...downloaded];
    },
    download(input) {
      log.push(`download ${input.bundleId} ${input.url}`);
      const plan = plans.shift() ?? { ms: 500, outcome: 'ok' as const };
      return new Promise<void>((resolve, reject) => {
        clock.at(Math.floor(plan.ms / 2), () => input.onProgress(600, 1200));
        if (plan.outcome === 'hang') return;
        clock.at(plan.ms, () => {
          if (plan.outcome !== 'network') input.onProgress(1200, 1200);
          if (plan.outcome === 'ok') {
            downloaded.add(input.bundleId);
            log.push(`downloaded ${input.bundleId}`);
            resolve();
          } else reject(new DownloadError(plan.outcome as 'corrupt' | 'network'));
        });
      });
    },
    async setNext(id) {
      log.push(`setNext ${id}`);
      if (setup.setNextFails) throw new Error('setNext 실패');
    },
    async reload() {
      log.push('reload');
      if (setup.reloadFails) throw new Error('reload 실패');
    },
    async ready() {
      log.push('ready');
    },
    async remove(id) {
      log.push(`remove ${id}`);
      downloaded.delete(id);
    },
  };

  const queries: Array<{ failed: number | null }> = [];
  const deps: FlowDeps = {
    updater: setup.updater === 'none' ? null : updater,
    storage: {
      getItem: (k) => storage.getItem(k),
      async setItem(k, v) {
        if (k === RECORD_KEY) log.push(`record ${JSON.stringify(JSON.parse(v).trying)}`);
        return storage.setItem(k, v);
      },
      removeItem: (k) => storage.removeItem(k),
    },
    fetchRelease(query) {
      queries.push(query);
      log.push(`fetch ${query.failed}`);
      if (setup.releaseThrows) throw new TypeError('깨진 묶음: 묻는 코드가 던짐');
      const at = setup.releaseAt ?? 100;
      return new Promise((resolve, reject) => {
        if (at === 'never') return;
        if (at === 'fail') return void clock.at(50, () => reject(new Error('연결 없음')));
        clock.at(at, () => resolve(setup.release ?? answer(100)));
      });
    },
    publicKey: setup.publicKey ?? PUBLIC_KEY,
    apiBase: 'https://api.test',
    native: '2.0.0',
    nativeBuild: setup.nativeBuild ?? '1',
    builtin: setup.bundleVersion ?? (current === null ? 100 : current),
    now: clock.now,
    sleep: clock.sleep,
    verify: (offer, key) => clock.track(verifyOffer(offer, key)),
    resumed: setup.resumed,
    elapsed: () => (setup.elapsedAtStart ?? 0) + clock.now(),
  };
  const states: FlowState[] = [];
  return {
    clock,
    storage,
    log,
    queries,
    states,
    progress,
    run: () => clock.run(runStartup(deps, (s) => states.push(s))),
    /** 시계를 돌리지 않고 시작만 한다 */
    start: () => runStartup(deps, (s) => states.push(s)),
    /** 지나간 단계 (같은 단계가 이어지면 하나로) */
    phases: () => states.map((s) => s.phase).filter((p, i, a) => i === 0 || a[i - 1] !== p),
    last: () => states.at(-1)!,
    record: () => readRecord(storage.data.get(RECORD_KEY) ?? null),
  };
}

