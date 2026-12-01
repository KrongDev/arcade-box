import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deleteAccount, linkAccount, logout, signInChoices, type LinkDeps } from '../account/index.ts';
import { canPlayGame, catalogStore, everyoneSet, featureOn, markFeatureOff } from '../catalog/index.ts';
import { entitlementStore, owns } from '../entitlement/index.ts';
import { GAME_MODULES, findGame } from '../games/index.ts';
import { HomeScreen } from '../home/HomeScreen.tsx';
import { fetchLeaderboard } from '../play/index.ts';
import { LeaderboardScreen, type BoardTab } from '../play/LeaderboardScreen.tsx';
import { AD_OFF_NOTICE, claimAttendance, rewardStore, watchAdForCoins } from '../reward/index.ts';
import { platform } from '../platform';
import { settingsStore } from '../settings/index.ts';
import { syncStatusOf } from '../settings/index.ts';
import { SettingsScreen, type AccountActions } from '../settings/SettingsScreen.tsx';
import { ShopScreen } from '../shop/ShopScreen.tsx';
import { resetLocal, type QueueOp } from '../sync/index.ts';
import { setHapticEnabled } from '../ui/haptic';
import { setSoundEnabled } from '../ui/sound/engine';
import { useStore } from '../ui/useStore';
import { backOnStart, shouldRestartOnResume, type FlowState, type StartupResult } from '../update/index.ts';
import { StartScreen } from '../update/StartScreen.tsx';
import { walletStore } from '../wallet/index.ts';
import type { AppServices } from './boot.ts';
import { GameScreen } from './GameScreen';

/** 지금 보이는 화면 */
type Screen = { kind: 'home' | 'shop' | 'settings' | 'leaderboard' } | { kind: 'game'; id: string };

/** 게임 조각을 읽지 못했을 때 메인 화면에 잠깐 보여 주는 글 */
const LOAD_FAILED = '게임을 열지 못했어요. 다시 눌러 주세요';
const NOTICE_MS = 3000;
/** 서버에서 계정이 바뀌어 처음 화면으로 왔을 때 잠깐 보여 주는 글 */
const ACCOUNT_SWITCHED = '계정 상태가 바뀌어 처음 화면으로 돌아왔어요';

/** 효과음·진동 설정을 소리 엔진과 진동에 바로 반영한다 (표 K3: 끄면 그 자리에서 꺼진다) */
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


/** 켤 때의 흐름 하나를 돌린다 (main.tsx가 update의 runStartup으로 만든다. 개발에서는 ?start=로 상태를 띄워 볼 수 있다) */
export type Startup = (opts: { resumed: boolean; onState: (state: FlowState) => void }) => Promise<StartupResult>;

/** 메인 화면 오락기의 화면 자리 (시작 화면이 그리로 줄어든다) */
const machineScreen = () => document.querySelector('.machine-crt')?.getBoundingClientRect() ?? null;

/**
 * 시작 화면 (스펙 5.2): 켤 때, 그리고 30분 넘게 뒤에 있다가 메인 화면으로 돌아왔을 때 흐름을 돌리고 시작 화면을 띄운다.
 * 흐름이 'enter'로 끝나면 메인 화면을 뒤에 그리고 시작 화면이 그 오락기 화면으로 줄어든다. 'reloading'이면 웹이 다시 뜨고,
 * 'blocked'면 시작 화면에 머문다 (스토어 업데이트 안내).
 */
