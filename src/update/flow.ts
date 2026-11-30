import type { KeyValueStore, Updater } from '../platform/types.ts';
import { decide, type Decision } from './decide.ts';
import { isCorrupt, parse, readApplied, readText, startDownload, versionOfId, withApplied, write } from './flow-io.ts';
import { keepBundles, onBoot, onCorruptDownload, onReady, onReported, onTry, readRecord, shellApiOf, toReport, type UpdateRecord } from './record.ts';
import { readRelease, verifyOffer, type Offer } from './verify.ts';

/**
 * 켤 때의 흐름 (스펙 5.2). 화면(React)을 모르고 상태(FlowState)만 알린다. 부품·저장소·서버·시계는 넣어 받는다 (node --test).
 *
 *   기록 읽기 → onBoot → (직전 묶음으로 되돌리기) → 지금 버전 묻기(3초, 알릴 실패를 함께) → 서명 확인 → 정하기
 *   → ready() → onReady → 지금 것과 직전 것 말고는 지우기 → 결과대로 (받기·갈아 끼우기)
 *
 * 켜졌다고 알리는 때 (ready, 지휘자 결정): 받은 묶음으로 켜면 갱신하는 길(묻기 → 읽기 → 서명 확인 → 정하기)이 예상한 대로
 * 끝난 뒤에 알린다. 예상한 끝은 답을 받음·답이 없음(연결 없음, 3초 넘김, 모양 틀림)·서명이 틀림이다. 예상하지 못한 예외로 끝나면
 * 알리지 않는다: 앱은 그대로 열고, 부품이 10초 뒤 들어 있던 묶음으로 되돌리며, 시험 중(trying)으로 적어 둔 그 버전은 다음 켤 때 실패가 된다.
 * 그래서 다음 묶음을 받지 못하는 묶음은 스스로 빠진다. 받기·갈아 끼우기는 알린 뒤에 시작한다 (받는 동안 부품의 10초 시계가 돌지 않게).
 * 부품(안드로이드 8.10.0)은 앱이 켜질 때마다(LiveUpdate 생성자)와 reload() 때 10초 시계를 시작하고 ready()가 멈춘다:
 * 그래서 받은 묶음은 켤 때마다 알려야 하고, 앞으로 돌아와 다시 밟을 때(resumed)는 시계가 없어 알리지 않는다.
 * 들어 있던 묶음으로 돌 때는 되돌릴 곳이 없으니(부품의 rollback이 아무것도 하지 않는다) 바로 알린다.
 * 방금 받은 묶음으로 처음 뜨면(fresh) 화면은 준비 완료부터 보여 주고, 뒤에서 같은 확인을 한 번 돌려(받기는 하지 않는다) 끝나면 알린다.
 *
 * - 새 버전이 없으면 기다리는 것은 서버의 답뿐이다 (일부러 기다리지 않는다). 시작 화면의 움직임은 화면이 맡는다
 * - 받기는 10초까지 기다린다. 넘으면 지금 묶음으로 열고(slow) 뒤에서 마저 받아 다음 묶음으로 정해만 둔다
 * - 받은 파일이 깨졌을 때(corrupt)만 센다. 연결 문제(network)로는 기록을 바꾸지 않는다
 * - 갈아 끼울 때는 다음 묶음으로 정한(setNext) 뒤에 시도 중이라고 적고 다시 띄운다: 그 사이에 꺼져도 멀쩡한 버전을 실패로 적지 않는다
 * - 무엇이 실패해도 던지지 않고 지금 묶음으로 연다 (잘못된 묶음 하나로 앱이 못 켜지면 안 된다, 스펙 2절)
 */

export const CHECK_TIMEOUT_MS = 3000;
/**
 * 받은 묶음이 켜졌다고 알려야 하는 때 (페이지가 뜬 뒤 ms). 부품의 10초 시계는 페이지보다 먼저(웹뷰를 만들 때) 시작하므로 여유를 둔다:
 * 받은 묶음으로 켤 때 확인이 이때까지 끝나지 않았으면 기다리지 않고 알린다 (이미 지났으면 묻기 전에 알린다). 묻기는 그대로 3초까지
 * 기다리고, 늦게 온 답도 정하기에 쓴다. 느린 폰과 늦은 답 때문에 멀쩡한 묶음이 되돌려져 실패로 적히지 않게 한다 (검토 2차, 지휘자 결정).
 * 마감 전에 예외가 나면 그대로 알리지 않는다
 */
