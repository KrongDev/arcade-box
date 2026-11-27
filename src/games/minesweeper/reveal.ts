import type { Board } from './board.ts';

/* 진 판에서 지뢰가 드러나는 시간 — 판 진행(useGame)과 칸 그리기(BoardView)가 함께 쓴다 */

/** 지뢰를 하나씩 드러내는 데 쓰는 전체 시간(ms) — 지뢰가 많아도 1.4초를 넘지 않는다 */
export function revealDuration(b: Board): number {
  return Math.min(1400, 250 + b.mines * 45);
}

/**
 * 진 판에서 각 지뢰 칸이 드러날 시간(ms). 터진 칸에서 가까운 지뢰부터 차례로 나온다.
 * 깃발로 이미 맞힌 지뢰와 지뢰가 아닌 칸은 undefined.
 */
export function mineRevealDelays(b: Board, lost: boolean): (number | undefined)[] {
  const out: (number | undefined)[] = new Array(b.cells.length).fill(undefined);
  if (!lost || b.exploded === null) return out;
  const ex = b.exploded;
  const er = Math.floor(ex / b.cols);
  const ec = ex % b.cols;
  const hidden = b.cells
    .map((c, i) => ({ c, i }))
    .filter(({ c, i }) => c.mine && !c.flag && i !== ex)
    .map(({ i }) => ({ i, d: Math.hypot(Math.floor(i / b.cols) - er, (i % b.cols) - ec) }))
    .sort((a, b2) => a.d - b2.d);
  const span = revealDuration(b) - 250;
  const step = hidden.length > 1 ? Math.min(90, span / (hidden.length - 1)) : 0;
  hidden.forEach(({ i }, k) => {
    out[i] = 250 + Math.round(k * step);
  });
  return out;
}
