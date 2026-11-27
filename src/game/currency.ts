import type { CSSProperties } from 'react';
import { COIN } from '../ui/coin.ts';
import type { GameId } from './registry.ts';

/**
 * 게임별 코인 색 — 코인은 게임마다 따로 쓰므로(핀볼 코인은 핀볼 아이템에만) 색으로도 구분한다.
 * face/light/side는 픽셀 동전의 면·밝은 테·어두운 테, ink는 밝은 판 위 코인 숫자 글자색(대비 4.5:1 이상),
 * lcd는 검은 액정 위 숫자색, soft/edge는 밝은 카드 바탕과 테두리다. Task 11에서 코인이 하나가 되면 없어진다.
 */
export interface CurrencyColor {
  face: string;
  light: string;
  side: string;
  lcd: string;
  ink: string;
  soft: string;
  edge: string;
}

export const CURRENCY: Record<GameId, CurrencyColor> = {
  // 코인은 하나다 (표 D1). 옛 상점 화면이 이 파일을 쓰는 동안만 남는다 (Task 12에서 지운다)
  pinball: COIN,
  minesweeper: COIN,
  breakout: COIN,
};

/** 화면 CSS가 쓰는 코인 색 변수(--cur-*) */
export function currencyVars(game: GameId): CSSProperties {
  const c = CURRENCY[game];
  return {
    '--cur-face': c.face,
    '--cur-side': c.side,
    '--cur-lcd': c.lcd,
    '--cur-ink': c.ink,
    '--cur-soft': c.soft,
    '--cur-edge': c.edge,
  } as CSSProperties;
}