export const READY_DEADLINE_MS = 6000;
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
 * 갈아 끼운 묶음의 채널과 크기 (버전마다, 최근 셋). 그 묶음으로 다시 떴을 때는 화면을 서버 답 없이 보여 줘서 적어 둔다:
 * 테스터에게 먼저 준 묶음이면 시작 화면에 TEST, 준비 완료에 100%와 크기. 직전 묶음으로 되돌아가도 그 묶음의 값이 남는다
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
  /** 네이티브 앱 버전 이름 (platform.appVersion()). 껍데기 번호는 이것의 첫 자리 */
  native: string;
  /** 네이티브 앱 빌드 번호 (platform.appBuild()). 버전 이름이나 빌드 번호 가운데 하나만 바뀌어도 기록을 비운다 */
  nativeBuild: string;
  /** 이 묶음이 앱에 들어 있던 묶음일 때의 버전 (config.bundleVersion) */
  builtin: number;
  now(): number;
  sleep(ms: number): Promise<void>;
  /** 서명 확인 (기본 verifyOffer). 테스트가 진짜 확인을 감싸 기다릴 수 있게 넣는다 */
  verify?: (offer: Offer, publicKey: string) => Promise<boolean>;
  /** 앞으로 돌아와 다시 밟는 것 (켤 때가 아님): 켤 때의 규칙(onBoot, ready, 지우기)을 건너뛴다 */
  resumed?: boolean;
  /** 페이지가 뜬 뒤 지난 ms (앱에서는 performance.now()). 받은 묶음이 READY_DEADLINE_MS 안에 켜졌다고 알리도록 묻기를 줄인다 */
  elapsed(): number;
}

export type StartupResult = 'enter' | 'reloading' | 'blocked';

/**
 * 기록을 비우는 기준. Capacitor는 버전 이름이나 빌드 번호 가운데 하나만 바뀌어도 들어 있던 묶음으로 돌아가므로(스토어 업데이트)
 * 둘을 함께 본다. 화면의 VER 줄과 껍데기 번호는 버전 이름 그대로다
 */
export function nativeKey(version: string, build: string): string {
  return `${version}+${build}`;
}

/** 30분 넘게 뒤에 있었고 지금 화면이 (창이 떠 있지 않은) 메인 화면일 때만 시작 화면부터 다시 밟는다 (게임 중에는 끼어들지 않는다) */
export function shouldRestartOnResume(awayMs: number, screen: string): boolean {
  return awayMs > RESUME_AFTER_MS && screen === 'home';
}

/**
 * 시작 화면이 떠 있는 동안의 뒤로 버튼. 뒤에 그려진 메인 화면에는 닿지 않는다 (시작 화면이 없으면 메인 화면이 받는다, pass):
 * - 메인 화면으로 넘어가는 중: 아무것도 하지 않는다 (보이지 않는 종료 확인 창이 열리지 않게)
 * - 스토어 업데이트 화면(blocked): 앱을 닫는다 (막다른 곳이 되지 않게)
 * - 30분 뒤 다시 밟는 짧은 확인(resumed): 아무것도 하지 않는다 (메인 화면에서는 종료 확인을 거치니 확인 없이 닫지 않는다)
 * - 켤 때: 앱을 닫는다 (켤 때 처리기가 없을 때의 안드로이드 기본과 같다)
 */
export function backOnStart(state: { visible: boolean; leaving: boolean; resumed: boolean; blocked: boolean }): 'exit' | 'ignore' | 'pass' {
  if (!state.visible) return 'pass';
  if (state.leaving) return 'ignore';
  if (state.blocked) return 'exit';
  return state.resumed ? 'ignore' : 'exit';
}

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
    // 예상하지 못한 예외: 지금 묶음으로 열고 켜졌다고 알리지 않는다 (받은 묶음이면 부품이 10초 뒤 되돌린다)
    emit({ phase: 'offline' });
    return 'enter';
  }
}

