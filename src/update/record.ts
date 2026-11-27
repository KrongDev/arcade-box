/**
 * 기기 기록 (스펙 5.2 "갈아 끼우기", "스스로 돌아오기", "실패 알리기"). 순수 함수다: 읽고 쓰는 일은 flow.ts가 한다.
 *
 * - trying: "이 버전을 시도하는 중". 갈아 끼우기 직전에 적고, 그 묶음이 켜졌다고 알리면(onReady) 지운다.
 * - lastGood: 마지막으로 잘 켜진 받은 묶음. 새 묶음이 켜지지 못해 들어 있던 묶음으로 돌아왔을 때 한 번 더 갈 곳이다.
 * - failed: 이 기기에서 실패한 버전 (다시 받지 않는다). 최근 20개만 남긴다.
 * - attempts: 받은 파일이 깨졌던 횟수 (버전마다). 세 번째에 failed가 된다. 연결 문제는 세지 않는다.
 * - reported: 서버에 이미 알린 실패 버전 (한 번만 알린다).
 * - native: 기록을 적을 때의 네이티브 앱 버전. 바뀌면(스토어에서 새 앱을 받음) 기록을 비운다.
 */
export interface UpdateRecord {
  native: string | null;
  lastGood: number | null;
  trying: number | null;
  failed: number[];
  attempts: Record<string, number>;
  reported: number[];
}

export const EMPTY_RECORD: UpdateRecord = Object.freeze({ native: null, lastGood: null, trying: null, failed: [], attempts: {}, reported: [] }) as UpdateRecord;

/** 실패로 적어 두는 버전의 수 */
const FAILED_KEEP = 20;
/** 받은 파일이 이만큼 깨지면 그 버전을 실패로 적는다 */
const CORRUPT_LIMIT = 3;

const INT_MAX = 2_147_483_647;
const isVersion = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= INT_MAX;
const isVersionOrNull = (v: unknown): v is number | null => v === null || isVersion(v);
const isVersionList = (v: unknown): v is number[] => Array.isArray(v) && v.every(isVersion);

function isAttempts(v: unknown): v is Record<string, number> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  return Object.entries(v).every(([k, n]) => /^[1-9][0-9]{0,9}$/.test(k) && isVersion(Number(k)) && typeof n === 'number' && Number.isSafeInteger(n) && n >= 1);
}

/** 저장된 기록을 읽는다 (JSON 글이나 푼 값). 깨진 값, 옛 모양, 모르는 모양은 EMPTY_RECORD (Review Focus 3) */
export function readRecord(raw: unknown): UpdateRecord {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return EMPTY_RECORD;
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return EMPTY_RECORD;
  const r = value as Record<string, unknown>;
  if (!(r.native === null || typeof r.native === 'string')) return EMPTY_RECORD;
  if (!isVersionOrNull(r.lastGood) || !isVersionOrNull(r.trying)) return EMPTY_RECORD;
  if (!isVersionList(r.failed) || !isVersionList(r.reported) || !isAttempts(r.attempts)) return EMPTY_RECORD;
  // 실패는 최근 20개만 둔다 (더할 때와 같은 한도. 앱이 쓴 기록에서는 넘지 않지만 읽을 때도 지킨다)
  const failed = r.failed.slice(-FAILED_KEEP);
  return { native: r.native, lastGood: r.lastGood, trying: r.trying, failed, attempts: { ...r.attempts }, reported: r.reported.filter((v) => failed.includes(v)) };
}

/** failed에 더한다 (이미 있으면 그대로). 최근 20개만 남기고, 그 버전의 깨진 횟수는 지운다 */
function addFailed(record: UpdateRecord, version: number): UpdateRecord {
  const attempts = { ...record.attempts };
  delete attempts[String(version)];
  const failed = record.failed.includes(version) ? record.failed : [...record.failed, version].slice(-FAILED_KEEP);
  // 알린 목록도 failed에 남은 것만 둔다 (끝없이 늘지 않게)
  return { ...record, failed, attempts, reported: record.reported.filter((v) => failed.includes(v)) };
}

