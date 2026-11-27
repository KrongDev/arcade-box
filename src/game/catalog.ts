import { breakout } from '../games/breakout/module.ts';
import { BREAKOUT_ITEMS } from '../games/breakout/items.ts';
import type { GameModule, PixelPicture } from '../games/contract.ts';
import { minesweeper } from '../games/minesweeper/module.ts';
import { MINESWEEPER_ITEMS } from '../games/minesweeper/items.ts';
import { pinball } from '../games/pinball/module.ts';
import { PINBALL_ITEMS } from '../games/pinball/items.ts';
import type { GameId } from './registry.ts';

/**
 * 옛 상점 목록 — 게임 모듈(games/<id>/)의 아이템 정의에 아래 가격 표를 붙여 예전과 같은 목록(같은 ID·순서·가격)을 내놓는다.
 * Task 12에서 가격과 판매 여부는 서버 목록(catalog/)이 맡고 이 파일은 없어진다.
 *
 * 등급: 무료는 기본, 코인 아이템은 값에 따라 고급·희귀, 유료는 전설.
 * 아이템의 모양·능력·설명·미리보기는 그 게임 폴더의 items.ts에 있다.
 */

export type Price = { type: 'free' } | { type: 'coin'; amount: number } | { type: 'paid'; krw: number };

/** 아이템 능력 (게임 폴더의 items.ts에서 가져와 붙여 둔다 — 앱과 서버의 코인 상한을 견주는 테스트가 본다) */
export interface Ability {
  coinSpawn?: number;
  coinValue?: number;
  shield?: number;
  extraCoins?: [number, number, number];
}

/** 상점이 보는 아이템 하나 — 게임 모듈의 아이템 정의(ItemDef)에 게임·가격·능력을 붙인 것 */
export interface ShopItem {
  id: string;
  game: GameId;
  slot: string;
  name: string;
  price: Price;
  ability?: Ability;
  /** 능력 설명 한 줄씩 */
  notes: string[];
  /** 이펙트 한 줄 (있으면) */
  effect?: string;
  preview: () => PixelPicture;
}

const FREE: Price = { type: 'free' };
const coin = (amount: number): Price => ({ type: 'coin', amount });
/** krw는 사용자가 내는 판매가(부가세 포함)다. 유료 아이템은 아직 팔지 않는다 (결제는 3번 작업) */
const paid = (krw: number): Price => ({ type: 'paid', krw });

/** 가격 (Task 12에서 서버 목록으로 바뀐다) */
const PRICES: Record<string, Price> = {
  'pinball.table.classic': FREE,
  'pinball.table.sunset': coin(1000),
  'pinball.table.forest': coin(1500),
  'pinball.table.candy': coin(3000),
  'pinball.table.neon': paid(3300),
  'pinball.table.galaxy': paid(5500),
  'pinball.ball.silver': FREE,
  'pinball.ball.gold': coin(1000),
  'pinball.ball.emerald': coin(2500),
  'pinball.ball.ruby': paid(1100),
  'pinball.ball.fire': paid(2200),
  'pinball.ball.thunder': paid(4400),
  'minesweeper.tile.basic': FREE,
  'minesweeper.tile.mint': coin(1000),
  'minesweeper.tile.peach': coin(1500),
  'minesweeper.tile.check': coin(3000),
  'minesweeper.tile.night': paid(3300),
  'minesweeper.tile.gold': paid(5500),
  'minesweeper.map.basic': FREE,
  'minesweeper.map.forest': coin(2000),
  'minesweeper.map.island': coin(4000),
  'minesweeper.map.temple': paid(4400),
  'breakout.paddle.basic': FREE,
  'breakout.paddle.mint': coin(1000),
  'breakout.paddle.flame': coin(2500),
  'breakout.bricks.basic': FREE,
  'breakout.bricks.pastel': coin(1500),
  'breakout.bricks.gem': coin(3000),
};

function fromModule(game: GameId, module: GameModule, abilities: { id: string; ability?: Ability }[]): ShopItem[] {
  return module.items.map((item) => {
    const price = PRICES[item.id];
    if (!price) throw new Error(`no price for ${item.id}`);
    return { ...item, game, price, ability: abilities.find((a) => a.id === item.id)?.ability };
  });
}

/** 예전과 같은 순서(핀볼, 지뢰찾기, 벽돌깨기)의 아이템 목록 */
export const CATALOG: ShopItem[] = [
  ...fromModule('pinball', pinball, PINBALL_ITEMS),
  ...fromModule('minesweeper', minesweeper, MINESWEEPER_ITEMS),
  ...fromModule('breakout', breakout, BREAKOUT_ITEMS),
];

const MODULES: Record<GameId, GameModule> = { pinball, minesweeper, breakout };

export function getItem(id: string): ShopItem | undefined {
  return CATALOG.find((i) => i.id === id);
}

export function slotKey(game: GameId, slot: string): string {
  return `${game}.${slot}`;
}

/** 그 자리의 기본 아이템 (무료 아이템 중 첫 번째) */
export function defaultItem(game: GameId, slot: string): ShopItem {
  const item = CATALOG.find((i) => i.game === game && i.slot === slot && i.price.type === 'free');
  if (!item) throw new Error(`no default item for ${game}.${slot}`);
  return item;
}

/** 그 게임의 꾸미기 자리 (상점의 칸 순서) */
export function slotsOf(game: GameId): { id: string; name: string }[] {
  return MODULES[game].slots;
}

export type Tier = 'basic' | 'rare' | 'epic' | 'legend';

export const TIER_NAMES: Record<Tier, string> = { basic: '기본', rare: '고급', epic: '희귀', legend: '전설' };

/** 등급: 무료 기본, 코인 2,000 미만 고급, 그 이상 희귀, 유료 전설 */
export function tierOf(item: { price: Price }): Tier {
  if (item.price.type === 'free') return 'basic';
  if (item.price.type === 'paid') return 'legend';
  return item.price.amount < 2000 ? 'rare' : 'epic';
}
