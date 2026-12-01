import { ApiError, type ApiClient } from '../api/index.ts';
import type { KeyValueStore } from '../platform/types.ts';
import { createHub } from './hub.ts';
import { noteServerWrite, refreshMe, takeMeStale, writeEpoch } from './me.ts';
import { readQueue, SyncQueue, type QueueOp, type QueueState } from './queue.ts';

/**
 * 대기열을 서버와 기기 저장소에 잇는다: 항목마다 어느 경로로 무엇을 보내는지, 어떤 실패를 남기고 어떤 실패를 버리는지.
 * 보낸 결과는 알림(onQueueChange, onSent, onDropped)으로 나눠 주고, 도메인이 자기 저장소를 등록해 받는다.
 */

/** 기기에 두는 보관 자료의 키 (`platform.storage`). 계정이 바뀌면 이것들을 비운다 (local.ts) */
export const STORAGE_KEYS = {
  /** 마지막으로 받은 내 상태 */
  me: 'arcade-box.me',
  queue: 'arcade-box.queue',
  /** 서버가 아직 확인하지 않은 내 기록 */
  records: 'arcade-box.records',
} as const;

/**
 * 남겨 두고 다시 보낼 실패인지. **버리는 것은 서버가 규칙으로 거절한 것뿐이다**: JSON 오류 답을 준 4xx 가운데
 * 세션 문제(401)·시간 넘김(408)·너무 잦음(429)을 뺀 것 (400 invalid_*, 403 game_locked, 404, 409 idempotency_mismatch …).
 *
 * - 401: 세션이 끝났는데 다시 받기도 실패했다 (연결이 잠깐 끊김 등). 판을 버리면 번 코인을 잃으니 남긴다
 * - JSON이 아닌 답(`bad_response`): 공용 와이파이 로그인 페이지 같은 것이라 서버의 거절이 아니다
 * - ApiError가 아닌 실패: 무엇인지 모르니 버리지 않는다
 * - 광고 보상의 하루 한도(429 daily_limit)는 429여도 규칙 거절이다: 다시 보내도 오늘은 받지 않는다 (대기열을 막지 않게 버린다)
 */
export function keepForRetry(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  if (error.code === 'network' || error.code === 'bad_response') return true;
  if (error.status === 429 && error.code === 'daily_limit') return false;
  if (error.status === 401 || error.status === 408 || error.status === 429) return true;
  return !(error.status >= 400 && error.status < 500);
}

/** 판과 판 사이 3초 규칙에 걸렸다 (`server/src/play/rules.ts`의 tooFast: 429 too_fast) */
export function isTooFast(error: unknown): boolean {
  return error instanceof ApiError && error.status === 429 && error.code === 'too_fast';
}

/** 항목 하나를 서버에 보낸다. 모두 로그인이 필요한 경로다 */
export function sendOp(api: ApiClient, op: QueueOp): Promise<unknown> {
  const auth = { auth: true };
  switch (op.kind) {
    case 'run': {
      const body: Record<string, unknown> = { ...op.report, idempotencyKey: op.key };
      if (op.gameVersion !== null) body.gameVersion = op.gameVersion;
      return api.post('/v2/me/runs', body, auth);
    }
    case 'settings':
      return api.put('/v2/me/settings', op.patch, auth);
    case 'equip':
      return api.put('/v2/me/equipped', { productId: op.productId }, auth);
    case 'ad_reward':
      return api.post('/v2/me/ad-reward', { idempotencyKey: op.key }, auth);
  }
}

const changeHub = createHub<[QueueState]>();
/** fresh: 이 항목을 보낸 사이 다른 쓰기의 답이 오지 않았다 (거짓이면 답의 잔액은 낡았을 수 있다, me.ts의 writeEpoch) */
export interface SentMeta {
  fresh: boolean;
}
const sentHub = createHub<[QueueOp, unknown, SentMeta?]>();
const droppedHub = createHub<[QueueOp, unknown, readonly QueueOp[]]>();

/** 대기열의 크기·못 보낸 코인·보내는 중·연결 기다림이 바뀌었을 때 */
export const onQueueChange = changeHub.on;
/** 서버가 항목을 받았을 때 (판이면 답은 RunAnswer) */
export const onSent = sentHub.on;
/** 서버가 규칙으로 거절해 버렸을 때 */
export const onDropped = droppedHub.on;
export const emitQueueChange = changeHub.emit;
export const emitSent = sentHub.emit;
export const emitDropped = droppedHub.emit;

/** 같은 키를 알아본 서버가 처음 답을 다시 준 것인지 (판·구매·보상의 답에 replayed가 있다) */
export function isReplayed(answer: unknown): boolean {
  return typeof answer === 'object' && answer !== null && (answer as { replayed?: unknown }).replayed === true;
}

/**
 * 서버(api)와 기기 저장소에 이은 대기열을 만든다. 켤 때 한 번 만들고 `start()`를 부른다.
 * 대기열을 다 비운 고리에서 서버가 처음 답을 다시 준 판(잔액이 낡음)이나 버린 항목이 있었거나 도메인이 다시 받을 때라고 알렸으면,
 * 내 상태를 다시 받는다 (flush가 그것까지 기다린다).
 */
export function createSyncQueue(deps: { api: ApiClient; storage: KeyValueStore; schedule: (fn: () => void, ms: number) => void }): SyncQueue {
  // 항목마다 보낼 때의 쓰기 번호 (답이 왔을 때 그사이 다른 쓰기가 끼었는지 본다)
  const startedAt = new Map<QueueOp, number>();
  const queue: SyncQueue = new SyncQueue({
    send: (op) => {
      startedAt.set(op, writeEpoch());
      return sendOp(deps.api, op);
    },
    retryable: keepForRetry,
    tooFast: isTooFast,
    replayed: isReplayed,
    needsRefresh: takeMeStale,
    afterDrain: async () => {
      await refreshMe({ api: deps.api, storage: deps.storage, queue, retryLater: (again) => deps.schedule(again, 1000) });
    },
    load: () => deps.storage.getItem(STORAGE_KEYS.queue),
    save: (ops) => deps.storage.setItem(STORAGE_KEYS.queue, JSON.stringify(ops)),
    schedule: deps.schedule,
    onSent: (op, answer) => {
      const fresh = noteServerWrite(startedAt.get(op) ?? -1);
      startedAt.delete(op);
      emitSent(op, answer, { fresh });
    },
    onDropped: (op, error, remaining) => {
      startedAt.delete(op);
      emitDropped(op, error, remaining);
    },
    onChange: emitQueueChange,
  });
  return queue;
}

/** 저장소에 있는 대기열 (아직 대기열을 만들기 전, 켤 때 내 상태에 얹으려고) */
export async function storedQueue(storage: KeyValueStore): Promise<QueueOp[]> {
  try {
    return readQueue(await storage.getItem(STORAGE_KEYS.queue));
  } catch {
    return [];
  }
}
