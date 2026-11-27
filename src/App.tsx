import { useState } from 'react';
import { SaveProvider } from './game/SaveProvider';
import type { GameId } from './game/registry';
import Breakout from './pages/Breakout';
import Home from './pages/Home';
import Leaderboard from './pages/Leaderboard';
import Minesweeper from './pages/Minesweeper';
import Pinball from './pages/Pinball';
import Settings from './pages/Settings';
import Shop from './pages/Shop';

type ScreenId = 'home' | 'shop' | 'settings' | 'leaderboard' | GameId;

function App() {
  const [screen, setScreen] = useState<ScreenId>('home');

  // 지금 고른 게임 — 홈 오락기 화면·코인 표시·상점·순위표가 함께 쓴다
  const [game, setGame] = useState<GameId>('pinball');
  const goHome = () => setScreen('home');

  return (
    <SaveProvider>
      {screen === 'pinball' && <Pinball onExit={goHome} />}
      {screen === 'minesweeper' && <Minesweeper onExit={goHome} />}
      {screen === 'breakout' && <Breakout onExit={goHome} />}
      {screen === 'shop' && <Shop game={game} onGameChange={setGame} onExit={goHome} />}
      {screen === 'settings' && <Settings onExit={goHome} />}
      {screen === 'leaderboard' && <Leaderboard game={game} onExit={goHome} />}
      {screen === 'home' && (
        <Home
          game={game}
          onGameChange={setGame}
          onPlay={setScreen}
          onOpenShop={() => setScreen('shop')}
          onOpenSettings={() => setScreen('settings')}
          onOpenLeaderboard={() => setScreen('leaderboard')}
        />
      )}
    </SaveProvider>
  );
}

export default App;
