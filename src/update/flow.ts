import type { KeyValueStore, Updater } from '../platform/types.ts';
import { decide } from './decide.ts';
import { keepBundles, onBoot, onCorruptDownload, onReady, onReported, onTry, readRecord, shellApiOf, toReport, type UpdateRecord } from './record.ts';
import { readRelease, verifyOffer, type Offer } from './verify.ts';

/**
 * 켤 때의 흐름 (스펙 5.2). 화면(React)을 모르고 상태(FlowState)만 알린다. 부품·저장소·서버·시계는 넣어 받는다 (node --test).
 *
 *   기록 읽기 → onBoot → (직전 묶음으로 되돌리기: setNext + reload) → ready() → onReady → 지금 것과 직전 것 말고는 지우기
 *   → 지금 버전 묻기 (3초, 알릴 실패를 함께) → 서명 확인 → decide → 결과대로
 *
 * - ready()는 지금 버전을 묻기 전에 부른다 (서버 답을 기다리지 않는다). 새 묶음이 10초 안에 부르지 못하면 부품이 되돌린다
 * - 새 버전이 없으면 기다리는 것은 서버의 답뿐이다 (일부러 기다리지 않는다). 시작 화면의 움직임은 화면이 맡는다
 * - 받기는 10초까지 기다린다. 넘으면 지금 묶음으로 열고(slow) 뒤에서 마저 받아 다음 묶음으로 정해만 둔다
 * - 받은 파일이 깨졌을 때(corrupt)만 센다. 연결 문제(network)로는 기록을 바꾸지 않는다
 * - 무엇이 실패해도 던지지 않고 지금 묶음으로 연다 (잘못된 묶음 하나로 앱이 못 켜지면 안 된다, 스펙 2절)
 */

export const CHECK_TIMEOUT_MS = 3000;
export const DOWNLOAD_WAIT_MS = 10000;
export const RESUME_AFTER_MS = 30 * 60 * 1000;

/** 기기 기록 (record.ts의 UpdateRecord) */
export const RECORD_KEY = 'arcade-box.update';
/**
 * 들어 있던 묶음의 버전. 받은 묶음으로 돌 때는 들어 있던 묶음의 버전을 알 길이 없어서(설정값은 지금 묶음의 것이다),
 * 들어 있던 묶음으로 돌 때 네이티브 버전과 함께 적어 둔다. 스토어에서 새 앱을 받으면 Capacitor가 들어 있던 묶음에서 시작하므로 다시 적힌다
 */
export const BUILTIN_KEY = 'arcade-box.update.builtin';
/**
 * 갈아 끼운 묶음의 채널과 크기. 그 묶음으로 다시 떴을 때는 서버에 묻지 않아서 적어 둔다:
 * 테스터에게 먼저 준 묶음이면 시작 화면에 TEST, 준비 완료에 100%와 크기
 */
export const APPLIED_KEY = 'arcade-box.update.applied';

export type Phase = 'splash' | 'on' | 'check' | 'download' | 'ready' | 'offline' | 'slow' | 'blocked';

export interface FlowState {
  /** 흐름이 알리는 것은 check부터다. splash·on은 시작 화면이 켜지며 스스로 보여 준다 */
  phase: Phase;
  /** 받은 바이트 / 전체 바이트 (받는 중) */
  received: number;
  total: number;
  /** 방금 받은 묶음으로 다시 떴다: 준비 완료부터 이어서 보여 준다 */
  fresh: boolean;
  /** 보여 주는 묶음의 채널 ('test'면 TEST). 모르면 null */
  channel: 'live' | 'test' | null;
  /** 그 묶음이 더 새 껍데기를 요구해서 받지 않았다: 메인 화면에 스토어 안내 */
  storeNotice: boolean;
}