function useStartScreen(startup: Startup, screenKind: () => string) {
  const [start, setStart] = useState<{ run: number; resumed: boolean } | null>({ run: 1, resumed: false });
  const [flow, setFlow] = useState<FlowState | null>(null);
  const [result, setResult] = useState<StartupResult | null>(null);
  /** 메인 화면을 그려도 된다 (처음 'enter' 뒤로는 늘) */
  const [entered, setEntered] = useState(false);
  const [storeNotice, setStoreNotice] = useState(false);
  /** 시작 화면이 줄어드는 동안 메인 화면이 뒤로 물러난다 */
  const [pullback, setPullback] = useState(false);
  /** 메인 화면으로 넘어가는 중 (시작 화면 층이 아직 있다) */
  const leavingRef = useRef(false);
  /** 지금 실행의 결과 (뒤로 버튼이 스토어 업데이트 화면을 알아보게) */
  const resultRef = useRef<StartupResult | null>(null);
  useEffect(() => {
    resultRef.current = result;
  }, [result]);
  const runRef = useRef(0);
  const startRef = useRef(start);
  useEffect(() => {
    startRef.current = start;
  }, [start]);

  useEffect(() => {
    // 같은 실행을 두 번 돌리지 않는다 (개발의 StrictMode가 effect를 두 번 부른다)
    if (!start || runRef.current === start.run) return;
    const run = start.run;
    runRef.current = run;
    let last: FlowState | null = null;
    void startup({
      resumed: start.resumed,
      onState: (state) => {
        last = state;
        if (runRef.current === run) setFlow(state);
      },
    }).then((r) => {
      if (runRef.current !== run) return;
      setResult(r);
      if (r === 'enter') {
        setStoreNotice(last?.storeNotice ?? false);
        setEntered(true);
      }
    });
  }, [start, startup]);

  // 30분 넘게 뒤에 있다가 메인 화면으로 돌아오면 시작 화면부터 다시 (게임 중이나 다른 화면이면 끼어들지 않는다)
  useEffect(
    () =>
      platform.onResume((awayMs) => {
        if (startRef.current !== null || !shouldRestartOnResume(awayMs, screenKind())) return;
        setFlow(null);
        setResult(null);
        setStart({ run: runRef.current + 1, resumed: true });
      }),
    [screenKind],
  );

  // 시작 화면이 떠 있는 동안 뒤로 버튼은 시작 화면이 받는다 (뒤의 메인 화면에 닿지 않는다, update의 backOnStart)
  useEffect(() => {
    if (!start) return;
    leavingRef.current = false;
    const resumed = start.resumed;
    return platform.onBack(() => {
      if (backOnStart({ visible: true, leaving: leavingRef.current, resumed, blocked: resultRef.current === 'blocked' }) === 'exit') platform.exit();
    });
  }, [start]);

  const onLeaving = useCallback((reduced: boolean) => {
    leavingRef.current = true;
    setPullback(!reduced);
  }, []);
  const onDone = useCallback(() => {
    setStart(null);
    setPullback(false);
  }, []);

  return { start, flow, canLeave: result === 'enter' && entered, entered, storeNotice, pullback, onLeaving, onDone };
}

/**
 * 화면 전환 (스펙 5.5의 app). 화면은 도메인의 화면을 쓰고, 서버·대기열·세션은 켤 때 만든 것(boot.ts)을 넘겨준다.
 * 뒤로 버튼은 화면마다 받는다 (표 K2): 게임 중이면 일시정지, 창이 떠 있으면 창만 닫고, 그 밖의 화면이면 메인으로, 메인이면 종료 확인.
 */
