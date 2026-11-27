import type { ShopEntry } from '../catalog/index.ts';
import { Coin } from '../ui/icons/gameIcons';
import { ArcadeIcon } from '../ui/pixel/ArcadeIcon';
import { PixelPicture } from '../ui/pixel/PixelPicture';
import { TIER_NAMES, tierOf } from './rules.ts';

/**
 * 상점 아이템 카드 (표 K9): 등급, 미리보기, 이름, 능력, 그리고 장착 중·장착하기·가격 버튼.
 * 가격은 서버 목록의 값이다. 코인이 모자라면 버튼을 막고 얼마가 더 필요한지 보여 준다.
 */
export function ShopItemCard({
  entry,
  equipped,
  balance,
  onBuy,
  onEquip,
}: {
  entry: ShopEntry;
  equipped: boolean;
  balance: number;
  onBuy: (entry: ShopEntry) => void;
  onEquip: (entry: ShopEntry) => void;
}) {
  const tier = tierOf(entry);
  return (
    <li className={`shop-item is-${tier}`}>
      <span className={`shop-item-tier tier-${tier}`}>{TIER_NAMES[tier]}</span>
      <span className="shop-item-frame">
        <PixelPicture picture={entry.item.preview()} className="item-preview" />
      </span>
      <p className="shop-item-name">{entry.name}</p>
      <ItemPerks notes={entry.item.notes} effect={entry.item.effect} />
      <ItemAction entry={entry} equipped={equipped} balance={balance} onBuy={onBuy} onEquip={onEquip} />
    </li>
  );
}

/** 아이템 능력·이펙트 한 줄씩 */
export function ItemPerks({ notes, effect }: { notes: string[]; effect?: string }) {
  if (notes.length === 0 && !effect) return <p className="shop-item-perk is-none">꾸미기만 해요</p>;
  return (
    <>
      {notes.map((line) => (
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

function ItemAction({ entry, equipped, balance, onBuy, onEquip }: { entry: ShopEntry; equipped: boolean; balance: number; onBuy: (entry: ShopEntry) => void; onEquip: (entry: ShopEntry) => void }) {
  if (equipped) return <p className="shop-item-state">장착 중</p>;
  if (entry.owned || entry.everyone) {
    return (
      <button type="button" className="shop-item-button is-secondary" onClick={() => onEquip(entry)}>
        장착하기
      </button>
    );
  }
  if (!entry.forSale || entry.price === null) return null;
  const lack = entry.price - balance;
  return (
    <>
      <button type="button" className="shop-item-button" disabled={lack > 0} onClick={() => onBuy(entry)}>
        <Coin /> {entry.price.toLocaleString('ko-KR')}
      </button>
      {lack > 0 && <p className="shop-item-lack">{lack.toLocaleString('ko-KR')}코인 더 모아야 해요</p>}
    </>
  );
}
