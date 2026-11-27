import { breakout } from '../games/breakout/module.ts';
import { BREAKOUT_ITEMS } from '../games/breakout/items.ts';
import { pinball } from '../games/pinball/module.ts';
import { PINBALL_ITEMS } from '../games/pinball/items.ts';
import type { GameModule, PixelPicture } from '../games/contract.ts';
import { legacyPreview } from '../components/itemPreview.ts';
import type { GameId } from './registry.ts';

/**
 * 아이템 카탈로그 — 모든 아이템은 고유 ID를 가진다. 옮긴 게임(games/<id>/)의 아이템은 그 모듈의 정의에
 * 아래 가격 표를 붙이고, 아직 옮기지 않은 게임의 아이템은 이 파일에 모양까지 그대로 둔다.
 * Task 12에서 가격과 판매 여부는 서버 목록(catalog/)이 맡고 이 파일은 없어진다.
 *
 * 등급: 무료는 기본, 코인 아이템은 값에 따라 고급·희귀, 유료는 전설.
 * 능력은 코인 얻는 양에만 영향을 준다(점수·순위에는 영향 없음). 지뢰 보호는 판을 이어 가게 해 주지만
 * 그 판 점수가 깎인다(서버 server/src/domain.ts MS_SCORE.shieldPercent와 같다).
 * 능력 수치를 바꾸면 서버의 코인 상한(MAX_COIN_BONUS·MAP_EXTRA_COINS_MAX)도 같이 본다.
 */

/** 지뢰찾기 발판 문양 — 칸 색과 닫힌 칸 무늬 */
export interface TileLook {
  closed: string;
  closedEdge: string;
  open: string;
  openEdge: string;
  pattern: 'none' | 'dots' | 'check' | 'stars' | 'diamond' | 'leaf';
}

/** 지뢰찾기 맵 — 판 바탕과 그 위 글자색, 구석 장식 */
export interface MapLook {
  bg: string;
  ink: string;
  inkSub: string;
  /** 판 바탕 구석에 흐리게 놓는 이모지 */
  /** 판 구석에 크게 깔리는 그림(ArcadeIcon 이름) */
  motif: 'pine' | 'palm' | 'temple' | null;
}

/** 아이템 능력. 옮긴 게임의 능력은 그 게임 폴더의 items.ts에 있고, 여기서는 상점 목록에 붙여 둔다 */
export interface Ability {
  /** 판 위 동전·동전 벽돌이 더 자주 나오는 비율 */
  coinSpawn?: number;
  /** 동전 하나에서 받는 코인 +비율 */
  coinValue?: number;
  /** 지뢰찾기 발판: 지뢰를 밟아도 한 번 막아 준다 */
  shield?: number;
  /** 지뢰찾기 맵: 숨은 동전 수 +개 (초급·중급·고급) */
  extraCoins?: [number, number, number];
}

export interface Effect {
  /** 지뢰찾기 칸이 열릴 때 */
  open?: 'sparkle' | 'gold';
  /** 지뢰찾기 동전이 빛남 */
  coinGlow?: boolean;
}

export type Price = { type: 'free' } | { type: 'coin'; amount: number } | { type: 'paid'; krw: number };

interface ItemBase {
  id: string;
  game: GameId;
  name: string;
  price: Price;
  ability?: Ability;
  effect?: Effect;
}

/** 아직 옮기지 않은 게임(지뢰찾기)의 아이템 — 모양까지 여기 있다 */
export type LegacyItem =
  | (ItemBase & { slot: 'tile'; look: TileLook })
  | (ItemBase & { slot: 'map'; look: MapLook });

/** 상점이 보는 아이템 하나 — 게임 모듈의 아이템 정의(ItemDef)에 게임·가격·능력을 붙인 것 */
export interface ShopItem {
  id: string;
  game: GameId;
  slot: string;
  name: string;
  price: Price;
  ability?: Ability;
  /** 능력·이펙트 설명 한 줄씩 */
  notes: string[];
  preview: () => PixelPicture;
}

export const SLOT_NAMES: Record<LegacyItem['slot'], string> = { tile: '발판', map: '맵' };