export interface FlowDeps {
  /** 브라우저는 null: 받지 않고 지금 묶음으로 연다 */
  updater: Updater | null;
  storage: KeyValueStore;
  /** `GET /v2/app/release` (세션이 있으면 토큰을 붙이고, failed가 있으면 `?failed=`). 답의 몸을 그대로 준다 */
  fetchRelease(query: { failed: number | null }): Promise<unknown>;
  publicKey: string;
  apiBase: string;
  /** platform.appVersion() */
  native: string;
  /** 이 묶음이 앱에 들어 있던 묶음일 때의 버전 (config.bundleVersion) */
  builtin: number;
  now(): number;
  sleep(ms: number): Promise<void>;
  /** 서명 확인 (기본 verifyOffer). 테스트가 진짜 확인을 감싸 기다릴 수 있게 넣는다 */
  verify?: (offer: Offer, publicKey: string) => Promise<boolean>;
  /** 앞으로 돌아와 다시 밟는 것 (켤 때가 아님): 켤 때의 규칙(onBoot, ready, 지우기)을 건너뛴다 */
  resumed?: boolean;
}

export type StartupResult = 'enter' | 'reloading' | 'blocked';

/** 30분 넘게 뒤에 있었고 지금 화면이 메인 화면일 때만 시작 화면부터 다시 밟는다 (게임 중에는 끼어들지 않는다) */
export function shouldRestartOnResume(awayMs: number, screen: string): boolean {
  return awayMs > RESUME_AFTER_MS && screen === 'home';
}

const INT_MAX = 2_147_483_647;

/** 부품의 묶음 ID('26112701')를 버전으로. 모양이 틀리면 null */
function versionOfId(id: string | null): number | null {
  if (id === null || !/^[1-9][0-9]{0,9}$/.test(id)) return null;
  const n = Number(id);
  return n <= INT_MAX ? n : null;
}

/** 저장소 읽기. 없으면 null, 읽지 못하면 undefined (던지지 않는다) */
async function readText(storage: KeyValueStore, key: string): Promise<string | null | undefined> {
  try {
    return await storage.getItem(key);
  } catch {
    return undefined;
  }
}

