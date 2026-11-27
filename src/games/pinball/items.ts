import type { SlotDef } from '../contract.ts';

/**
 * 핀볼 아이템 — 판과 공. 능력은 코인 얻는 양에만 영향을 준다 (점수·순위에는 영향 없음).
 * 능력 수치를 바꾸면 서버의 코인 상한도 같이 본다. 가격과 판매 여부는 서버 목록이 정한다.
 */

export interface PinballTableLook {
  page: string;
  table: string;
  tableGlow: string;
  wall: string;
  bumper: string;
  bumperRing: string;
  bumperFlash: string;
  coin: string;
  coinRing: string;
  flipper: string;
  plunger: string;
}

export interface BallLook {
  ballLight: string;
  ballDark: string;
}

export interface PinballAbility {
  /** 판: 판 위에 동전이 나오는 빈도 +비율 */
  coinSpawn?: number;
  /** 공: 동전 하나에서 받는 코인 +비율 */
  coinValue?: number;
}

/** 이펙트 — 그림만 바뀐다 */
export interface Effect {
  /** 공 꼬리 */
  trail?: 'sparkle' | 'fire' | 'lightning';
  /** 공이 부딪힐 때 */
  hit?: 'fire' | 'boom';
  /** 판 배경 */
  table?: 'neon' | 'stars';
}

interface ItemBase {
  id: string;
  name: string;
  ability?: PinballAbility;
  effect?: Effect;
}

export type PinballItem = (ItemBase & { slot: 'table'; look: PinballTableLook }) | (ItemBase & { slot: 'ball'; look: BallLook });

export const PINBALL_SLOTS: SlotDef[] = [
  { id: 'table', name: '판', defaultItemId: 'pinball.table.classic' },
  { id: 'ball', name: '공', defaultItemId: 'pinball.ball.silver' },
];

