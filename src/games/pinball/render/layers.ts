import type { PinballEngine } from '../engine';
import { withAlpha } from '../fx';
import { makeTrack, trackAt } from '../path';
import { FULL_H, LOW_W, lowCanvas, mix, P, Pix, type Pt } from '../pixel';
import { ATTIC, BONUS_CHUTE, GATE, inPolygon, LOCK_CHUTE, RAIL, RAMP, WALLS } from '../table';
import type { TableTheme } from './index';
import { arrow } from './inserts';

/** 핀볼 판 그리기: 한 번 그려 두는 바닥·벽과 위층(다락·램프) 그림, 움직이는 벽 빛과 문. */
/** 바닥(계단처럼 밝아지는 가운데 빛, 점 무늬, 범퍼 무대 원)과 벽 */
export function drawBase(theme: TableTheme): HTMLCanvasElement {
  const { canvas, ctx } = lowCanvas(LOW_W, FULL_H);
  const pix = new Pix(ctx);
  ctx.fillStyle = theme.table;
  ctx.fillRect(0, 0, LOW_W, FULL_H);
  // 빛은 위쪽(범퍼 둘레)과 아래쪽(플리퍼 위) 두 곳. 옅은 것부터 칠해서 진한 것이 위에 오게 한다
  const glows: [number, number, number, number][] = [
    [200, 250, 300, 0.35],
    [200, 900, 330, 0.35],
    [205, 230, 210, 0.7],
    [200, 880, 240, 0.7],
    [215, 215, 130, 1],
    [195, 860, 150, 1],
  ];
  for (const [x, y, r, k] of glows) pix.disc(x, y, r, mix(theme.table, theme.tableGlow, k));
  const dot = mix(theme.table, theme.wall, 0.14);
  for (let y = 4; y < FULL_H; y += 8) for (let x = (y / 8) % 2 ? 2 : 6; x < LOW_W; x += 8) pix.cells(x, y, 1, 1, dot);
  const stage = mix(theme.tableGlow, theme.wall, 0.22);
  pix.ring(215, 250, 104, 1, stage);
  pix.ring(215, 250, 80, 1, stage);
  // 보너스 구멍과 잠금 구멍에서 안쪽 길로 내려가는 미끄럼길: 바닥에 점선으로 표시.
  // 잠금 구멍 바로 아래에는 화살표와 글자가 있어서 그 아래부터 찍는다
  for (const [chute, from] of [[BONUS_CHUTE.track, 22], [LOCK_CHUTE.track, 86]] as const) {
    for (let d = from; d < chute.length - 8; d += 16) {
      const at = trackAt(chute, d);
      pix.rect(at.x - 1.5, at.y - 1.5, 3, 3, mix(theme.tableGlow, theme.coin, 0.35));
    }
  }
  wallLines(pix, theme, false);
  return canvas;
}

/** 2층 다락의 바닥 색 — 1층 바닥보다 밝다 */
export const deckFloor = (theme: TableTheme) => mix(theme.tableGlow, theme.wall, 0.3);

