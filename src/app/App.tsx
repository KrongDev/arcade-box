import { useCallback, useState } from 'react';
import { SaveProvider } from '../game/SaveProvider';
import type { GameId } from '../game/registry';
import { findGame } from '../games/index.ts';
import Home from '../pages/Home';
import Leaderboard from '../pages/Leaderboard';
import Minesweeper from '../pages/Minesweeper';
import Pinball from '../pages/Pinball';
import Settings from '../pages/Settings';
import Shop from '../pages/Shop';
import { GameScreen } from './GameScreen';

/** 지금 보이는 화면 */
type Screen = { kind: 'home' | 'shop' | 'settings' | 'leaderboard' } | { kind: 'game'; id: GameId };

function App() {
  const [screen, setScreen] = useState<Screen>({ kind: 'home' });

  // 지금 고른 게임 — 홈 오락기 화면·코인 표시·상점·순위표가 함께 쓴다
  const [game, setGame] = useState<GameId>('pinball');
  // 게임 화면이 host를 다시 만들지 않게 같은 함수를 넘긴다
  const goHome = useCallback(() => setScreen({ kind: 'home' }), []);

  return (
    <SaveProvider>
      {screen.kind === 'game' && (findGame(screen.id) ? <GameScreen id={screen.id} onExit={goHome} /> : null)}
      {screen.kind === 'game' && screen.id === 'pinball' && <Pinball onExit={goHome} />}
      {screen.kind === 'game' && screen.id === 'minesweeper' && <Minesweeper onExit={goHome} />}
      {screen.kind === 'shop' && <Shop game={game} onGameChange={setGame} onExit={goHome} />}
      {screen.kind === 'settings' && <Settings onExit={goHome} />}
      {screen.kind === 'leaderboard' && <Leaderboard game={game} onExit={goHome} />}
      {screen.kind === 'home' && (
        <Home
          game={game}
          onGameChange={setGame}
          onPlay={(id) => setScreen({ kind: 'game', id })}
          onOpenShop={() => setScreen({ kind: 'shop' })}
          onOpenSettings={() => setScreen({ kind: 'settings' })}
          onOpenLeaderboard={() => setScreen({ kind: 'leaderboard' })}
        />
      )}
    </SaveProvider>
  );
}

export default App;