export const PINBALL_ITEMS: PinballItem[] = [
  // ── 판: 판 위 동전이 더 자주 나와요 ──
  {
    id: 'pinball.table.classic',
    slot: 'table',
    name: '기본 판',
    look: {
      page: '#12142a',
      table: '#1b1d38',
      tableGlow: '#262a52',
      wall: '#a594ff',
      bumper: '#ff5c86',
      bumperRing: '#ffc2d2',
      bumperFlash: '#fff4f7',
      coin: '#ffc53d',
      coinRing: '#fff0b3',
      flipper: '#f2f4f6',
      plunger: '#5d6194',
    },
  },
  {
    id: 'pinball.table.sunset',
    slot: 'table',
    name: '노을 판',
    ability: { coinSpawn: 0.05 },
    look: {
      page: '#24121b',
      table: '#3a1d2a',
      tableGlow: '#5a2a35',
      wall: '#ffb26b',
      bumper: '#ff6b4a',
      bumperRing: '#ffd3c2',
      bumperFlash: '#fff5ef',
      coin: '#ffd84d',
      coinRing: '#fff3b8',
      flipper: '#fff4e6',
      plunger: '#7a4a52',
    },
  },
  {
    id: 'pinball.table.forest',
    slot: 'table',
    name: '숲 판',
    ability: { coinSpawn: 0.1 },
    look: {
      page: '#0c1a13',
      table: '#163024',
      tableGlow: '#22462f',
      wall: '#8ee08a',
      bumper: '#f7c948',
      bumperRing: '#fff0b0',
      bumperFlash: '#fffbe6',
      coin: '#ffd43b',
      coinRing: '#fff3bf',
      flipper: '#eef7ee',
      plunger: '#3f6b4f',
    },
  },
  {
    id: 'pinball.table.candy',
    slot: 'table',
    name: '사탕 판',
    ability: { coinSpawn: 0.15 },
    look: {
      page: '#2a1030',
      table: '#3d1747',
      tableGlow: '#5e2470',
      wall: '#ff9ff3',
      bumper: '#48dbfb',
      bumperRing: '#c8f4ff',
      bumperFlash: '#f0fcff',
      coin: '#feca57',
      coinRing: '#fff1c9',
      flipper: '#fff0fb',
      plunger: '#7a3d86',
    },
  },
  {
    id: 'pinball.table.neon',
    slot: 'table',
    name: '네온 시티 판',
    ability: { coinSpawn: 0.2 },
    effect: { table: 'neon' },
    look: {
      page: '#0b0b12',
      table: '#15151f',
      tableGlow: '#24203a',
      wall: '#00e5c0',
      bumper: '#ff3df2',
      bumperRing: '#ffc2fb',
      bumperFlash: '#fff0fe',
      coin: '#faff5c',
      coinRing: '#fdffc2',
      flipper: '#e9f9ff',
      plunger: '#3a3a55',
    },
  },
  {
    id: 'pinball.table.galaxy',
    slot: 'table',
    name: '은하수 판',
    ability: { coinSpawn: 0.3 },
    effect: { table: 'stars' },
    look: {
      page: '#0a071c',
      table: '#140f33',
      tableGlow: '#2c1f63',
      wall: '#c3a6ff',
      bumper: '#7c4dff',
      bumperRing: '#e2d6ff',
      bumperFlash: '#ffffff',
      coin: '#ffe08a',
      coinRing: '#fff6d6',
      flipper: '#f5f0ff',
      plunger: '#4a3d80',
    },
  },

  // ── 공: 동전을 주울 때 코인을 더 받아요 ──
  { id: 'pinball.ball.silver', slot: 'ball', name: '은색 공', look: { ballLight: '#ffffff', ballDark: '#9aa3b8' } },
  {
    id: 'pinball.ball.gold',
    slot: 'ball',
    name: '금색 공',
    ability: { coinValue: 0.05 },
    look: { ballLight: '#fff6cc', ballDark: '#d4a017' },
  },
  {
    id: 'pinball.ball.emerald',
    slot: 'ball',
    name: '에메랄드 공',
    ability: { coinValue: 0.1 },
    look: { ballLight: '#d3fbe8', ballDark: '#0f9d6b' },
  },
  {
    id: 'pinball.ball.ruby',
    slot: 'ball',
    name: '루비 공',
    ability: { coinValue: 0.15 },
    effect: { trail: 'sparkle' },
    look: { ballLight: '#ffd6dc', ballDark: '#c2185b' },
  },
  {
    id: 'pinball.ball.fire',
    slot: 'ball',
    name: '불꽃 공',
    ability: { coinValue: 0.2 },
    effect: { trail: 'fire', hit: 'fire' },
    look: { ballLight: '#fff3bf', ballDark: '#e8590c' },
  },
  {
    id: 'pinball.ball.thunder',
    slot: 'ball',
    name: '번개 공',
    ability: { coinValue: 0.3 },
    effect: { trail: 'lightning', hit: 'boom' },
    look: { ballLight: '#e7f5ff', ballDark: '#1c7ed6' },
  },
];

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** 능력 설명 한 줄씩 — 상점 카드와 장착 안내에 쓴다 */
export function abilityNotes(item: PinballItem): string[] {
  const a = item.ability;
  if (!a) return [];
  const out: string[] = [];
  if (a.coinSpawn) out.push(`판 위 동전 ${pct(a.coinSpawn)} 더 자주`);
  if (a.coinValue) out.push(`동전 코인 +${pct(a.coinValue)}`);
  return out;
}

/** 이펙트 설명 — 유료 아이템 카드에 쓴다 */
function effectNote(item: PinballItem): string | null {
  const e = item.effect;
  if (!e) return null;
  if (e.trail === 'fire') return '불꽃 꼬리 · 부딪히면 불꽃';
  if (e.trail === 'lightning') return '번개 꼬리 · 부딪히면 쾅';
  if (e.trail === 'sparkle') return '반짝이는 꼬리';
  if (e.table === 'neon') return '네온이 맥박처럼 빛나요';
  if (e.table === 'stars') return '별이 반짝이고 별똥별이 지나가요';
  return null;
}

/** 상점 카드의 설명: 능력 줄 다음에 이펙트 줄 */
export function itemNotes(item: PinballItem): string[] {
  const effect = effectNote(item);
  return effect ? [...abilityNotes(item), effect] : abilityNotes(item);
}