const FREE: Price = { type: 'free' };
const coin = (amount: number): Price => ({ type: 'coin', amount });
/** krw는 사용자가 내는 판매가(부가세 포함)다. 유료 아이템은 아직 팔지 않는다 (결제는 3번 작업) */
const paid = (krw: number): Price => ({ type: 'paid', krw });

const LEGACY_ITEMS: LegacyItem[] = [
  // ── 지뢰찾기 — 발판 문양: 코인 더 받기·지뢰 보호 ──
  {
    id: 'minesweeper.tile.basic',
    game: 'minesweeper',
    slot: 'tile',
    name: '기본 발판',
    price: FREE,
    look: { closed: '#c7d1e2', closedEdge: '#b4bfd3', open: '#ffffff', openEdge: '#e3e8f0', pattern: 'none' },
  },
  {
    id: 'minesweeper.tile.mint',
    game: 'minesweeper',
    slot: 'tile',
    name: '민트 발판',
    price: coin(1000),
    ability: { coinValue: 0.1 },
    look: { closed: '#a8dcc6', closedEdge: '#86c7ab', open: '#ffffff', openEdge: '#d6ece2', pattern: 'dots' },
  },
  {
    id: 'minesweeper.tile.peach',
    game: 'minesweeper',
    slot: 'tile',
    name: '복숭아 발판',
    price: coin(1500),
    ability: { coinValue: 0.2 },
    look: { closed: '#f5c2a8', closedEdge: '#e5a487', open: '#fffaf6', openEdge: '#f3e0d6', pattern: 'leaf' },
  },
  {
    id: 'minesweeper.tile.check',
    game: 'minesweeper',
    slot: 'tile',
    name: '체크무늬 발판',
    price: coin(3000),
    ability: { shield: 1 },
    look: { closed: '#b9b4f5', closedEdge: '#9a93e6', open: '#ffffff', openEdge: '#e4e1fb', pattern: 'check' },
  },
  {
    id: 'minesweeper.tile.night',
    game: 'minesweeper',
    slot: 'tile',
    name: '한밤 발판',
    price: paid(3300),
    ability: { coinValue: 0.2, shield: 1 },
    effect: { open: 'sparkle' },
    look: { closed: '#3a4157', closedEdge: '#262c3d', open: '#f6f7fb', openEdge: '#dfe3ec', pattern: 'stars' },
  },
  {
    id: 'minesweeper.tile.gold',
    game: 'minesweeper',
    slot: 'tile',
    name: '황금 발판',
    price: paid(5500),
    ability: { coinValue: 0.4, shield: 1 },
    effect: { open: 'gold' },
    look: { closed: '#f2c94c', closedEdge: '#d4a017', open: '#fffbea', openEdge: '#f5e6b3', pattern: 'diamond' },
  },

  // ── 지뢰찾기 — 맵: 숨은 동전 수가 달라요 ──
  {
    id: 'minesweeper.map.basic',
    game: 'minesweeper',
    slot: 'map',
    name: '기본 맵',
    price: FREE,
    look: { bg: '#eef1f6', ink: '#1f1a3d', inkSub: '#5d5878', motif: null },
  },
  {
    id: 'minesweeper.map.forest',
    game: 'minesweeper',
    slot: 'map',
    name: '숲속 맵',
    price: coin(2000),
    ability: { extraCoins: [1, 2, 3] },
    look: { bg: 'linear-gradient(180deg, #e6f6ea 0%, #d3eedc 100%)', ink: '#163024', inkSub: '#3d6650', motif: 'pine' },
  },
  {
    id: 'minesweeper.map.island',
    game: 'minesweeper',
    slot: 'map',
    name: '보물섬 맵',
    price: coin(4000),
    ability: { extraCoins: [2, 4, 6] },
    look: { bg: 'linear-gradient(180deg, #e3f6ff 0%, #fff3d6 100%)', ink: '#14304a', inkSub: '#4a6a85', motif: 'palm' },
  },
  {
    id: 'minesweeper.map.temple',
    game: 'minesweeper',
    slot: 'map',
    name: '황금 사원 맵',
    price: paid(4400),
    ability: { extraCoins: [4, 7, 10] },
    effect: { coinGlow: true },
    look: { bg: 'linear-gradient(180deg, #fff4d1 0%, #ffe08a 100%)', ink: '#3d2a00', inkSub: '#7a5a14', motif: 'temple' },
  },
];