function parse(text: string | null | undefined): unknown {
  if (typeof text !== 'string') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function write(storage: KeyValueStore, key: string, value: unknown): Promise<void> {
  try {
    await storage.setItem(key, JSON.stringify(value));
  } catch {
    // 쓰기 실패는 여는 것을 막지 않는다
  }
}

/** 같은 묶음을 두 번 받지 않는다 (뒤에서 마저 받는 중에 다시 밟을 때). 부품마다 묶음 ID로 */
const inflight = new WeakMap<Updater, Map<string, { promise: Promise<void>; listeners: Set<(received: number, total: number) => void> }>>();

function startDownload(updater: Updater, input: { bundleId: string; url: string; sha256: string }, onProgress: (received: number, total: number) => void) {
  let jobs = inflight.get(updater);
  if (!jobs) inflight.set(updater, (jobs = new Map()));
  const table = jobs;
  let job = table.get(input.bundleId);
  if (!job) {
    const listeners = new Set<(received: number, total: number) => void>();
    const promise = updater
      .download({ ...input, onProgress: (r, t) => listeners.forEach((l) => l(r, t)) })
      .finally(() => table.delete(input.bundleId));
    job = { promise, listeners };
    table.set(input.bundleId, job);
  }
  const listeners = job.listeners;
  listeners.add(onProgress);
  return { promise: job.promise, detach: () => listeners.delete(onProgress) };
}

const isCorrupt = (error: unknown) => typeof error === 'object' && error !== null && (error as { kind?: unknown }).kind === 'corrupt';

export async function runStartup(deps: FlowDeps, onState: (state: FlowState) => void): Promise<StartupResult> {
  let state: FlowState = { phase: 'check', received: 0, total: 0, fresh: false, channel: null, storeNotice: false };
  const emit = (patch: Partial<FlowState>) => {
    state = { ...state, ...patch };
    onState(state);
  };
  const updater = deps.updater;
  if (updater === null) {
    // 브라우저: 갈아 끼울 수 없으니 묻지도 않는다
    emit({ phase: 'check' });
    emit({ phase: 'ready' });
    return 'enter';
  }
  try {
    return await withUpdater(deps, updater, emit);
  } catch {
    // 부품이나 저장소가 뜻밖에 던졌다: 지금 묶음으로 연다. 켜졌다는 알림은 해 둔다 (멀쩡한 묶음을 되돌리지 않게)
    await updater.ready().catch(() => undefined);
    emit({ phase: 'offline' });
    return 'enter';
  }
}

async function withUpdater(deps: FlowDeps, updater: Updater, emit: (patch: Partial<FlowState>) => void): Promise<StartupResult> {
  const { storage } = deps;
  const saveRecord = (r: UpdateRecord) => write(storage, RECORD_KEY, r);

  const currentId = await updater.currentBundleId();
  let downloaded = (await updater.downloadedBundleIds()).map(versionOfId).filter((v): v is number => v !== null);

  // 들어 있던 묶음의 버전: 들어 있던 묶음으로 돌면 이 묶음의 것이고 적어 둔다. 받은 묶음으로 돌면 적어 둔 것 (없으면 0: 4번 줄을 건너뛴다)
  const stored = parse(await readText(storage, BUILTIN_KEY)) as { native?: unknown; version?: unknown } | null;
  let builtin: number;
  if (currentId === null) {
    builtin = deps.builtin;
    if (stored?.native !== deps.native || stored.version !== builtin) await write(storage, BUILTIN_KEY, { native: deps.native, version: builtin });
  } else {
    builtin = stored?.native === deps.native && typeof stored.version === 'number' && Number.isSafeInteger(stored.version) ? stored.version : 0;
  }
  const current = versionOfId(currentId) ?? builtin;

  const hint = parse(await readText(storage, APPLIED_KEY)) as { version?: unknown; channel?: unknown; sizeBytes?: unknown } | null;
  const applied = hint?.version === current ? hint : null;
  let channel: FlowState['channel'] = applied?.channel === 'live' || applied?.channel === 'test' ? applied.channel : null;
  const appliedSize = typeof applied?.sizeBytes === 'number' && Number.isSafeInteger(applied.sizeBytes) && applied.sizeBytes > 0 ? applied.sizeBytes : 0;
  const saveApplied = (version: number, ch: 'live' | 'test', sizeBytes: number) => write(storage, APPLIED_KEY, { version, channel: ch, sizeBytes });

  let record = readRecord(await readText(storage, RECORD_KEY));

  // 다시 켜졌다고 알리고 갈아 끼운다 (시도 중 → 실패 → 직전 버전)
  const apply = async (version: number, ch: 'live' | 'test', sizeBytes: number): Promise<StartupResult> => {
    record = onTry(record, version);
    await saveRecord(record);
    await saveApplied(version, ch, sizeBytes);
    try {
      await updater.setNext(String(version));
    } catch {
      // 다음 묶음으로 정하지 못했다: 시도 표시를 지운다 (다음에 켤 때 멀쩡한 버전을 실패로 적지 않게)
      record = { ...record, trying: null };
      await saveRecord(record);
      emit({ phase: 'offline' });
      return 'enter';
    }
    try {
      await updater.reload();
      return 'reloading';
    } catch {
      // 다음 묶음으로는 정했다: 다음에 켤 때 적용된다
      emit({ phase: 'slow' });
      return 'enter';
    }
  };

  if (!deps.resumed) {
    const booted = onBoot(record, { native: deps.native, current, builtin, downloaded });
    record = booted.record;
    await saveRecord(record);
    if (booted.recoverTo !== null) {
      // 새 묶음이 켜지지 못해 들어 있던 묶음으로 돌아왔다: 직전에 잘 켜진 묶음으로 한 번 더. 그것도 실패하면 onBoot가 막는다
      const result = await apply(booted.recoverTo, 'live', 0);
      if (result === 'reloading') return result;
    }
    const fresh = record.trying !== null && record.trying === current;
    await updater.ready().catch(() => undefined);
    // 남길 것은 켜졌다고 적기 전의 기록으로 정한다: 그래야 직전에 잘 켜진 것이 남는다
    const keep = keepBundles(record, current);
    record = onReady(record, current, builtin);
    await saveRecord(record);
    for (const v of downloaded.filter((d) => !keep.includes(d))) {
      try {
        await updater.remove(String(v));
        downloaded = downloaded.filter((d) => d !== v);
      } catch {
        // 지우지 못해도 연다
      }
    }
    if (fresh) {
      // 방금 받은 묶음으로 다시 떴다: 준비 완료부터 이어서 보여 주고 지금 버전을 다시 묻지 않는다
      emit({ phase: 'ready', fresh: true, channel, received: appliedSize, total: appliedSize });
      return 'enter';
    }
  }

  emit({ phase: 'check', channel });
  const failed = toReport(record);
  const answer = await Promise.race([
    deps.fetchRelease({ failed }).then(
      (value) => ({ ok: true as const, value }),
      () => ({ ok: false as const }),
    ),
    deps.sleep(CHECK_TIMEOUT_MS).then(() => ({ ok: false as const })),
  ]);
  if (answer.ok && failed !== null) {
    record = onReported(record, failed);
    await saveRecord(record);
  }
  const release = answer.ok ? readRelease(answer.value) : null;
  const offer = release?.offer ?? null;
  const verify = deps.verify ?? verifyOffer;
  const signatureOk = offer !== null && (await verify(offer, deps.publicKey).catch(() => false));
  if (offer !== null && offer.version === current) channel = offer.channel;

  const decision = decide(release, { shellApi: shellApiOf(deps.native), builtin, current, downloaded }, record.failed, signatureOk);
  switch (decision.act) {
    case 'block':
      emit({ phase: 'blocked', channel });
      return 'blocked';
    case 'open':
      // 답이 없으면 "연결 없음", 답을 받았으면 (받을 것이 없거나 받지 않기로 했으면) 준비 완료
      emit({ phase: release === null ? 'offline' : 'ready', channel, storeNotice: decision.why === 'needs-newer-shell' });
      return 'enter';
    case 'reset':
      try {
        await updater.setNext(null);
        await updater.reload();
        return 'reloading';
      } catch {
        emit({ phase: 'offline', channel });
        return 'enter';
      }
    case 'switch':
      return apply(decision.version, (offer as Offer).channel, (offer as Offer).sizeBytes);
    case 'download':
      return download(decision.offer);
  }

  async function download(o: Offer): Promise<StartupResult> {
    const id = String(o.version);
    emit({ phase: 'download', received: 0, total: o.sizeBytes, channel: o.channel });
    const job = startDownload(updater, { bundleId: id, url: deps.apiBase + o.url, sha256: o.sha256 }, (received, total) =>
      emit({ phase: 'download', received, total: total > 0 ? total : o.sizeBytes }),
    );
    const settled = job.promise.then(
      () => ({ kind: 'done' as const }),
      (error: unknown) => ({ kind: 'failed' as const, error }),
    );
    const first = await Promise.race([settled, deps.sleep(DOWNLOAD_WAIT_MS).then(() => ({ kind: 'late' as const }))]);
    if (first.kind === 'done') {
      job.detach();
      return apply(o.version, o.channel, o.sizeBytes);
    }
    if (first.kind === 'failed') {
      job.detach();
      if (isCorrupt(first.error)) {
        record = onCorruptDownload(record, o.version);
        await saveRecord(record);
      }
      emit({ phase: 'offline', channel: null });
      return 'enter';
    }
    // 10초를 넘었다: 지금 묶음으로 열고 뒤에서 마저 받는다. 다 받으면 다음 묶음으로 정해만 둔다 (다음에 켤 때 적용)
    job.detach();
    emit({ phase: 'slow' });
    void settled.then(async (r) => {
      const latestText = await readText(storage, RECORD_KEY);
      let latest = latestText === undefined ? record : readRecord(latestText);
      if (r.kind === 'done') {
        latest = onTry(latest, o.version);
        await saveRecord(latest);
        await saveApplied(o.version, o.channel, o.sizeBytes);
        try {
          await updater.setNext(id);
        } catch {
          await saveRecord({ ...latest, trying: null });
        }
      } else if (isCorrupt(r.error)) {
        await saveRecord(onCorruptDownload(latest, o.version));
      }
    });
    return 'enter';
  }
}
