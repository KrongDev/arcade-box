import type { ShopEntry } from '../catalog/index.ts';
import { Coin } from '../ui/icons/gameIcons';
import { ArcadeIcon } from '../ui/pixel/ArcadeIcon';
import { PixelPicture } from '../ui/pixel/PixelPicture';
import { TIER_NAMES, tierOf } from './rules.ts';

/**
 * 상점 아이템 카드 (표 K9): 등급, 미리보기, 이름, 능력, 그리고 장착 중·장착하기·가격 버튼.
 * 가격은 서버 목록의 값이다. 가격 버튼은 늘 누를 수 있고, 모자라면 살지 묻는 창이 얼마가 더 필요한지 알린다
 * (게임 사기와 같다: 아직 못 보낸 코인이 있으면 먼저 보내고 다시 셈한다). 못 보낸 코인이 없을 때만 카드에 모자란 만큼을 적는다.
 */
export function ShopItemCard({
  entry,
  equipped,
  balance,
  pending,
  onBuy,
  onEquip,
}: {
  entry: ShopEntry;
  equipped: boolean;
  balance: number;
  /** 아직 서버에 보내지 못한 코인 (보내지면 넉넉해질 수 있다) */
  pending: number;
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
      <ItemAction entry={entry} equipped={equipped} balance={balance} pending={pending} onBuy={onBuy} onEquip={onEquip} />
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

function ItemAction({
  entry,
  equipped,
  balance,
  pending,
  onBuy,
  onEquip,
}: {
  entry: ShopEntry;
  equipped: boolean;
  balance: number;
  pending: number;
  onBuy: (entry: ShopEntry) => void;
  onEquip: (entry: ShopEntry) => void;
}) {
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
      <button type="button" className="shop-item-button" onClick={() => onBuy(entry)}>
        <Coin /> {entry.price.toLocaleString('ko-KR')}
      </button>
      {lack > 0 && pending <= 0 && <p className="shop-item-lack">{lack.toLocaleString('ko-KR')}코인 더 모아야 해요</p>}
    </>
  );
}
