import { useMemo } from 'react';
import { equippedItemId } from '../game/equipped';
import type { GameId } from '../game/registry';
import { useSave } from '../game/save-context';
import type { GameHost } from '../games/contract.ts';
import { createSaveHost } from './host.ts';

/**
 * 게임 화면에 넘겨줄 GameHost — 이 작업에서는 옛 저장(useSave)으로 만든다 (Task 11에서 도메인 저장소로).
 * 저장이 바뀌면 새 host를 준다 (record()가 지금 기록을 보도록). 저장하는 함수들은 늘 최신 저장에 쓴다.
 */
export function useGameHost(gameId: GameId, onExit: () => void): GameHost {
  const api = useSave();
  return useMemo(
    () => createSaveHost(() => ({ ...api, equippedItemId: (slot: string) => equippedItemId(api.save, gameId, slot) }), gameId, onExit),
    [api, gameId, onExit],
  );
}
