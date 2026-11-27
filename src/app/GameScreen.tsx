import { useEffect, useState, type ComponentType } from 'react';
import type { GameId } from '../game/registry';
import type { GameHost } from '../games/contract.ts';
import { findGame } from '../games/index.ts';
import { useGameHost } from './useGameHost';
import './GameScreen.css';

/**
 * 게임 화면 — 게임 모듈의 화면을 열 때 읽어 띄운다 (빌드에서 게임마다 따로 나뉜 조각).
 * 읽는 동안에는 남색 바탕만 보여 주고, 읽지 못하면 빈 화면에 갇히지 않게 메인으로 돌아간다.
 */
export function GameScreen({ id, onExit }: { id: GameId; onExit: () => void }) {
  const host = useGameHost(id, onExit);
  const [screen, setScreen] = useState<{ id: string; Screen: ComponentType<{ host: GameHost }> } | null>(null);

  useEffect(() => {
    const game = findGame(id);
    if (!game) {
      onExit();
      return;
    }
    let alive = true;
    game.load().then(
      (m) => {
        if (alive) setScreen({ id, Screen: m.default });
      },
      () => {
        if (alive) onExit();
      },
    );
    return () => {
      alive = false;
    };
  }, [id, onExit]);

  if (!screen || screen.id !== id) return <div className="game-loading" aria-busy="true" />;
  const { Screen } = screen;
  return <Screen host={host} />;
}
