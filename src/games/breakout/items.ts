import type { SlotDef } from '../contract.ts';

/**
 * 벽돌깨기 아이템 — 패들과 벽돌. 능력은 코인 얻는 양에만 영향을 준다 (점수·순위에는 영향 없음).
 * 능력 수치를 바꾸면 서버의 코인 상한도 같이 본다. 가격과 판매 여부는 서버 목록이 정한다.
 */

/** 패들 — 몸통·윗면 빛·아래 그림자, 그리고 공 색 */
export interface PaddleLook {
  body: string;
  light: string;
  shade: string;
  ballLight: string;
  ballDark: string;
}

/** 벽돌 — 판 바탕·점 무늬·테두리, 줄마다 바뀌는 벽돌 색(위에서부터 6가지), 단단한 벽돌 색 */
export interface BrickSetLook {
  page: string;
  field: string;
  dot: string;
  frame: string;
  rows: readonly [string, string, string, string, string, string];
  tough: string;
}

export interface BreakoutAbility {
  /** 벽돌: 동전 벽돌 수 +비율 */
  coinSpawn?: number;
  /** 패들: 동전 하나에서 받는 코인 +비율 */
  coinValue?: number;
}

interface ItemBase {
  id: string;
  name: string;
  ability?: BreakoutAbility;
}

export type BreakoutItem = (ItemBase & { slot: 'paddle'; look: PaddleLook }) | (ItemBase & { slot: 'bricks'; look: BrickSetLook });

export const BREAKOUT_SLOTS: SlotDef[] = [
  { id: 'paddle', name: '패들', defaultItemId: 'breakout.paddle.basic' },
  { id: 'bricks', name: '벽돌', defaultItemId: 'breakout.bricks.basic' },
];

export const BREAKOUT_ITEMS: BreakoutItem[] = [
  // ── 패들: 동전 하나에서 받는 코인이 늘어요 ──
  {
    id: 'breakout.paddle.basic',
    slot: 'paddle',
    name: '기본 패들',
    look: { body: '#e9ecf2', light: '#ffffff', shade: '#8f97ab', ballLight: '#ffffff', ballDark: '#9aa3b8' },
  },
  {
    id: 'breakout.paddle.mint',
    slot: 'paddle',
    name: '민트 패들',
    ability: { coinValue: 0.05 },
    look: { body: '#3ccfa4', light: '#a8f0dc', shade: '#14896a', ballLight: '#ffffff', ballDark: '#7fd8c0' },
  },
  {
    id: 'breakout.paddle.flame',
    slot: 'paddle',
    name: '불꽃 패들',
    ability: { coinValue: 0.1 },
    look: { body: '#ff7a3d', light: '#ffc29a', shade: '#b8461a', ballLight: '#fff4d6', ballDark: '#ffb36b' },
  },

  // ── 벽돌: 동전 벽돌이 더 많이 나와요 ──
  {
    id: 'breakout.bricks.basic',
    slot: 'bricks',
    name: '기본 벽돌',
    look: {
      page: '#14122a',
      field: '#1d1b3a',
      dot: '#2b2850',
      frame: '#a594ff',
      rows: ['#ff5c86', '#ff9f43', '#ffd93d', '#3ccf7a', '#22b8f0', '#a594ff'],
      tough: '#8f97ab',
    },
  },
  {
    id: 'breakout.bricks.pastel',
    slot: 'bricks',
    name: '파스텔 벽돌',
    ability: { coinSpawn: 0.1 },
    look: {
      page: '#1f1630',
      field: '#2c2042',
      dot: '#3a2c56',
      frame: '#ffc6ff',
      rows: ['#ffb3c7', '#ffd6a5', '#fdffb6', '#caffbf', '#9bf6ff', '#bdb2ff'],
      tough: '#d6dbe6',
    },
  },
  {
    id: 'breakout.bricks.gem',
    slot: 'bricks',
    name: '보석 벽돌',
    ability: { coinSpawn: 0.2 },
    look: {
      page: '#0b1220',
      field: '#111b30',
      dot: '#1c2a46',
      frame: '#c8f1ff',
      rows: ['#e0245e', '#ffb000', '#16c47f', '#2f6bff', '#9b5de5', '#c8f1ff'],
      tough: '#5b6b8c',
    },
  },
];

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** 능력 설명 한 줄씩 — 상점 카드와 장착 안내에 쓴다 */
export function abilityNotes(item: BreakoutItem): string[] {
  const a = item.ability;
  if (!a) return [];
  const out: string[] = [];
  if (a.coinSpawn) out.push(`동전 벽돌 ${pct(a.coinSpawn)} 더 많이`);
  if (a.coinValue) out.push(`동전 코인 +${pct(a.coinValue)}`);
  return out;
}
