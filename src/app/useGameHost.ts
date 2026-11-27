import { useMemo } from 'react';
import { boardOrdering, catalogStore } from '../catalog/index.ts';
import { entitlementStore } from '../entitlement/index.ts';
import type { GameHost, SlotDef } from '../games/contract.ts';
import { playStore } from '../play/index.ts';
import { useStore } from '../ui/useStore';
import { walletStore, type WalletState } from '../wallet/index.ts';
import type { AppServices } from './boot.ts';
import { createGameHost } from './host.ts';

const selectConfirmed = (w: WalletState) => w.confirmed;

/**
 * 게임 화면에 넘겨줄 GameHost. 게임이 화면에 쓰는 값(확인된 코인, 보유·장착, 기록, 목록)이 바뀌면 새 host를 줘서
 * 게임 화면이 다시 그려진다 (예: 지뢰찾기 난이도 화면의 코인 카드). 못 보낸 코인·보내는 중이 바뀔 때는 다시 그리지 않는다.
 * host의 함수들은 늘 지금 저장소를 읽으므로, 판 도중에 host가 바뀌어도 같은 판이 이어진다.
 */
export function useGameHost(gameId: string, slots: readonly SlotDef[], services: AppServices, onExit: () => void): GameHost {
  const confirmed = useStore(walletStore, selectConfirmed);
  const entitlement = useStore(entitlementStore);
  const play = useStore(playStore);
  const { catalog } = useStore(catalogStore);
  return useMemo(() => {
    // 이 값들이 바뀌면 새 host를 만든다 (게임 화면을 다시 그리게). 값 자체는 host가 저장소에서 읽는다
    void [confirmed, entitlement, play, catalog];
    return createGameHost(
      gameId,
      { queue: services.queue, newKey: services.newKey, gameVersion: services.gameVersion, slots, ordering: (boardId) => boardOrdering(catalogStore.get().catalog, boardId) },
      onExit,
    );
  }, [gameId, slots, services, onExit, confirmed, entitlement, play, catalog]);
}
