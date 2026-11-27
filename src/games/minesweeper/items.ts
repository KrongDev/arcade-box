import type { SlotDef } from '../contract.ts';

/**
 * 지뢰찾기 아이템 — 발판과 맵. 능력은 코인 얻는 양에만 영향을 준다 (점수·순위에는 영향 없음).
 * 지뢰 보호는 판을 이어 가게 해 주지만 그 판 점수가 깎인다 (board.ts SHIELD_SCORE_PERCENT).
 * 능력 수치를 바꾸면 서버의 코인 상한도 같이 본다. 가격과 판매 여부는 서버 목록이 정한다.
 */

/** 발판 문양 — 칸 색과 닫힌 칸 무늬 */
export interface TileLook {
  closed: string;
  closedEdge: string;
  open: string;
  openEdge: string;
  pattern: 'none' | 'dots' | 'check' | 'stars' | 'diamond' | 'leaf';
}

/** 맵 — 판 바탕과 그 위 글자색, 구석 장식 */
export interface MapLook {
  bg: string;
  ink: string;
  inkSub: string;
  /** 판 구석에 크게 깔리는 그림 (icon.ts의 MINESWEEPER_ICONS 이름) */
  motif: 'pine' | 'palm' | 'temple' | null;
}

export interface MinesweeperAbility {
  /** 발판: 동전 하나에서 받는 코인 +비율 */
  coinValue?: number;
  /** 발판: 지뢰를 밟아도 한 번 막아 준다 */
  shield?: number;
  /** 맵: 숨은 동전 수 +개 (초급·중급·고급) */
  extraCoins?: [number, number, number];
}

/** 이펙트 — 그림만 바뀐다 */
export interface Effect {
  /** 칸이 열릴 때 */
  open?: 'sparkle' | 'gold';
  /** 동전이 빛남 */
  coinGlow?: boolean;
}

interface ItemBase {
  id: string;
  name: string;
  ability?: MinesweeperAbility;
  effect?: Effect;
}

export type MinesweeperItem = (ItemBase & { slot: 'tile'; look: TileLook }) | (ItemBase & { slot: 'map'; look: MapLook });

export const MINESWEEPER_SLOTS: SlotDef[] = [
  { id: 'tile', name: '발판', defaultItemId: 'minesweeper.tile.basic' },
  { id: 'map', name: '맵', defaultItemId: 'minesweeper.map.basic' },
];

export const MINESWEEPER_ITEMS: MinesweeperItem[] = [
  // ── 발판 문양: 코인 더 받기·지뢰 보호 ──
  {
    id: 'minesweeper.tile.basic',
    slot: 'tile',
    name: '기본 발판',
    look: { closed: '#c7d1e2', closedEdge: '#b4bfd3', open: '#ffffff', openEdge: '#e3e8f0', pattern: 'none' },
  },
  {
    id: 'minesweeper.tile.mint',
    slot: 'tile',
    name: '민트 발판',
    ability: { coinValue: 0.1 },
    look: { closed: '#a8dcc6', closedEdge: '#86c7ab', open: '#ffffff', openEdge: '#d6ece2', pattern: 'dots' },
  },
  {
    id: 'minesweeper.tile.peach',
    slot: 'tile',
    name: '복숭아 발판',
    ability: { coinValue: 0.2 },
    look: { closed: '#f5c2a8', closedEdge: '#e5a487', open: '#fffaf6', openEdge: '#f3e0d6', pattern: 'leaf' },
  },
  {
    id: 'minesweeper.tile.check',
    slot: 'tile',
    name: '체크무늬 발판',
    ability: { shield: 1 },
    look: { closed: '#b9b4f5', closedEdge: '#9a93e6', open: '#ffffff', openEdge: '#e4e1fb', pattern: 'check' },
  },
  {
    id: 'minesweeper.tile.night',
    slot: 'tile',
    name: '한밤 발판',
    ability: { coinValue: 0.2, shield: 1 },
    effect: { open: 'sparkle' },
    look: { closed: '#3a4157', closedEdge: '#262c3d', open: '#f6f7fb', openEdge: '#dfe3ec', pattern: 'stars' },
  },
  {
    id: 'minesweeper.tile.gold',
    slot: 'tile',
    name: '황금 발판',
    ability: { coinValue: 0.4, shield: 1 },
    effect: { open: 'gold' },
    look: { closed: '#f2c94c', closedEdge: '#d4a017', open: '#fffbea', openEdge: '#f5e6b3', pattern: 'diamond' },
  },

  // ── 맵: 숨은 동전 수가 달라요 ──
  {
    id: 'minesweeper.map.basic',
    slot: 'map',
    name: '기본 맵',
    look: { bg: '#eef1f6', ink: '#1f1a3d', inkSub: '#5d5878', motif: null },
  },
  {
    id: 'minesweeper.map.forest',
    slot: 'map',
    name: '숲속 맵',
    ability: { extraCoins: [1, 2, 3] },
    look: { bg: 'linear-gradient(180deg, #e6f6ea 0%, #d3eedc 100%)', ink: '#163024', inkSub: '#3d6650', motif: 'pine' },
  },
  {
    id: 'minesweeper.map.island',
    slot: 'map',
    name: '보물섬 맵',
    ability: { extraCoins: [2, 4, 6] },
    look: { bg: 'linear-gradient(180deg, #e3f6ff 0%, #fff3d6 100%)', ink: '#14304a', inkSub: '#4a6a85', motif: 'palm' },
  },
  {
    id: 'minesweeper.map.temple',
    slot: 'map',
    name: '황금 사원 맵',
    ability: { extraCoins: [4, 7, 10] },
    effect: { coinGlow: true },
    look: { bg: 'linear-gradient(180deg, #fff4d1 0%, #ffe08a 100%)', ink: '#3d2a00', inkSub: '#7a5a14', motif: 'temple' },
  },
];

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** 능력 설명 한 줄씩 — 상점 카드와 장착 안내에 쓴다 */
export function abilityNotes(item: MinesweeperItem): string[] {
  const a = item.ability;
  if (!a) return [];
  const out: string[] = [];
  if (a.coinValue) out.push(`동전 코인 +${pct(a.coinValue)}`);
  if (a.shield) out.push(`지뢰 보호 ${a.shield}번`);
  if (a.extraCoins) out.push(`숨은 동전 +${a.extraCoins.join('·')}개`);
  return out;
}

/** 이펙트 설명 — 유료 아이템 카드에 쓴다 */
function effectNote(item: MinesweeperItem): string | null {
  const e = item.effect;
  if (!e) return null;
  if (e.open === 'sparkle') return '열 때 반짝임';
  if (e.open === 'gold') return '열 때 금가루';
  if (e.coinGlow) return '동전이 금빛으로 빛나요';
  return null;
}

/** 상점 카드의 설명: 능력 줄 다음에 이펙트 줄 */
export function itemNotes(item: MinesweeperItem): string[] {
  const effect = effectNote(item);
  return effect ? [...abilityNotes(item), effect] : abilityNotes(item);
}