/** 위층 그림(투명 바탕): 다락과 램프. 아래로 떨어지는 그림자로 떠 있는 느낌을 준다 */
export function drawUpper(theme: TableTheme): HTMLCanvasElement {
  const { canvas, ctx } = lowCanvas(LOW_W, FULL_H);
  const pix = new Pix(ctx);
  const deck = ATTIC.polygon;
  const floor = deckFloor(theme);
  const shift = (pts: Pt[], dx: number, dy: number) => pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
  const rim = theme.flipper;

  // 다락의 그림자와 옆면(두께)
  pix.poly(shift(deck, 6, 11), 'rgba(0, 0, 0, 0.36)');
  pix.poly(shift(deck, 0, 6), mix(floor, '#000000', 0.45));

  // 램프: 아래는 1층 바닥 색, 올라갈수록 다락 색. 위쪽 절반은 떠 있어서 그림자가 진다
  const { left, right, center } = RAMP;
  const n = left.length - 1;
  pix.poly(shift([left[1], ...left.slice(2), ...[...right.slice(1)].reverse()], 5, 9), 'rgba(0, 0, 0, 0.28)');
  const low0 = mix(theme.table, theme.tableGlow, 0.9);
  const STEPS = 6;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < STEPS; k++) {
      const a = k / STEPS;
      const b = (k + 1) / STEPS;
      const at = (p: Pt, q: Pt, u: number) => ({ x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u });
      pix.poly([at(left[i], left[i + 1], a), at(left[i], left[i + 1], b), at(right[i], right[i + 1], b), at(right[i], right[i + 1], a)], mix(low0, floor, (i + (k + 0.5) / STEPS) / n));
    }
  }
  // 올라가는 방향 화살표 무늬
  const mid = makeTrack(center, 1);
  for (let d = 26; d < mid.length - 10; d += 26) {
    const at = trackAt(mid, d);
    const bx = at.x - at.tx * 8;
    const by = at.y - at.ty * 8;
    pix.line(at.x, at.y, bx - at.ty * 11, by + at.tx * 11, 1, theme.coin);
    pix.line(at.x, at.y, bx + at.ty * 11, by - at.tx * 11, 1, theme.coin);
  }
  for (const rail of [left, right]) {
    pix.polyline(shift(rail, 0, P), 1, mix(rim, theme.table, 0.6));
    pix.polyline(rail, 1, rim);
    pix.disc(rail[0].x, rail[0].y, 4, rim);
  }

  // 다락 바닥과 점 무늬
  pix.poly(deck, floor);
  const dot = mix(floor, theme.wall, 0.25);
  const xs = deck.map((p) => p.x);
  const ys = deck.map((p) => p.y);
  for (let cy = Math.ceil(Math.min(...ys) / P); cy < Math.max(...ys) / P; cy++) {
    if (cy % 4 !== 2) continue;
    for (let cx = Math.ceil(Math.min(...xs) / P); cx < Math.max(...xs) / P; cx++) {
      if ((cx + (cy % 8 === 2 ? 0 : 2)) % 4 !== 0) continue;
      if (inPolygon(deck, { x: (cx + 0.5) * P, y: (cy + 0.5) * P })) pix.cells(cx, cy, 1, 1, dot);
    }
  }
  // 테두리: 다락과 램프의 벽은 흰색으로 (1층 벽과 구별된다)
  const walls = WALLS.filter((w) => w.upper && !RAMP_RAIL_KEYS.has(wallKey(w)));
  for (const w of walls) pix.line(w.ax, w.ay + P, w.bx, w.by + P, 2, mix(rim, floor, 0.6));
  for (const w of walls) pix.line(w.ax, w.ay, w.bx, w.by, 2, rim);
  // 출구를 가리키는 화살표
  const [ea, eb] = ATTIC.exit;
  arrow(pix, (ea.x + eb.x) / 2, ea.y - 18, Math.PI / 2, 8, mix(floor, theme.wall, 0.5));

  // 레일: 두 줄과 침목. 1층 위를 지나가므로 바닥에 그림자가 진다
  const track = RAIL.ride.track;
  const side = (offset: number): Pt[] => {
    const pts: Pt[] = [];
    for (let d = 0; d <= track.length; d += 6) {
      const at = trackAt(track, d);
      pts.push({ x: at.x - at.ty * offset, y: at.y + at.tx * offset });
    }
    return pts;
  };
  pix.polyline(shift(side(0), 5, 9), 2, 'rgba(0, 0, 0, 0.26)');
  const tie = mix(rim, theme.table, 0.55);
  for (let d = 8; d < track.length; d += 15) {
    const at = trackAt(track, d);
    pix.line(at.x - at.ty * 5, at.y + at.tx * 5, at.x + at.ty * 5, at.y - at.tx * 5, 1, tie);
  }
  pix.polyline(side(5), 1, rim);
  pix.polyline(side(-5), 1, rim);
  return canvas;
}

const wallKey = (w: { ax: number; ay: number; bx: number; by: number }) => `${w.ax},${w.ay},${w.bx},${w.by}`;
/** 램프 난간은 위에서 가는 선으로 따로 그리므로 굵은 테두리에서 뺀다 */
const RAMP_RAIL_KEYS = new Set(
  [RAMP.left, RAMP.right].flatMap((rail) => rail.slice(1).map((b, i) => wallKey({ ax: rail[i].x, ay: rail[i].y, bx: b.x, by: b.y }))),
);

/** 벽: 아래로 한 칸 진한 띠(두께) + 벽 색 두 칸 */
function wallLines(pix: Pix, theme: TableTheme, gate: boolean): void {
  const under = mix(theme.wall, theme.table, 0.55);
  const walls = gate ? [GATE] : WALLS.filter((w) => !w.oneWay && !w.upper); // 발사대 바닥은 플런저로, 다락·램프는 위층 그림으로 따로 그린다
  for (const w of walls) pix.line(w.ax, w.ay + P, w.bx, w.by + P, 2, under);
  for (const w of walls) pix.line(w.ax, w.ay, w.bx, w.by, 2, theme.wall);
}

/** 네온 판의 벽 빛, 닫힌 문 */
export function drawWallsLive(pix: Pix, engine: PinballEngine, theme: TableTheme, glow: number): void {
  if (glow > 0) {
    const halo = withAlpha(theme.wall, Math.min(0.35, 0.12 * glow));
    for (const w of WALLS) if (!w.oneWay && !w.upper) pix.line(w.ax, w.ay, w.bx, w.by, 5, halo);
    for (const w of WALLS) if (!w.oneWay && !w.upper) pix.line(w.ax, w.ay, w.bx, w.by, 2, theme.wall);
  }
  if (engine.gateClosed) wallLines(pix, theme, true);
}
