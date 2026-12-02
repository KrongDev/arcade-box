import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { boardOrdering, catalogStore, everyoneSet, featureOn } from '../catalog/index.ts';
import { entitlementStore, owns } from '../entitlement/index.ts';
import type { GameModule } from '../games/contract.ts';
import { platform } from '../platform';
import { playStore, recordOf } from '../play/index.ts';
import { AdRewardCard } from '../reward/AdRewardCard.tsx';
import { AttendanceCard } from '../reward/AttendanceCard.tsx';
import { rewardStore, type AdRewardResult, type ClaimResult } from '../reward/index.ts';
import { RewardPopup } from '../reward/RewardPopup.tsx';
import type { PurchaseDeps } from '../shop/index.ts';
import { PurchaseFlow } from '../shop/PurchaseFlow.tsx';
import { ArcadeIcon } from '../ui/pixel/ArcadeIcon';
import { useStore } from '../ui/useStore';
import { NAV_BAR_OFFSET, useSafeArea } from '../ui/useSafeArea';
import { StoreNotice } from '../update/StoreNotice.tsx';
import { CoinStrip } from '../wallet/CoinStrip.tsx';
import { Cabinet } from './Cabinet.tsx';
import { cabinetSlides, headlineRecord, type CabinetSlide } from './cabinet.ts';
import { ExitDialog } from './ExitDialog.tsx';
import '../ui/styles/arcade.css';
import '../ui/styles/game-dialog.css';
import './HomeScreen.css';

/**
 * 메인 화면 — 화이트 오락기 (스펙 5.7·5.8, 시안 `screens.html` ①과 3번).
 * 맨 위의 "내 코인"은 게임 구분 없이 하나다. 게임 목록은 묶음과 서버 목록에 둘 다 있는 게임이다.
 * 안 산 게임의 "열기"는 살지 묻는 창을 띄운다 (시안 ②③).
 * 뒤로 버튼 (표 K2): 창이 떠 있으면 창만 닫고, 아니면 종료할지 묻는다.
 */