/** 옮긴 게임의 가격 (Task 12에서 서버 목록으로 바뀐다) */
const MODULE_PRICES: Record<string, Price> = {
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
  'breakout.paddle.basic': FREE,
  'breakout.paddle.mint': coin(1000),
  'breakout.paddle.flame': coin(2500),
  'breakout.bricks.basic': FREE,
  'breakout.bricks.pastel': coin(1500),
  'breakout.bricks.gem': coin(3000),
};

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** 능력 설명 한 줄씩 — 상점 카드와 장착 안내에 쓴다 */
export function abilityLines(item: LegacyItem): string[] {
  const a = item.ability;
  if (!a) return [];
  const out: string[] = [];
  if (a.coinValue) out.push(`동전 코인 +${pct(a.coinValue)}`);
  if (a.shield) out.push(`지뢰 보호 ${a.shield}번`);
  if (a.extraCoins) out.push(`숨은 동전 +${a.extraCoins.join('·')}개`);
  return out;
}

/** 이펙트 설명 — 유료 아이템 카드에 쓴다 (notes의 마지막 줄) */
function effectLine(item: LegacyItem): string | null {
  const e = item.effect;
  if (!e) return null;
  if (e.open === 'sparkle') return '열 때 반짝임';
  if (e.open === 'gold') return '열 때 금가루';
  if (e.coinGlow) return '동전이 금빛으로 빛나요';
  return null;
}

function fromLegacy(item: LegacyItem): ShopItem {
  const effect = effectLine(item);
  return {
    id: item.id,
    game: item.game,
    slot: item.slot,
    name: item.name,
    price: item.price,
    ability: item.ability,
    notes: effect ? [...abilityLines(item), effect] : abilityLines(item),
    preview: () => legacyPreview(item),
  };
}

function fromModule(game: GameId, module: GameModule, abilities: { id: string; ability?: Ability }[]): ShopItem[] {
  return module.items.map((item) => {
    const price = MODULE_PRICES[item.id];
    if (!price) throw new Error(`no price for ${item.id}`);
    return { ...item, game, price, ability: abilities.find((a) => a.id === item.id)?.ability };
  });
}

/** 지금과 같은 순서(핀볼, 지뢰찾기, 벽돌깨기)의 아이템 목록 */
export const CATALOG: ShopItem[] = [
  ...fromModule('pinball', pinball, PINBALL_ITEMS),
  ...LEGACY_ITEMS.map(fromLegacy),
  ...fromModule('breakout', breakout, BREAKOUT_ITEMS),
];

export function getItem(id: string): ShopItem | undefined {
  return CATALOG.find((i) => i.id === id);
}

/** 아직 옮기지 않은 게임의 아이템 (모양 포함) */
export function getLegacyItem(id: string): LegacyItem | undefined {
  return LEGACY_ITEMS.find((i) => i.id === id);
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
  if (game === 'pinball') return pinball.slots;
  if (game === 'breakout') return breakout.slots;
  const ids = Array.from(new Set(LEGACY_ITEMS.filter((i) => i.game === game).map((i) => i.slot)));
  return ids.map((id) => ({ id, name: SLOT_NAMES[id] }));
}

export type Tier = 'basic' | 'rare' | 'epic' | 'legend';

export const TIER_NAMES: Record<Tier, string> = { basic: '기본', rare: '고급', epic: '희귀', legend: '전설' };

/** 등급: 무료 기본, 코인 2,000 미만 고급, 그 이상 희귀, 유료 전설 */
export function tierOf(item: { price: Price }): Tier {
  if (item.price.type === 'free') return 'basic';
  if (item.price.type === 'paid') return 'legend';
  return item.price.amount < 2000 ? 'rare' : 'epic';
}
