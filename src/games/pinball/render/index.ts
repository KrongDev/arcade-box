import type { Ball, PinballEngine } from '../engine';
import type { PinballFx } from '../fx';
import type { BallLook, PinballTableLook } from '../items';
import { LOW_H, LOW_W, lowCanvas, mix, P, Pix } from '../pixel';
import { BALL_R } from '../rules';
import { VIEW_H, VIEW_W } from '../table';
import { drawBase, drawUpper, drawWallsLive } from './layers';
import { drawInserts, drawLabels } from './inserts';
import { drawAttic, drawBumpers, drawKickback, drawLanes, drawSaucers, drawSlings, drawSpinner, drawStandups, drawTargets } from './devices';
import { drawBall, drawCoins, drawFlipper, drawPlunger } from './pieces';

/**
 * 핀볼 판 그리기 — 픽셀 그림체.
 * 판과 장치는 낮은 해상도 캔버스(한 칸 = 판 좌표 3)에 칸 단위로 칠하고, 흐림 없이 키워서 화면에 올린다.
 * 점수 팝업·큰 알림·배율 글자만 원래 해상도에서 픽셀 글꼴로 쓴다(작은 칸으로는 읽히지 않아서).
 * 판·공 색은 상점 카탈로그(장착한 코스튬)에서 온다.
 *
 * 그리는 순서로 높이를 나타낸다: 바닥과 1층 장치 → 1층 공 → 위층 그림(다락·램프·레일) → 다락 장치 → 램프 위·다락 안·레일 위의 공.
 *
 * 판이 화면보다 길어서 화면에는 cameraY부터 VIEW_H만큼만 보인다. 낮은 해상도 캔버스는 보이는 범위 크기이고,
 * 판 좌표로 그리는 것들은 세로로 cameraY만큼 밀어서 그린다. cameraY는 3의 배수여야 한다(snapCamera).
 */
export type TableTheme = PinballTableLook & BallLook;

/** 레일 위의 공은 떠 있는 것처럼 그림자를 이만큼 더 멀리 떨어뜨린다 */
const RAIL_LIFT = 6;

let low: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; pix: Pix } | null = null;
/** 바뀌지 않는 그림은 판 전체 크기로 한 번만 그려 둔다(판 색이 바뀌면 다시): 바닥과 벽 한 장, 그 위에 올라가는 다락·램프 한 장 */
let base: { canvas: HTMLCanvasElement; upper: HTMLCanvasElement; key: string } | null = null;

export function drawTable(ctx: CanvasRenderingContext2D, engine: PinballEngine, theme: TableTheme, fx: PinballFx, cameraY: number): void {
  if (!low) {
    const c = lowCanvas();
    low = { ...c, pix: new Pix(c.ctx) };
  }
  const key = Object.values(theme).join('|');
  if (!base || base.key !== key) base = { canvas: drawBase(theme), upper: drawUpper(theme), key };

  const t = engine.time;
  const l = low.ctx;
  const pix = low.pix;
  const camCells = Math.round(cameraY / P);
  l.setTransform(1, 0, 0, 1, 0, 0);
  l.globalCompositeOperation = 'source-over';
  l.drawImage(base.canvas, 0, -camCells);
  // 여기부터는 판 좌표로 그린다
  l.setTransform(1, 0, 0, 1, 0, -camCells);

  fx.drawBackground(pix);
  drawInserts(pix, engine, theme, t);
  drawWallsLive(pix, engine, theme, fx.wallGlow());
  drawLanes(pix, engine, theme);
  drawTargets(pix, engine, theme);
  drawStandups(pix, engine, theme);
  drawKickback(pix, engine, theme);
  drawSpinner(pix, engine, theme);
  drawSaucers(pix, engine, theme, t);
  drawSlings(pix, engine, theme, false);
  drawBumpers(pix, engine, theme, false);
  drawPlunger(pix, engine, theme);
  drawCoins(pix, engine, theme);
  for (const f of engine.flippers) drawFlipper(pix, f, theme);
  // 1층 공
  const isUp = (b: Ball) => b.level === 1 || b.onRamp;
  const floor = engine.balls.filter((b) => !isUp(b));
  const up = engine.balls.filter(isUp);
  fx.drawUnder(pix, theme, BALL_R, floor);
  for (const b of floor) drawBall(pix, b, theme);
  const plunger = engine.plungerBall();
  if (plunger) drawBall(pix, plunger, theme);
  // 위층: 다락과 램프, 그 안의 장치와 공
  l.setTransform(1, 0, 0, 1, 0, 0);
  l.drawImage(base.upper, 0, -camCells);
  l.setTransform(1, 0, 0, 1, 0, -camCells);
  drawAttic(pix, engine, theme, t);
  drawSlings(pix, engine, theme, true);
  drawBumpers(pix, engine, theme, true);
  fx.drawUnder(pix, theme, BALL_R, up);
  for (const b of up) drawBall(pix, b, theme, b.ride?.track === 'rail' ? RAIL_LIFT : 0);
  fx.drawOver(pix);
  l.setTransform(1, 0, 0, 1, 0, 0);
  drawOffscreenBalls(pix, engine, theme, cameraY);

  // 화면에 올리기: 칸을 흐림 없이 키운다
  ctx.fillStyle = theme.page;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const shake = fx.shakeOffset();
  ctx.save();
  ctx.translate(Math.round(shake.x / P) * P, Math.round(shake.y / P) * P);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(low.canvas, 0, 0, LOW_W * P, LOW_H * P);
  ctx.save();
  ctx.translate(0, -cameraY);
  drawLabels(ctx, engine, theme, t);
  ctx.restore();
  fx.drawText(ctx, VIEW_W, VIEW_H, cameraY);
  ctx.restore();
}

/** 화면 밖(위나 아래)에 있는 공은 그쪽 가장자리에 작은 화살표로 알려 준다 — 멀티볼에서 다른 공이 어디 있는지 */
function drawOffscreenBalls(pix: Pix, engine: PinballEngine, theme: TableTheme, cameraY: number): void {
  for (const b of engine.balls) {
    const above = b.y < cameraY - BALL_R;
    const below = b.y > cameraY + VIEW_H + BALL_R;
    if (!above && !below) continue;
    const cx = Math.round(b.x / P);
    const dir = above ? 1 : -1;
    const tip = above ? 1 : LOW_H - 2;
    // 가장자리를 가리키는 세모 (끝 한 칸, 그 뒤로 세 칸, 다섯 칸) + 어두운 테
    for (let row = 0; row < 3; row++) pix.cells(cx - row - 1, tip + dir * row, row * 2 + 3, 1, 'rgba(0, 0, 0, 0.55)');
    for (let row = 0; row < 3; row++) pix.cells(cx - row, tip + dir * row, row * 2 + 1, 1, row === 0 ? theme.ballLight : mix(theme.ballLight, theme.ballDark, 0.35));
  }
}