export function HomeScreen({
  modules,
  activeId,
  onActiveChange,
  onPlay,
  onOpenShop,
  onOpenSettings,
  onOpenLeaderboard,
  claimAttendance,
  watchAd,
  prepareAds,
  purchaseDeps,
  newKey,
  onShow,
  notice,
  storeNotice = false,
  covered = false,
  onModalChange,
}: {
  modules: readonly GameModule[];
  /** 지금 오락기 화면에 띄운 게임 (상점·순위표도 이 게임으로 열린다) */
  activeId: string;
  onActiveChange: (id: string) => void;
  onPlay: (id: string) => void;
  onOpenShop: () => void;
  onOpenSettings: () => void;
  onOpenLeaderboard: () => void;
  claimAttendance: () => Promise<ClaimResult>;
  /** 광고 보고 코인 받기. 광고 부품이 없으면(브라우저, 2.0.0) null이라 광고 카드가 없다 */
  watchAd: (() => Promise<AdRewardResult>) | null;
  /** 광고를 미리 불러 둔다 (광고 카드가 처음 보일 때) */
  prepareAds: () => void;
  /** 게임을 코인으로 살 때 (대기열 비우기 → 사기 → 내 상태 다시 받기) */
  purchaseDeps: PurchaseDeps;
  newKey: () => string;
  /** 메인 화면을 열 때 (목록이 오래됐으면 다시 받는다) */
  onShow: () => void;
  /** 잠깐 보여 줄 한 줄 (게임을 열지 못했을 때) */
  notice: string | null;
  /** 새 묶음이 더 새 앱을 요구해서 받지 않았다: 스토어 안내를 보여 준다 (스펙 5.2 표의 5번 줄) */
  storeNotice?: boolean;
  /** 시작 화면이 위를 덮고 있다: 뒤로 버튼은 시작 화면이 받는다 (보이지 않는 창이 열리거나 닫히지 않게) */
  covered?: boolean;
  /** 메인 화면 위에 창(사기, 보상, 종료 확인)이 떴는지 (30분 뒤 다시 밟을 때 창을 덮지 않게) */
  onModalChange?: (open: boolean) => void;
}) {
  const insets = useSafeArea();
  const { catalog } = useStore(catalogStore);
  const { owned } = useStore(entitlementStore);
  const play = useStore(playStore);
  /** 받은 보상 창 (출석, 광고) */
  const [reward, setReward] = useState<{ amount: number; title: string; note: string } | null>(null);
  const [exitOpen, setExitOpen] = useState(false);
  /** 살지 묻는 중인 게임 */
  const [buying, setBuying] = useState<CabinetSlide | null>(null);
  const closeBuying = useCallback(() => setBuying(null), []);
  /** 사는 중에는 뒤로 버튼이 창을 닫지 않는다 (산 것이 창 없이 조용히 반영되지 않게) */
  const buyingBusy = useRef(false);
  const onBuyingBusy = useCallback((busy: boolean) => {
    buyingBusy.current = busy;
  }, []);
  const closeReward = useCallback(() => setReward(null), []);
  const onAttendance = useCallback((amount: number) => setReward({ amount, title: '출석 보상', note: '내일 또 받을 수 있어요' }), []);
  // 광고 보상 창의 아래 줄은 받은 뒤 오늘 남은 횟수다 (카드의 글과 같다)
  const onAdReward = useCallback((amount: number) => {
    const left = rewardStore.get().adRewardsLeft;
    setReward({ amount, title: '광고 보상', note: left > 0 ? `오늘 ${left}번 남았어요` : '내일 다시 받을 수 있어요' });
  }, []);

  useEffect(() => {
    onShow();
  }, [onShow]);

  useEffect(() => {
    onModalChange?.(buying !== null || reward !== null || exitOpen);
  }, [onModalChange, buying, reward, exitOpen]);

  useEffect(() => {
    if (covered) return;
    return platform.onBack(() => {
      if (buying !== null) {
        if (!buyingBusy.current) setBuying(null);
      }
      else if (reward !== null) setReward(null);
      else setExitOpen((open) => !open);
    });
  }, [reward, buying, covered]);

  const slides = useMemo(() => {
    const everyone = everyoneSet(catalog);
    return cabinetSlides(catalog, modules, (id) => owns(id, owned, everyone));
  }, [catalog, modules, owned]);

  const best = useCallback(
    (gameId: string) => {
      const boards = modules.find((m) => m.id === gameId)?.boards.map((b) => b.id) ?? [];
      return headlineRecord(boards, (id) => recordOf(play, id, boardOrdering(catalog, id)).best);
    },
    [modules, play, catalog],
  );

  const onStart = useCallback(
    (slide: CabinetSlide) => {
      if (slide.playable) onPlay(slide.id);
      else if (slide.price !== null && slide.productId !== null) setBuying(slide);
    },
    [onPlay],
  );

  return (
    <main className="home ab-page" style={{ paddingTop: insets.top + NAV_BAR_OFFSET, paddingBottom: insets.bottom + 24 }}>
      <header className="home-top">
        <ArcadeIcon name="cabinet" size={48} />
        <span className="home-brand-name ab-pixel">아케이드박스</span>
        <button type="button" className="ab-icon-btn home-settings" aria-label="설정" onClick={onOpenSettings}>
          <ArcadeIcon name="gear" size={24} />
        </button>
      </header>

      <CoinStrip />

      {storeNotice && <StoreNotice onOpen={() => platform.openStore()} />}

      <Cabinet slides={slides} modules={modules} activeId={activeId} onActiveChange={onActiveChange} best={best} onStart={onStart} />

      <AttendanceCard claim={claimAttendance} onReward={onAttendance} />

      <AdRewardCard featureOn={featureOn(catalog, 'ads')} watch={watchAd} prepare={prepareAds} onReward={onAdReward} />

      {reward !== null && <RewardPopup amount={reward.amount} title={reward.title} note={reward.note} onClose={closeReward} />}

      <div className="home-tiles">
        <button type="button" className="home-tile ab-card" onClick={onOpenShop}>
          <ArcadeIcon name="bag" size={32} />
          <span className="home-tile-title">상점</span>
          <span className="home-tile-desc">꾸미기 아이템을 코인으로 사요</span>
        </button>
        <button type="button" className="home-tile ab-card" onClick={onOpenLeaderboard}>
          <ArcadeIcon name="trophy" size={32} />
          <span className="home-tile-title">순위표</span>
          <span className="home-tile-desc">다른 사람들과 기록을 겨뤄요</span>
        </button>
      </div>

      <p className="home-note">새 게임이 계속 추가돼요. 코인과 기록은 이 폰에 먼저 저장되고, 연결되면 서버에도 저장돼요.</p>

      {notice && (
        <div className="home-toast" role="alert" style={{ bottom: insets.bottom + 34 }}>
          {notice}
        </div>
      )}

      {buying && buying.price !== null && buying.productId !== null && (
        <PurchaseFlow
          target={{ productId: buying.productId, name: buying.name, price: buying.price, verb: 'open', icon: modules.find((m) => m.id === buying.id)?.icon }}
          deps={purchaseDeps}
          newKey={newKey}
          onDone={closeBuying}
          onClose={closeBuying}
          onBusyChange={onBuyingBusy}
        />
      )}

      {exitOpen && (
        <ExitDialog
          onStay={() => setExitOpen(false)}
          onExit={() => {
            setExitOpen(false);
            platform.exit();
          }}
        />
      )}
    </main>
  );
}
