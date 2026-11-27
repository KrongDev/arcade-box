import { useEffect, useRef, useState } from 'react';
import { ArcadeIcon, GameIcon } from '../ui/pixel/ArcadeIcon';
import { PixelPicture } from '../ui/pixel/PixelPicture';
import { ChevronLeft } from '../ui/icons/icons';
import { CATALOG, TIER_NAMES, slotsOf, tierOf, type ShopItem } from '../game/catalog';
import { isEquipped, isOwned } from '../game/equipped';
import { haptic } from '../ui/haptic';
import { playSfx } from '../ui/sound/engine';
import { GAMES, getGame, type GameId } from '../game/registry';
import { Coin, Lock } from '../ui/icons/gameIcons';
import { currencyVars } from '../game/currency';
import { useSave } from '../game/save-context';
import { platform } from '../platform';
import { NAV_BAR_OFFSET, useSafeArea } from '../ui/useSafeArea';
import '../ui/styles/arcade.css';
import '../ui/styles/game-dialog.css';
import './Shop.css';

export default function Shop({
  game: selectedGame,
  onGameChange,
  onExit,
}: {
  /** 홈에서 고른 게임 — 상점은 이 게임 아이템으로 열리고, 안에서 바꾸면 앱 전체의 지금 게임도 바뀐다 */
  game: GameId;
  onGameChange: (id: GameId) => void;
  onExit: () => void;
}) {
  const { save, buyItem, equipItem, serverStatus } = useSave();
  const insets = useSafeArea();

  // 위쪽 게임 버튼은 잠긴 게임도 자물쇠와 함께 보여 준다 (누를 수는 없다)
  const tabGames = GAMES.filter((g) => g.playable);
  const games = tabGames.filter((g) => save.unlocked.includes(g.id));
  // 고른 게임이 아직 잠겼거나 준비 중이면 열린 첫 게임 상점을 보여 준다
  const game: GameId = games.some((g) => g.id === selectedGame) ? selectedGame : (games[0]?.id ?? 'pinball');
  const setGame = onGameChange;
  const [confirming, setConfirming] = useState<ShopItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const balance = save.coins[game] ?? 0;
  const gameName = getGame(game).name;

  useEffect(() => {
    return platform.onBack(() => {
      if (confirming) setConfirming(null);
      else onExit();
    });
  }, [confirming, onExit]);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const showToast = (message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), message.length > 24 ? 3200 : 1800);
  };

  const confirmBuy = () => {
    if (!confirming) return;
    const item = confirming;
    setConfirming(null);
    const result = buyItem(item.id);
    if (result === 'ok') {
      haptic('success', 0);
      playSfx('buy');
      showToast(`${item.name}을 장착했어요`);
    } else if (result === 'insufficient') {
      showToast('코인이 부족해요');
    }
  };

  const equip = (item: ShopItem) => {
    equipItem(item.id);
    haptic('tap', 0);
    showToast(`${item.name}을 장착했어요`);
  };

  // 유료 아이템은 팔지 않는다 (결제는 3번 작업). 코인 아이템만 보여 준다
  const forSale = (item: ShopItem) => item.price.type !== 'paid';

  return (
    <main className="shop ab-page" style={{ paddingTop: insets.top + NAV_BAR_OFFSET, paddingBottom: insets.bottom + 24, ...currencyVars(game) }}>
      <header className="shop-header">
        <div className="ab-head">
          <button type="button" className="ab-icon-btn" aria-label="홈으로" onClick={onExit}>
            <ChevronLeft size={22} />
          </button>
          <h1 className="ab-plate">
            <span className="ab-stripe">상점</span>
          </h1>
        </div>
        <p className="shop-subtitle">게임을 고르면 그 게임 코인과 아이템이 보여요</p>
      </header>

      {tabGames.length > 1 && (
        <div className="ab-tabs shop-games" role="tablist" aria-label="게임 선택">
          {tabGames.map((g) => {
            const locked = !save.unlocked.includes(g.id);
            return (
              <button
                key={g.id}
                type="button"
                role="tab"
                aria-selected={g.id === game}
                aria-label={locked ? `${g.name}, 아직 잠겨 있어요` : undefined}
                disabled={locked}
                className={locked ? 'ab-tab is-locked' : g.id === game ? 'ab-tab is-active' : 'ab-tab'}
                onClick={() => setGame(g.id)}
              >
                {locked ? <Lock size={16} /> : <GameIcon icon={g.icon} size={16} />} {g.name}
              </button>
            );
          })}
        </div>
      )}

      <section className="shop-balance ab-card" aria-label={`${gameName} 코인`}>
        <p className="shop-balance-label">
          <GameIcon icon={getGame(game).icon} size={16} /> {gameName} 코인
        </p>
        <p className="shop-balance-amount ab-lcd">
          <Coin game={game} size={32} /> {balance.toLocaleString()}
        </p>
        <p className="shop-balance-desc">{gameName} 코인은 {gameName} 아이템에만 쓸 수 있어요</p>
      </section>

      {slotsOf(game).map((slot) => {
        const items = CATALOG.filter((i) => i.game === game && i.slot === slot.id && forSale(i));
        if (items.length === 0) return null;
        return (
          <section key={slot.id} className="shop-section" aria-label={slot.name}>
            <h2 className="shop-section-title">{slot.name}</h2>
            <ul className="shop-grid">
              {items.map((item) => (
                <li key={item.id} className={`shop-item is-${item.price.type}`}>
                  <span className={`shop-item-tier tier-${tierOf(item)}`}>{TIER_NAMES[tierOf(item)]}</span>
                  <span className="shop-item-frame">
                    <PixelPicture picture={item.preview()} className="item-preview" />
                  </span>
                  <p className="shop-item-name">{item.name}</p>
                  <ItemPerks item={item} />
                  <ItemAction
                    item={item}
                    balance={balance}
                    onBuy={setConfirming}
                    onEquip={equip}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <p className="shop-footnote">
        {serverStatus === 'off'
          ? '코인과 코인 아이템은 이 기기에만 저장돼요.'
          : '코인과 코인 아이템은 서버에 저장돼서 기기를 바꿔도 이어져요.'}
      </p>

      <button type="button" className="ab-btn ab-btn--ghost ab-btn--block shop-home-button" onClick={onExit}>
        홈으로
      </button>

      {toast && (
        <div className="shop-toast" role="status" style={{ bottom: insets.bottom + 34 }}>
          {toast}
        </div>
      )}

      {confirming && confirming.price.type === 'coin' && (
        <div className="game-overlay shop-overlay" onClick={() => setConfirming(null)}>
          <section
            className="game-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="shop-confirm-title"
            onClick={(ev) => ev.stopPropagation()}
          >
            <div className="shop-confirm-preview">
              <PixelPicture picture={confirming.preview()} className="item-preview" />
            </div>
            <h2 id="shop-confirm-title" className="dialog-title">
              {confirming.name}을 살까요?
            </h2>
            <p className="dialog-body">
              {gameName} 코인 {confirming.price.amount.toLocaleString()}개를 써요. 사면 바로 장착돼요.
            </p>
            {confirming.notes.length > 0 && <p className="shop-confirm-perks">{confirming.notes.join(' · ')}</p>}
            <div className="dialog-actions">
              <button type="button" className="btn btn-primary" onClick={confirmBuy}>
                사기
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setConfirming(null)}>
                취소
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

/** 아이템 능력·이펙트 한 줄씩 */
function ItemPerks({ item }: { item: ShopItem }) {
  const lines = item.notes;
  const effect = item.effect;
  if (lines.length === 0 && !effect) return <p className="shop-item-perk is-none">꾸미기만 해요</p>;
  return (
    <>
      {lines.map((line) => (
        <p key={line} className="shop-item-perk">
          {line}
        </p>
      ))}
      {effect && (
        <p className="shop-item-perk is-effect">
          <ArcadeIcon name="sparkle" size={16} /> {effect}
        </p>
      )}
    </>
  );
}

function ItemAction({
  item,
  balance,
  onBuy,
  onEquip,
}: {
  item: ShopItem;
  balance: number;
  onBuy: (item: ShopItem) => void;
  onEquip: (item: ShopItem) => void;
}) {
  const { save } = useSave();

  if (isEquipped(save, item)) {
    return <p className="shop-item-state">장착 중</p>;
  }
  if (isOwned(save, item)) {
    return (
      <button type="button" className="shop-item-button is-secondary" onClick={() => onEquip(item)}>
        장착하기
      </button>
    );
  }
  if (item.price.type === 'coin') {
    const lack = item.price.amount - balance;
    return (
      <>
        <button type="button" className="shop-item-button" disabled={lack > 0} onClick={() => onBuy(item)}>
          <Coin game={item.game} /> {item.price.amount.toLocaleString()}
        </button>
        {lack > 0 && <p className="shop-item-lack">{lack.toLocaleString()}코인 더 모아야 해요</p>}
      </>
    );
  }
  return null;
}
