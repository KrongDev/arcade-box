import type { BoardRecord } from '../games/contract.ts';
import type { KeyValueStore } from '../platform/types.ts';
import { onDropped, onLocalReset, onMe, STORAGE_KEYS, type QueueOp } from '../sync/index.ts';
import { createStore, type Store } from '../ui/store.ts';
import { applyRun, mergeRecord, NO_RECORD, sameRecord, type Ordering } from './rules.ts';

/**
 * 내 기록. `server`는 마지막으로 받은 내 상태의 기록, `local`은 이 기기에서 낸 기록 가운데 서버가 아직 확인하지 않은 것이다.
 * 보여 주는 기록은 둘 가운데 좋은 쪽이다 (스펙 5.7). `local`은 기기에 저장해서(`arcade-box.records`) 껐다 켜도 남는다.
 */
export interface PlayState {
  server: Record<string, BoardRecord>;
  local: Record<string, BoardRecord>;
}

const INITIAL: PlayState = { server: {}, local: {} };

export const playStore: Store<PlayState> = createStore<PlayState>(INITIAL);

/** 순위표 하나의 보여 줄 기록 */
export function recordOf(state: PlayState, boardId: string, ordering: Ordering): BoardRecord {
  return mergeRecord(state.local[boardId] ?? NO_RECORD, state.server[boardId] ?? NO_RECORD, ordering);
}

const isNumOrNull = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isFinite(v));

/** 저장된 기기 기록을 읽는다. 깨져 있으면 빈 기록이고, 모양이 틀린 순위표만 버린다 */
export function readRecords(raw: string | null): Record<string, BoardRecord> {
  if (!raw) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const out: Record<string, BoardRecord> = {};
  for (const [id, r] of Object.entries(value)) {
    if (typeof r !== 'object' || r === null) continue;
    const { best, bestSeconds, cleared } = r as Record<string, unknown>;
    if (isNumOrNull(best) && isNumOrNull(bestSeconds) && typeof cleared === 'boolean') out[id] = { best, bestSeconds, cleared };
  }
  return out;
}

/** 서버 기록이 기기 기록을 따라잡은(둘을 합쳐도 서버 기록과 같은) 순위표는 기기 쪽에서 지운다 */
function prune(local: Record<string, BoardRecord>, server: Record<string, BoardRecord>, orderingOf: (boardId: string) => Ordering): Record<string, BoardRecord> {
  const out: Record<string, BoardRecord> = {};
  for (const [id, record] of Object.entries(local)) {
    const s = server[id] ?? NO_RECORD;
    if (!sameRecord(mergeRecord(record, s, orderingOf(id)), s)) out[id] = record;
  }
  return out;
}

/**
 * 서버가 규칙으로 버린 판의 순위표: 기기 기록을 대기열에 남은 같은 순위표의 판들로만 다시 쌓는다.
 * 이미 보낸 판의 기록은 서버 기록에 있다 (판을 버린 고리가 끝나면 sync가 내 상태를 다시 받는다).
 */
function rebuild(boardId: string, remaining: readonly QueueOp[], ordering: Ordering): BoardRecord | null {
  let record = NO_RECORD;
  for (const op of remaining) {
    if (op.kind !== 'run' || op.report.boardId !== boardId) continue;
    record = applyRun(record, { value: op.value, seconds: op.report.seconds, won: op.report.won }, ordering).record;
  }
  return sameRecord(record, NO_RECORD) ? null : record;
}

/**
 * 기록을 켠다: 기기 기록을 읽고, 내 상태와 버린 판에 잇고, 기기 기록이 바뀌면 저장한다. 끊는 함수를 돌려준다.
 * `orderingOf`는 순위표의 순서다 (목록의 boards[].ordering). 모르면 higher.
 * 저장된 기록을 읽지 못했으면 이번 실행 동안 저장하지 않는다 (읽지 못한 기록을 빈 것으로 덮지 않게).
 */
export async function startPlay(storage: KeyValueStore, opts: { orderingOf?: (boardId: string) => Ordering } = {}): Promise<() => void> {
  const orderingOf = opts.orderingOf ?? (() => 'higher' as const);
  let local: Record<string, BoardRecord> = {};
  let readable = true;
  try {
    local = readRecords(await storage.getItem(STORAGE_KEYS.records));
  } catch {
    readable = false;
  }
  playStore.set((s) => ({ ...s, local: { ...local, ...s.local } }));
  let saved = playStore.get().local;
  const offs = [
    onMe((me) => playStore.set((s) => ({ server: me.boards, local: prune(s.local, me.boards, orderingOf) }))),
    onDropped((op, _error, remaining) => {
      if (op.kind !== 'run') return;
      const boardId = op.report.boardId;
      playStore.set((s) => {
        const { [boardId]: _dropped, ...rest } = s.local;
        const record = rebuild(boardId, remaining, orderingOf(boardId));
        return { ...s, local: record ? { ...rest, [boardId]: record } : rest };
      });
    }),
    onLocalReset(() => playStore.set(INITIAL)),
    playStore.subscribe(() => {
      const next = playStore.get().local;
      if (next === saved || !readable) return;
      saved = next;
      void storage.setItem(STORAGE_KEYS.records, JSON.stringify(next)).catch(() => undefined);
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
