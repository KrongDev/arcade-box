import { catalogStore, everyoneSet } from '../catalog/index.ts';
import { entitlementStore, equippedItem, owns } from '../entitlement/index.ts';
import type { GameHost, SlotDef } from '../games/contract.ts';
import { finishRun, playStore, recordOf, type Ordering } from '../play/index.ts';
import type { QueueOp } from '../sync/index.ts';
import { walletStore } from '../wallet/index.ts';

/**
 * 게임 화면에 넘겨주는 GameHost를 도메인 저장소로 만든다 (스펙 5.5·5.7).
 * - 코인: 지갑의 확인된 코인 (못 보낸 코인은 더하지 않는다)
 * - 장착: 그 게임·자리에 장착한 것이 가진 것이면 그것, 아니면 자리의 기본 아이템
 * - 기록: 기기 기록과 서버 기록 가운데 좋은 쪽
 * - 한 판: 기기에 먼저 반영하고 대기열에 넣는다. 결과 창의 코인은 하루 상한을 미리 반영한 값이다
 * 값은 부를 때마다 저장소에서 읽는다. 값이 바뀌면 화면이 다시 그려지게 하는 것은 useGameHost가 한다.
 */
export interface HostDeps {
  queue: { ops(): readonly QueueOp[]; enqueue(op: QueueOp): void };
  newKey: () => string;
  /** 이 묶음의 버전 (개발 빌드는 0) */
  gameVersion: number;
  /** 그 게임의 꾸미기 자리 (게임 모듈의 slots) */
  slots: readonly SlotDef[];
  /** 순위표의 순서 (서버 목록의 boards[].ordering) */
  ordering: (boardId: string) => Ordering;
}

export function createGameHost(gameId: string, deps: HostDeps, onExit: () => void): GameHost {
  return {
    coins: () => walletStore.get().confirmed,
    equipped(slotId) {
      const slot = deps.slots.find((s) => s.id === slotId);
      if (!slot) return '';
      const { owned, equipped } = entitlementStore.get();
      const everyone = everyoneSet(catalogStore.get().catalog);
      return equippedItem(gameId, slot, equipped, (id) => owns(id, owned, everyone));
    },
    record: (boardId) => recordOf(playStore.get(), boardId, deps.ordering(boardId)),
    finishRun: (run) => finishRun(run, { queue: deps.queue, ordering: deps.ordering(run.report.boardId), newKey: deps.newKey, gameVersion: deps.gameVersion }),
    exit: onExit,
  };
}
