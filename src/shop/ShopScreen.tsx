import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { canPlayGame, catalogStore, everyoneSet, shopEntries, type ShopEntry } from '../catalog/index.ts';
import { entitlementStore, equip, equippedItem, owns } from '../entitlement/index.ts';
import type { GameModule } from '../games/contract.ts';
import { platform } from '../platform';
import type { QueueOp } from '../sync/index.ts';
import { haptic } from '../ui/haptic';
import { Coin, Lock } from '../ui/icons/gameIcons';
import { ChevronLeft } from '../ui/icons/icons';
import { objectParticle } from '../ui/korean';
import { GameIcon } from '../ui/pixel/ArcadeIcon';
import { PixelPicture } from '../ui/pixel/PixelPicture';
import { useStore } from '../ui/useStore';
import { NAV_BAR_OFFSET, useSafeArea } from '../ui/useSafeArea';
import { walletStore, type WalletState } from '../wallet/index.ts';
import type { PurchaseDeps } from './purchase.ts';
import { PurchaseFlow } from './PurchaseFlow.tsx';
import { ShopItemCard } from './ShopItemCard.tsx';
import '../ui/styles/arcade.css';
import '../ui/styles/game-dialog.css';
import './ShopScreen.css';

const selectConfirmed = (w: WalletState) => w.confirmed;
const selectPending = (w: WalletState) => w.pending;

/**
 * 상점 (스펙 5.8, 표 K9): 게임별 탭, 자리별 아이템. 모양은 게임 모듈이, 가격과 판매 여부는 서버 목록이 정한다.
 * 보이는 아이템은 서버 목록에 있거나 내가 가진 것이다. 가진 것만 장착되고, 사면 바로 장착한다 (장착은 대기열로 보낸다).
 * 광고 보상 버튼은 없다 (표 D5). 상점을 열 때 목록이 오래됐으면 다시 받는다.
 */
