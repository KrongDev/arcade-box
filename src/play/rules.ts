import type { BoardRecord } from '../games/contract.ts';

/**
 * 내 기록의 규칙 — 서버(`server/src/play/rules.ts`의 applyResult, `validators.ts`의 caps)와 같은 뜻이다.
 * 기기에서 먼저 계산해서 연결이 없어도 "최고 기록!"이 바로 나오게 한다 (스펙 5.7).
 */

export type Ordering = 'higher' | 'lower';

export const NO_RECORD: BoardRecord = { best: null, bestSeconds: null, cleared: false };

function better(ordering: Ordering, value: number, than: number): boolean {
  return ordering === 'higher' ? value > than : value < than;
}

/** 깬 판의 시간은 서버처럼 0.1초로 반올림한다 */
const tenths = (s: number) => Math.round(s * 10) / 10;

/**
 * 지금까지의 기록에 판 하나를 반영한다.
 * - 최고 기록은 더 좋을 때만 바뀐다 (같은 값은 그대로). 0점과 null은 기록이 아니다 (서버 caps 검증기와 같다)
 * - 최고 시간은 깬 판의 시간이 더 짧을 때 바뀐다. 점수와 따로다 (보호를 써서 점수는 낮아도 시간은 최고일 수 있다)
 * - 처음 깬 판이면 firstClear
 */
export function applyRun(
  record: BoardRecord,
  run: { value: number | null; seconds?: number; won?: boolean },
  ordering: Ordering,
): { record: BoardRecord; isBest: boolean; isBestTime: boolean; firstClear: boolean } {
  const value = run.value === 0 && ordering === 'higher' ? null : run.value;
  const isBest = value !== null && (record.best === null || better(ordering, value, record.best));
  const won = run.won === true;
  const seconds = won && typeof run.seconds === 'number' && Number.isFinite(run.seconds) ? tenths(run.seconds) : null;
  const isBestTime = seconds !== null && (record.bestSeconds === null || seconds < record.bestSeconds);
  const firstClear = won && !record.cleared;
  if (!isBest && !isBestTime && !firstClear) return { record, isBest, isBestTime, firstClear };
  return {
    record: { best: isBest ? value : record.best, bestSeconds: isBestTime ? seconds : record.bestSeconds, cleared: record.cleared || won },
    isBest,
    isBestTime,
    firstClear,
  };
}

/** 기기 기록과 서버 기록 가운데 좋은 쪽 (항목마다) */
export function mergeRecord(local: BoardRecord, server: BoardRecord, ordering: Ordering): BoardRecord {
  const pick = (a: number | null, b: number | null, o: Ordering) => (a === null ? b : b === null ? a : better(o, a, b) ? a : b);
  return {
    best: pick(local.best, server.best, ordering),
    // 시간은 늘 짧을수록 좋다
    bestSeconds: pick(local.bestSeconds, server.bestSeconds, 'lower'),
    cleared: local.cleared || server.cleared,
  };
}

/** 두 기록이 같은지 */
export function sameRecord(a: BoardRecord, b: BoardRecord): boolean {
  return a.best === b.best && a.bestSeconds === b.bestSeconds && a.cleared === b.cleared;
}
