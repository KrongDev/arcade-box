import { useEffect, useState, type ComponentType } from 'react';
import { useBackButton } from '../game-kit/useBackButton';
import type { GameHost, GameModule } from '../games/contract.ts';
import type { AppServices } from './boot.ts';
import { useGameHost } from './useGameHost';
import './GameScreen.css';

const NO_SLOTS: GameModule['slots'] = [];

/**
 * 게임 화면 — 게임 모듈의 화면을 열 때 읽어 띄운다 (빌드에서 게임마다 따로 나뉜 조각).
 * 읽는 동안에는 남색 바탕만 보여 주고(뒤로 버튼은 메인으로), 읽지 못하면 빈 화면에 갇히지 않게 메인으로 돌아가며 알린다.
 */
export function GameScreen({
  game,
  services,
  onExit,
  onLoadError,
}: {
  game: GameModule | undefined;
  services: AppServices;
  onExit: () => void;
  /** 게임 조각을 읽지 못했다 (메인 화면에 "게임을 열지 못했어요"를 잠깐 보여 준다) */
  onLoadError: () => void;
}) {
  const id = game?.id ?? '';
  const host = useGameHost(id, game?.slots ?? NO_SLOTS, services, onExit);
  const [screen, setScreen] = useState<{ id: string; Screen: ComponentType<{ host: GameHost }> } | null>(null);

  useEffect(() => {
    if (!game) {
      onExit();
      return;
    }
    let alive = true;
    game.load().then(
      (m) => {
        if (alive) setScreen({ id: game.id, Screen: m.default });
      },
      () => {
        if (alive) onLoadError();
      },
    );
    return () => {
      alive = false;
    };
  }, [game, onExit, onLoadError]);

  if (!screen || screen.id !== id) return <GameLoading onBack={onExit} />;
  const { Screen } = screen;
  return <Screen host={host} />;
}

/** 읽는 동안의 남색 바탕. 이때도 뒤로 버튼을 받는다 — 받는 곳이 없으면 안드로이드가 앱을 닫는다 (표 K2) */
function GameLoading({ onBack }: { onBack: () => void }) {
  useBackButton(onBack);
  return <div className="game-loading" aria-busy="true" />;
}