export function ShopScreen({
  modules,
  game: selectedGame,
  onGameChange,
  onExit,
  onShow,
  purchaseDeps,
  newKey,
  enqueue,
}: {
  modules: readonly GameModule[];
  /** 메인 화면에서 고른 게임 — 상점은 이 게임 아이템으로 열리고, 안에서 바꾸면 앱 전체의 지금 게임도 바뀐다 */
  game: string;
  onGameChange: (id: string) => void;
  onExit: () => void;
  onShow: () => void;
  purchaseDeps: PurchaseDeps;
  newKey: () => string;
  enqueue: (op: QueueOp) => void;
}) {
  const insets = useSafeArea();
  const { catalog } = useStore(catalogStore);
  const { owned, equipped } = useStore(entitlementStore);
  const balance = useStore(walletStore, selectConfirmed);
  const pending = useStore(walletStore, selectPending);
  const [buying, setBuying] = useState<ShopEntry | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    onShow();
  }, [onShow]);

  /** 사는 중에는 뒤로 버튼이 창을 닫지 않는다 */
  const buyingBusy = useRef(false);
  const onBuyingBusy = useCallback((busy: boolean) => {
    buyingBusy.current = busy;
  }, []);
  useEffect(() => {
    return platform.onBack(() => {
      if (buying) {
        if (!buyingBusy.current) setBuying(null);
      } else onExit();
    });
  }, [buying, onExit]);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  const showToast = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), message.length > 24 ? 3200 : 1800);
  }, []);

  const isOwned = useMemo(() => {
    const everyone = everyoneSet(catalog);
    return (id: string) => owns(id, owned, everyone);
  }, [catalog, owned]);

  // 탭: 서버 목록에 있는 게임. 할 수 없는(안 산) 게임은 자물쇠를 달고 누를 수 없다 (판매를 멈췄어도 가졌으면 열린다)
  const tabs = useMemo(
    () =>
      modules
        .filter((m) => catalog.games.some((g) => g.id === m.id))
        .map((m) => {
          const game = catalog.games.find((g) => g.id === m.id);
          return { module: m, name: game?.name || m.name, playable: !!game && canPlayGame(game, isOwned) };
        }),
    [modules, catalog, isOwned],
  );
  const open = tabs.filter((t) => t.playable);
  // 고른 게임을 아직 안 샀으면 할 수 있는 첫 게임 상점을 보여 준다
  const current = open.find((t) => t.module.id === selectedGame) ?? open[0];
  const module = current?.module;

  const entries = useMemo(() => (module ? shopEntries(module, catalog, isOwned) : []), [module, catalog, isOwned]);
  const isEquipped = (entry: ShopEntry) => {
    const slot = module?.slots.find((s) => s.id === entry.item.slot);
    return !!module && !!slot && equippedItem(module.id, slot, equipped, isOwned) === entry.item.id;
  };

  const wear = (entry: ShopEntry) => {
    if (!module) return;
    equip({ gameId: module.id, slot: entry.item.slot, productId: entry.item.id }, { enqueue });
    haptic('tap', 0);
    showToast(`${entry.name}${objectParticle(entry.name)} 장착했어요`);
  };

  return (
    <main className="shop ab-page" style={{ paddingTop: insets.top + NAV_BAR_OFFSET, paddingBottom: insets.bottom + 24 }}>
      <header className="shop-header">
        <div className="ab-head">
          <button type="button" className="ab-icon-btn" aria-label="홈으로" onClick={onExit}>
            <ChevronLeft size={22} />
          </button>
          <h1 className="ab-plate">
            <span className="ab-stripe">상점</span>
          </h1>
        </div>
        <p className="shop-subtitle">게임을 고르면 그 게임의 아이템이 보여요</p>
      </header>

      {tabs.length > 1 && (
        <div className="ab-tabs shop-games" role="tablist" aria-label="게임 선택">
          {tabs.map((t) => (
            <button
              key={t.module.id}
              type="button"
              role="tab"
              aria-selected={t.module.id === module?.id}
              aria-label={t.playable ? undefined : `${t.name}, 아직 열지 않았어요`}
              disabled={!t.playable}
              className={!t.playable ? 'ab-tab is-locked' : t.module.id === module?.id ? 'ab-tab is-active' : 'ab-tab'}
              onClick={() => onGameChange(t.module.id)}
            >
              {t.playable ? <GameIcon icon={t.module.icon} size={16} /> : <Lock size={16} />} {t.name}
            </button>
          ))}
        </div>
      )}

      <section className="shop-balance ab-card" aria-label="내 코인">
        <p className="shop-balance-label">
          <Coin size={16} /> 내 코인
        </p>
        <p className="shop-balance-amount ab-lcd">
          <Coin size={32} /> {balance.toLocaleString('ko-KR')}
        </p>
        <p className="shop-balance-desc">코인은 모든 게임에서 함께 써요</p>
      </section>

      {module?.slots.map((slot) => {
        const items = entries.filter((e) => e.item.slot === slot.id);
        if (items.length === 0) return null;
        return (
          <section key={slot.id} className="shop-section" aria-label={slot.name}>
            <h2 className="shop-section-title">{slot.name}</h2>
            <ul className="shop-grid">
              {items.map((entry) => (
                <ShopItemCard key={entry.item.id} entry={entry} equipped={isEquipped(entry)} balance={balance} pending={pending} onBuy={setBuying} onEquip={wear} />
              ))}
            </ul>
          </section>
        );
      })}

      <p className="shop-footnote">코인과 산 아이템은 서버에 저장돼요. 연결이 끊겨도 장착은 이 폰에 먼저 반영돼요.</p>

      <button type="button" className="ab-btn ab-btn--ghost ab-btn--block shop-home-button" onClick={onExit}>
        홈으로
      </button>

      {toast && (
        <div className="shop-toast" role="status" style={{ bottom: insets.bottom + 34 }}>
          {toast}
        </div>
      )}

      {buying && buying.price !== null && (
        <PurchaseFlow
          target={{
            productId: buying.item.id,
            name: buying.name,
            price: buying.price,
            verb: 'buy',
            picture: <PixelPicture picture={buying.item.preview()} className="item-preview" />,
            notes: buying.item.notes,
          }}
          deps={purchaseDeps}
          newKey={newKey}
          onDone={() => {
            const entry = buying;
            setBuying(null);
            wear(entry);
          }}
          onClose={() => setBuying(null)}
          onBusyChange={onBuyingBusy}
        />
      )}
    </main>
  );
}
