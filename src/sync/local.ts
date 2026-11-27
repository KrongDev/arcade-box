import type { KeyValueStore } from '../platform/types.ts';
import { createHub } from './hub.ts';
import { forgetServerAnswers } from './me.ts';
import type { SyncQueue } from './queue.ts';
import { STORAGE_KEYS } from './send.ts';

/**
 * 계정이 바뀔 때(다른 계정으로 이어 하기, 로그아웃, 삭제) 기기의 보관 자료와 대기열을 비운다 (스펙 5.7).
 * 다른 사람의 못 보낸 판이 새 계정으로 가지 않게 대기열을 먼저 비운다. 목록(catalog)은 누구에게나 같아서 남긴다.
 */

const resetHub = createHub<[]>();

/** 도메인이 자기 저장소를 처음 상태로 돌리려고 등록한다 */
export const onLocalReset = resetHub.on;
export const emitLocalReset = resetHub.emit;

export async function resetLocal(deps: { storage: KeyValueStore; queue: SyncQueue }): Promise<void> {
  // 앞 계정에게 받는 중이던 답이 비운 뒤에 와서 앞 계정의 코인을 펴지 않게 먼저 표시한다 (그 답은 새로 받는다)
  forgetServerAnswers();
  await deps.queue.clear();
  for (const key of [STORAGE_KEYS.me, STORAGE_KEYS.records, STORAGE_KEYS.queue]) {
    await deps.storage.removeItem(key).catch(() => undefined);
  }
  // 대기열을 비운 것을 저장해 둔다 (지운 키를 다시 읽어도 빈 대기열이다)
  await deps.storage.setItem(STORAGE_KEYS.queue, '[]').catch(() => undefined);
  emitLocalReset();
}