/**
 * 켤 때 한 번 (부품에 켜졌다고 알리기 전에). 스펙 5.2 "스스로 돌아오기":
 * 1. 네이티브 버전이 바뀌었으면 기록을 비운다 (스토어에서 새 앱을 받으면 Capacitor가 새 앱의 들어 있던 묶음에서 시작한다)
 * 2. 시도하던 버전이 지금 버전과 다르면 그 버전은 켜지지 못한 것이다 (부품이 10초 뒤 들어 있던 묶음으로 되돌렸다): failed로
 * 3. 그때 직전에 잘 켜진 버전이 기기에 있고 실패한 적이 없으면 recoverTo로 준다. 부르는 쪽은 그 버전을 시도한다고 적고(onTry)
 *    갈아 끼운다. 그것도 켜지지 못하면 2에서 failed가 되어 다시는 가지 않는다 (돌고 돌지 않는다)
 */
export function onBoot(
  record: UpdateRecord,
  now: { native: string; current: number; builtin: number; downloaded: readonly number[] },
): { record: UpdateRecord; recoverTo: number | null } {
  let r = record.native === now.native ? record : { ...EMPTY_RECORD, native: now.native };
  if (r.trying === null || r.trying === now.current) return { record: r, recoverTo: null };
  r = { ...addFailed(r, r.trying), trying: null };
  const last = r.lastGood;
  const recoverTo = last !== null && last !== now.current && now.downloaded.includes(last) && !r.failed.includes(last) ? last : null;
  return { record: r, recoverTo };
}

/** 이 버전을 시도하는 중이라고 적는다 (부품에 다음 묶음으로 정하기 직전에) */
export function onTry(record: UpdateRecord, version: number): UpdateRecord {
  return { ...record, trying: version };
}

/**
 * 지금 묶음이 켜졌다 (부품에 ready를 알린 뒤). 잘 켜진 버전으로 적고 시도 표시를 지운다.
 * 들어 있던 묶음이면 lastGood을 비운다: 들어 있던 묶음은 늘 있어서 "갈아 끼울 곳"으로 적지 않는다.
 */
export function onReady(record: UpdateRecord, current: number, builtin: number): UpdateRecord {
  return { ...record, lastGood: current === builtin ? null : current, trying: null };
}

/** 받은 파일이 깨졌다 (해시가 다름, 압축을 풀 수 없음). 연결 문제에는 부르지 않는다. 세 번째에 failed로 */
export function onCorruptDownload(record: UpdateRecord, version: number): UpdateRecord {
  if (record.failed.includes(version)) return record;
  const count = (record.attempts[String(version)] ?? 0) + 1;
  if (count >= CORRUPT_LIMIT) return addFailed(record, version);
  return { ...record, attempts: { ...record.attempts, [String(version)]: count } };
}

/** 아직 서버에 알리지 않은 실패 버전 하나 (없으면 null) */
export function toReport(record: UpdateRecord): number | null {
  return record.failed.find((v) => !record.reported.includes(v)) ?? null;
}

/** 서버에 알렸다 */
export function onReported(record: UpdateRecord, version: number): UpdateRecord {
  return record.reported.includes(version) ? record : { ...record, reported: [...record.reported, version] };
}

/** 남길 받은 묶음: 지금 것과 직전에 잘 켜진 것. 켜졌다고 알리기 전의 기록으로 부른다 (그래야 lastGood이 직전 것이다) */
export function keepBundles(record: UpdateRecord, current: number): number[] {
  return record.lastGood === null || record.lastGood === current ? [current] : [current, record.lastGood];
}

/** 껍데기 번호: 네이티브 앱 버전의 첫 자리 ('2.0.3' → 2). 읽을 수 없으면 0 */
export function shellApiOf(nativeVersion: string): number {
  const m = /^([0-9]{1,6})(\.|$)/.exec(nativeVersion);
  return m ? Number(m[1]) : 0;
}

/** 화면에 보이는 묶음 버전: 26112701 → '261127-01'. 8자리가 아니면 숫자 그대로 */
export function versionLabel(version: number): string {
  const text = String(version);
  return /^[0-9]{8}$/.test(text) ? `${text.slice(0, 6)}-${text.slice(6)}` : text;
}