async function withUpdater(deps: FlowDeps, updater: Updater, emit: (patch: Partial<FlowState>) => void): Promise<StartupResult> {
  const { storage } = deps;
  const saveRecord = (r: UpdateRecord) => write(storage, RECORD_KEY, r);
  const native = nativeKey(deps.native, deps.nativeBuild);

  // 읽기 다섯은 서로를 기다리지 않고 함께 시작한다 (느린 기기에서 하나씩 기다리면 약 1.5초). 결과를 쓰는 차례와 쓰기는 그대로다.
  // 앞의 것이 던져 뒤의 것을 기다리지 않게 되어도 처리되지 않은 거부가 남지 않게 표시해 둔다 (기다리면 그대로 던진다)
  const early = <T>(p: Promise<T>): Promise<T> => {
    p.catch(() => undefined);
    return p;
  };
  const currentIdRead = early(updater.currentBundleId());
  const downloadedRead = early(updater.downloadedBundleIds());
  const builtinRead = readText(storage, BUILTIN_KEY);
  const appliedRead = readText(storage, APPLIED_KEY);
  const recordRead = readText(storage, RECORD_KEY);

  const currentId = await currentIdRead;
  const onBuiltin = currentId === null;
  let downloaded = (await downloadedRead).map(versionOfId).filter((v): v is number => v !== null);

  // 들어 있던 묶음의 버전: 들어 있던 묶음으로 돌면 이 묶음의 것이고 적어 둔다. 받은 묶음으로 돌면 적어 둔 것 (없으면 0: 4번 줄을 건너뛴다)
  const stored = parse(await builtinRead) as { native?: unknown; version?: unknown } | null;
  let builtin: number;
  if (onBuiltin) {
    builtin = deps.builtin;
    if (stored?.native !== native || stored.version !== builtin) await write(storage, BUILTIN_KEY, { native, version: builtin });
  } else {
    builtin = stored?.native === native && typeof stored.version === 'number' && Number.isSafeInteger(stored.version) ? stored.version : 0;
  }
  const current = versionOfId(currentId) ?? builtin;

  // 갈아 끼운 묶음의 채널·크기는 버전마다 적는다: 직전 묶음으로 되돌아가도 그 묶음의 TEST와 크기가 남는다
  let appliedAll = readApplied(parse(await appliedRead));
  const applied = appliedAll[String(current)] ?? null;
  let channel: FlowState['channel'] = applied?.channel ?? null;
  const appliedSize = applied?.sizeBytes ?? 0;
  const saveApplied = (version: number, ch: 'live' | 'test', sizeBytes: number) => {
    appliedAll = withApplied(appliedAll, version, { channel: ch, sizeBytes });
    return write(storage, APPLIED_KEY, appliedAll);
  };

  let record = readRecord(await recordRead);
  // 남길 받은 묶음 (지금 것과 직전에 잘 켜진 것). 켜졌다고 적기 전의 기록으로 정한다: 그래야 직전 것이 남는다
  let keep: number[] | null = null;

  /** 다음 묶음으로 정하고 → 시도 중이라고 적고 → 다시 띄운다. 'set'은 정했지만 다시 띄우지 못함(다음에 켤 때 적용), 'failed'는 정하지 못함 */
  const apply = async (version: number, meta: { channel: 'live' | 'test'; sizeBytes: number } | null): Promise<'reloading' | 'set' | 'failed'> => {
    try {
      await updater.setNext(String(version));
    } catch {
      return 'failed';
    }
    record = onTry(record, version);
    await saveRecord(record);
    if (meta) await saveApplied(version, meta.channel, meta.sizeBytes);
    try {
      await updater.reload();
      return 'reloading';
    } catch {
      return 'set';
    }
  };

  /** 켜졌다고 알리고, 잘 켜진 것으로 적고, 지금 것과 직전 것 말고는 지운다 */
  const markReady = async () => {
    await updater.ready().catch(() => undefined);
    keep ??= keepBundles(record, current);
    record = onReady(record, current, builtin);
    await saveRecord(record);
    for (const v of downloaded.filter((d) => !(keep as number[]).includes(d))) {
      try {
        await updater.remove(String(v));
        downloaded = downloaded.filter((d) => d !== v);
      } catch {
        // 지우지 못해도 연다
      }
    }
  };

  /** 갱신하는 길: 지금 버전 묻기 → 읽기 → 서명 확인 → 정하기. 예상한 끝(답 있음·없음·모양 틀림·서명 틀림)은 모두 값을 돌려준다 */
  const check = async () => {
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
    // 켜졌다고 알린 뒤 지울 묶음으로는 갈아 끼우지 않는다 (정하기는 남길 것만 기기에 있는 것으로 본다)
    const kept = keep === null ? downloaded : downloaded.filter((d) => (keep as number[]).includes(d));
    const decision: Decision = decide(release, { shellApi: shellApiOf(deps.native), builtin, current, downloaded: kept }, record.failed, signatureOk);
    return { release, offer, decision };
  };

  /**
   * 받은 묶음: 확인을 돌리고, 예상한 대로 끝나거나 READY_DEADLINE_MS가 되면(먼저 오는 쪽) 켜졌다고 알린다. 이미 마감을 지났으면 묻기 전에 알린다.
   * 마감 전에 확인이 던지면 알리지 않고 그대로 던진다 (갱신하는 길이 깨진 묶음은 부품이 되돌린다)
   */
  const checkThenReady = async () => {
    const leftMs = Math.max(0, READY_DEADLINE_MS - deps.elapsed());
    let told = false;
    const tell = async () => {
      if (told) return;
      told = true;
      await markReady();
    };
    if (leftMs <= 0) await tell();
    const running = check();
    const first = await Promise.race([
      running.then(
        () => 'checked' as const,
        () => 'threw' as const,
      ),
      deps.sleep(leftMs).then(() => 'deadline' as const),
    ]);
    if (first === 'deadline') await tell();
    const result = await running;
    await tell();
    return result;
  };

  if (!deps.resumed) {
    const booted = onBoot(record, { native, current, builtin, downloaded });
    record = booted.record;
    await saveRecord(record);
    if (booted.recoverTo !== null) {
      // 새 묶음이 켜지지 못해 들어 있던 묶음으로 돌아왔다: 직전에 잘 켜진 묶음으로 한 번 더. 그것도 실패하면 onBoot가 막는다.
      // 그 묶음의 채널·크기 기록은 그대로 둔다 (테스터 묶음이었으면 TEST가 남는다)
      const result = await apply(booted.recoverTo, null);
      if (result === 'reloading') return result;
      if (result === 'set') {
        // 다음 묶음으로는 정했다: 다음에 켤 때 그 묶음이 뜨고, 시도 중 표시가 남아 실패를 알아본다
        await updater.ready().catch(() => undefined);
        emit({ phase: 'slow' });
        return 'enter';
      }
    }
    const fresh = !onBuiltin && record.trying === current && record.lastGood !== current;
    if (onBuiltin) {
      await markReady();
    } else {
      // 받은 묶음: 갱신하는 길이 끝날 때까지 시험 중으로 둔다 (끝나지 못하고 되돌려지면 다음 켤 때 실패가 된다)
      keep = keepBundles(record, current);
      if (record.trying !== current) {
        record = onTry(record, current);
        await saveRecord(record);
      }
    }
    if (fresh) {
      // 방금 받은 묶음으로 처음 떴다: 준비 완료부터 이어서 보여 주고, 뒤에서 같은 확인을 돌려(받기는 하지 않는다) 끝나면 알린다
      emit({ phase: 'ready', fresh: true, channel, received: appliedSize, total: appliedSize });
      void checkThenReady().catch(() => undefined);
      return 'enter';
    }
  }

  emit({ phase: 'check', channel });
  // 여기서 던지면 예상하지 못한 예외다: runStartup이 받아 켜졌다고 알리지 않고 연다
  const { release, offer, decision } = deps.resumed || onBuiltin ? await check() : await checkThenReady();
  if (offer !== null && offer.version === current) channel = offer.channel;

  // 다시 밟을 때: 뒤에서 받아 정해 둔 버전(trying)을 서버가 더는 주지 않으면(거둠) 풀고 지금 묶음을 다음 묶음으로 둔다
  if (deps.resumed && release !== null && record.trying !== null && record.trying !== current && !(decision.act === 'switch' && decision.version === record.trying)) {
    try {
      await updater.setNext(onBuiltin ? null : String(current));
      record = { ...record, trying: null };
      await saveRecord(record);
    } catch {
      // 풀지 못하면 다음에 켤 때 그 묶음이 뜨고, 그때 다시 묻는다
    }
  }

  const applyAndOpen = async (version: number, meta: { channel: 'live' | 'test'; sizeBytes: number }): Promise<StartupResult> => {
    const result = await apply(version, meta);
    if (result === 'reloading') return result;
    // 'set': 다음에 켤 때 적용된다. 'failed': 지금 묶음으로 연다
    emit({ phase: result === 'set' ? 'slow' : 'offline' });
    return 'enter';
  };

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
      return applyAndOpen(decision.version, { channel: (offer as Offer).channel, sizeBytes: (offer as Offer).sizeBytes });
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
    job.detach();
    if (first.kind === 'done') return applyAndOpen(o.version, { channel: o.channel, sizeBytes: o.sizeBytes });
    if (first.kind === 'failed') {
      if (isCorrupt(first.error)) {
        record = onCorruptDownload(record, o.version);
        await saveRecord(record);
      }
      emit({ phase: 'offline', channel: null });
      return 'enter';
    }
    // 10초를 넘었다: 지금 묶음으로 열고 뒤에서 마저 받는다. 다 받으면 다음 묶음으로 정해만 둔다 (다음에 켤 때 적용)
    emit({ phase: 'slow' });
    void settled.then(async (r) => {
      const latestText = await readText(storage, RECORD_KEY);
      const latest = latestText === undefined ? record : readRecord(latestText);
      if (r.kind === 'done') {
        try {
          await updater.setNext(id);
        } catch {
          return;
        }
        await saveRecord(onTry(latest, o.version));
        await saveApplied(o.version, o.channel, o.sizeBytes);
      } else if (isCorrupt(r.error)) {
        await saveRecord(onCorruptDownload(latest, o.version));
      }
    });
    return 'enter';
  }
}