function App({ services, startup }: { services: AppServices; startup: Startup }) {
  const [screen, setScreen] = useState<Screen>({ kind: 'home' });
  const screenRef = useRef<Screen['kind']>('home');
  useEffect(() => {
    screenRef.current = screen.kind;
  }, [screen]);
  /** 메인 화면 위에 창이 떠 있으면 'home-modal' (30분 뒤 다시 밟지 않는다) */
  const homeModalRef = useRef(false);
  const onHomeModalChange = useCallback((open: boolean) => {
    homeModalRef.current = open;
  }, []);
  const screenKind = useCallback(() => (screenRef.current === 'home' && homeModalRef.current ? 'home-modal' : screenRef.current), []);
  const boot = useStartScreen(startup, screenKind);
  const [appVersion, setAppVersion] = useState('');
  useEffect(() => {
    void platform.appVersion().then(setAppVersion);
  }, []);
  // 지금 고른 게임 — 오락기 화면·상점·순위표가 함께 쓴다
  const [game, setGame] = useState<string>('pinball');
  const [notice, setNotice] = useState<string | null>(null);
  useSettingsEffect();
  const syncStatus = useStore(walletStore, syncStatusOf);
  const { catalog } = useStore(catalogStore);
  const { owned } = useStore(entitlementStore);

  // 게임 화면이 host를 다시 만들지 않게 같은 함수를 넘긴다
  const goHome = useCallback(() => setScreen({ kind: 'home' }), []);
  // 게임에서 메인으로 돌아올 때: 못 보낸 판이 있으면 예약을 기다리지 않고 한 번 보내 본다
  const exitGame = useCallback(() => {
    setScreen({ kind: 'home' });
    services.nudge();
  }, [services]);
  const onLoadError = useCallback(() => {
    setNotice(LOAD_FAILED);
    setScreen({ kind: 'home' });
  }, []);
  // 서버에서 계정이 바뀐 것을 알았다 (답을 잃은 이어 하기·로그아웃, 다른 폰에서 삭제): 기기는 이미 비웠다. 처음 화면으로
  useEffect(
    () =>
      services.onAccountSwitched(() => {
        window.scrollTo(0, 0);
        setGame('pinball');
        setScreen({ kind: 'home' });
        setNotice(ACCOUNT_SWITCHED);
      }),
    [services],
  );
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
  // 광고 보고 코인 받기 (광고·카카오 설계 5.1): 광고 부품이 없으면(브라우저, 2.0.0) null이라 카드가 없다.
  // 광고는 카드가 처음 보일 때 한 번, 본 뒤에 다시 미리 불러 둔다 (실패하면 다음에 카드가 보일 때 다시)
  const adsPrepared = useRef(false);
  const prepareAds = useCallback(() => {
    const ads = platform.ads;
    if (!ads || adsPrepared.current) return;
    adsPrepared.current = true;
    void ads.prepare().catch(() => {
      adsPrepared.current = false;
    });
  }, []);
  const watchAd = useMemo(() => {
    const ads = platform.ads;
    if (!ads) return null;
    return async () => {
      const result = await watchAdForCoins({ ads, queue: services.queue, newKey: services.newKey, coins: rewardStore.get().adRewardCoins });
      if (result.kind === 'off') {
        // 쓰는 도중 서버 스위치를 껐다: 카드를 바로 숨기고 서버의 글을 잠깐 보여 준다
        markFeatureOff('ads');
        setNotice(AD_OFF_NOTICE);
        return result;
      }
      void ads.prepare().catch(() => undefined);
      return result;
    };
  }, [services]);
  // 메인 화면이나 상점을 열 때: 목록을 받은 지 10분이 넘었으면 다시 받는다
  const onHomeShow = useCallback(() => void services.refreshCatalogIfStale(), [services]);
  const enqueue = useCallback((op: QueueOp) => services.queue.enqueue(op), [services]);
  const purchaseDeps = useMemo(
    () => ({ api: services.api, queue: services.queue, refreshMe: () => services.refreshMe(), balance: () => walletStore.get().confirmed }),
    [services],
  );
  const loadBoard = useCallback((boardId: string) => fetchLeaderboard(services.api, boardId), [services]);
  // 계정 흐름 (스펙 5.6, 광고·카카오 설계 5.2): 연결·이어 하기·로그아웃·삭제. 구글·카카오 로그인 창은 플랫폼의 것 (없으면 버튼을 숨긴다)
  const linkDeps = useMemo<LinkDeps>(
    () => ({
      api: services.api,
      session: services.session,
      queue: services.queue,
      googleSignIn: platform.googleSignIn,
      googleSignOut: platform.googleSignOut,
      kakao: platform.kakao,
      resetLocal: () => resetLocal({ storage: services.storage, queue: services.queue }),
      refreshMe: () => services.refreshMe(),
    }),
    [services],
  );
  // 카카오 버튼은 서버의 카카오 스위치(목록의 features.kakaoLogin)가 켜져 있을 때만 (받아 둔 목록이 없으면 꺼짐)
  const kakaoOn = featureOn(catalog, 'kakaoLogin');
  const account = useMemo<AccountActions>(
    () => ({
      canSignIn: signInChoices({ googleSignIn: linkDeps.googleSignIn, kakao: linkDeps.kakao, kakaoOn }),
      link: async (provider, progress) => {
        const result = await linkAccount(linkDeps, provider, progress);
        // 쓰는 도중 서버가 카카오 스위치를 껐다: 버튼을 바로 숨긴다 (글은 계정 묶음이 보여 준다)
        if (result.kind === 'off' && provider === 'kakao') markFeatureOff('kakaoLogin');
        return result;
      },
      logout: (progress) => logout(linkDeps, progress),
    }),
    [linkDeps, kakaoOn],
  );
  const erase = useCallback(() => deleteAccount(linkDeps), [linkDeps]);
  // 광고 개인정보 설정: 광고를 쓰는 동안(스위치 켜짐, 2.1.0 부품)만. 설정은 동의가 필요한 곳(유럽 등)에서만 줄을 보인다
  const adPrivacy = featureOn(catalog, 'ads') ? (platform.ads?.privacyOptions ?? null) : null;
  // 지운 뒤에는 처음 화면 (맨 위, 첫 게임)
  const onErased = useCallback((message?: string) => {
    window.scrollTo(0, 0);
    setGame('pinball');
    setScreen({ kind: 'home' });
    if (message) setNotice(message);
  }, []);

  // 순위표 탭: 할 수 있는 게임(누구나 가진 게임과 산 게임, 판매를 멈췄어도 가진 게임)의 순위표. 이름은 게임 모듈의 것
  const boards = useMemo<BoardTab[]>(() => {
    const everyone = everyoneSet(catalog);
    return GAME_MODULES.filter((m) => {
      const game = catalog.games.find((g) => g.id === m.id);
      return !!game && canPlayGame(game, (id) => owns(id, owned, everyone));
    }).flatMap((m) => m.boards.map((b) => ({ id: b.id, label: b.label, scoreNote: m.scoreNote })));
  }, [catalog, owned]);
  const firstBoardOfGame = findGame(game)?.boards[0]?.id ?? '';

  return (
    <>
      {boot.entered && (
        <div className={boot.pullback ? 'app-stage app-pullback' : 'app-stage'}>
          {screen.kind === 'game' && <GameScreen game={findGame(screen.id)} services={services} onExit={exitGame} onLoadError={onLoadError} />}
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
          {screen.kind === 'settings' && (
            <SettingsScreen onExit={goHome} enqueue={enqueue} syncStatus={syncStatus} account={account} erase={erase} onErased={onErased} adPrivacy={adPrivacy} />
          )}
          {screen.kind === 'leaderboard' && <LeaderboardScreen boards={boards} initialBoard={firstBoardOfGame} load={loadBoard} onExit={goHome} />}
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
              watchAd={watchAd}
              prepareAds={prepareAds}
              purchaseDeps={purchaseDeps}
              newKey={services.newKey}
              onShow={onHomeShow}
              notice={notice}
              storeNotice={boot.storeNotice}
              covered={boot.start !== null}
              onModalChange={onHomeModalChange}
            />
          )}
        </div>
      )}
      {boot.start && (
        <StartScreen
          key={boot.start.run}
          flow={boot.flow}
          resumed={boot.start.resumed}
          canLeave={boot.canLeave}
          appVersion={appVersion}
          bundleVersion={services.gameVersion}
          target={machineScreen}
          onStore={platform.openStore}
          onLeaving={boot.onLeaving}
          onDone={boot.onDone}
        />
      )}
    </>
  );
}

export default App;
