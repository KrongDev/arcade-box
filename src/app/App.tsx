import { useCallback, useEffect, useMemo, useState } from 'react';
import { SaveProvider } from '../game/SaveProvider';
import type { GameId } from '../game/registry';
import { GAME_MODULES, findGame } from '../games/index.ts';
import { HomeScreen } from '../home/HomeScreen.tsx';
import Leaderboard from '../pages/Leaderboard';
import Settings from '../pages/Settings';
import { claimAttendance } from '../reward/index.ts';
import { settingsStore } from '../settings/index.ts';
import type { QueueOp } from '../sync/index.ts';
import { ShopScreen } from '../shop/ShopScreen.tsx';
import { setHapticEnabled } from '../ui/haptic';
import { setSoundEnabled } from '../ui/sound/engine';
import { walletStore } from '../wallet/index.ts';
import type { AppServices } from './boot.ts';
import { GameScreen } from './GameScreen';

/** 지금 보이는 화면 */
type Screen = { kind: 'home' | 'shop' | 'settings' | 'leaderboard' } | { kind: 'game'; id: string };

/** 게임 조각을 읽지 못했을 때 메인 화면에 잠깐 보여 주는 글 */
const LOAD_FAILED = '게임을 열지 못했어요. 다시 눌러 주세요';
const NOTICE_MS = 3000;

/** 효과음·진동 설정을 소리 엔진과 진동에 바로 반영한다 (표 K3) */
function useSettingsEffect(): void {
  useEffect(() => {
    const apply = () => {
      const s = settingsStore.get();
      setSoundEnabled(s.sound);
      setHapticEnabled(s.haptic);
    };
    apply();
    return settingsStore.subscribe(apply);
  }, []);
}

function App({ services }: { services: AppServices }) {
  const [screen, setScreen] = useState<Screen>({ kind: 'home' });
  // 지금 고른 게임 — 오락기 화면·상점·순위표가 함께 쓴다
  const [game, setGame] = useState<string>('pinball');
  const [notice, setNotice] = useState<string | null>(null);
  useSettingsEffect();

  // 게임 화면이 host를 다시 만들지 않게 같은 함수를 넘긴다
  const goHome = useCallback(() => setScreen({ kind: 'home' }), []);
  const onLoadError = useCallback(() => {
    setNotice(LOAD_FAILED);
    setScreen({ kind: 'home' });
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(t);
  }, [notice]);

  // 받았으면 내 상태를 다시 받아 둔다 (기기에 저장된 내 상태의 잔액도 새 값이 되게)
  const claim = useCallback(async () => {
    const result = await claimAttendance({ api: services.api, newKey: services.newKey });
    if (result.kind === 'done' || result.kind === 'already') void services.refreshMe();
    return result;
  }, [services]);
  // 메인 화면이나 상점을 열 때: 목록을 받은 지 10분이 넘었으면 다시 받는다
  const onHomeShow = useCallback(() => void services.refreshCatalogIfStale(), [services]);
  const enqueue = useCallback((op: QueueOp) => services.queue.enqueue(op), [services]);
  const purchaseDeps = useMemo(
    () => ({ api: services.api, queue: services.queue, refreshMe: () => services.refreshMe(), balance: () => walletStore.get().confirmed }),
    [services],
  );

  return (
    <SaveProvider>
      {screen.kind === 'game' && <GameScreen game={findGame(screen.id)} services={services} onExit={goHome} onLoadError={onLoadError} />}
      {screen.kind === 'shop' && (
        <ShopScreen
          modules={GAME_MODULES}
          game={game}
          onGameChange={setGame}
          onExit={goHome}
          onShow={onHomeShow}
          purchaseDeps={purchaseDeps}
          newKey={services.newKey}
          enqueue={enqueue}
        />
      )}
      {screen.kind === 'settings' && <Settings onExit={goHome} />}
      {screen.kind === 'leaderboard' && <Leaderboard game={game as GameId} onExit={goHome} />}
      {screen.kind === 'home' && (
        <HomeScreen
          modules={GAME_MODULES}
          activeId={game}
          onActiveChange={setGame}
          onPlay={(id) => setScreen({ kind: 'game', id })}
          onOpenShop={() => setScreen({ kind: 'shop' })}
          onOpenSettings={() => setScreen({ kind: 'settings' })}
          onOpenLeaderboard={() => setScreen({ kind: 'leaderboard' })}
          claimAttendance={claim}
          purchaseDeps={purchaseDeps}
          newKey={services.newKey}
          onShow={onHomeShow}
          notice={notice}
        />
      )}
    </SaveProvider>
  );
}

export default App;
