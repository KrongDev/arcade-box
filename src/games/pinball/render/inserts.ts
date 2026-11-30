import type { PinballEngine } from '../engine';
import { withAlpha } from '../fx';
import { mix, P, Pix, PIXEL_FONT } from '../pixel';
import { BALL_SAVE_TIME, BONUS_COINS, BONUS_ORDER, type BonusAward, MAX_MULTIPLIER, MAX_RAMP_COMBO, POINTS } from '../rules';
import { MULT_INSERTS, RAMP, SAUCERS, SAVE_INSERT, SPINNER } from '../table';
import type { TableTheme } from './index';

/** 핀볼 판 그리기: 바닥 표시등(화살표·배율 원·공 살리기 방패)과 원래 해상도의 글자. */

/** 보너스 구멍 옆에 쓰는 보상 이름 */
const BONUS_LABELS: Record<BonusAward, string> = {
  small: `${POINTS.bonusSmall.toLocaleString()}점`,
  coins: `코인 +${BONUS_COINS}`,
  big: `${POINTS.bonusBig.toLocaleString()}점`,
  save: '공 살리기',
  lock: '잠금 불',
};

/** 바닥 표시등: 레인·타깃·구멍을 가리키는 화살표, 보너스 배율 원, 공 살리기 방패 */
export function drawInserts(pix: Pix, engine: PinballEngine, theme: TableTheme, t: number): void {
  const blink = Math.sin(t * 10) > 0;
  const off = mix(theme.tableGlow, theme.wall, 0.25);
  engine.lanes.forEach((l) => arrow(pix, l.x, l.y + 38, -Math.PI / 2, 9, l.lit ? theme.coin : off));
  engine.targets.forEach((tg) => arrow(pix, tg.x + 28, (tg.y1 + tg.y2) / 2, Math.PI, 8, tg.down ? theme.coin : off));
  arrow(pix, SAUCERS.lock.x, SAUCERS.lock.y + 40, -Math.PI / 2, 11, engine.lockLit && blink ? theme.bumper : off);
  engine.standups.forEach((tg) => arrow(pix, tg.x - 26, (tg.y1 + tg.y2) / 2, 0, 8, tg.lit ? theme.coin : off));
  arrow(pix, SPINNER.x, SPINNER.y + 56, -Math.PI / 2, 9, engine.spinner.pending > 0 ? theme.coin : off);
  arrow(pix, SAUCERS.bonus.x, SAUCERS.bonus.y + 40, -Math.PI / 2, 9, Math.sin(t * 4) > 0 ? theme.coin : off);
  // 램프 앞 화살표: 연속으로 올릴 수 있는 동안 깜빡인다
  const rampIn = RAMP.center[0];
  arrow(pix, rampIn.x, rampIn.y + 34, -Math.PI / 2, 12, engine.rampComboLeft > 0 && !blink ? off : theme.coin);

  for (let m = 2; m <= MAX_MULTIPLIER; m++) {
    const { x, y } = MULT_INSERTS[m - 2];
    if (engine.multiplier >= m) {
      pix.disc(x, y + P, 13, mix(theme.coin, '#000000', 0.25));
      pix.disc(x, y, 13, theme.coin);
    } else {
      pix.disc(x, y, 13, mix(theme.table, theme.wall, 0.1));
      pix.ring(x, y, 13, 1, mix(theme.table, theme.wall, 0.35));
    }
  }

  const saving = engine.saveTimer > 0 && !engine.saveUsed;
  const on = saving && (engine.saveTimer > BALL_SAVE_TIME - 2 || blink);
  shield(pix, SAVE_INSERT.x, SAVE_INSERT.y, on ? theme.wall : off);
}

export function arrow(pix: Pix, x: number, y: number, angle: number, size: number, color: string): void {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const pts: [number, number][] = [
    [size, 0],
    [-size * 0.7, -size * 0.75],
    [-size * 0.7, size * 0.75],
  ];
  pix.poly(
    pts.map(([px, py]) => ({ x: x + px * c - py * s, y: y + px * s + py * c })),
    color,
  );
}

function shield(pix: Pix, x: number, y: number, color: string): void {
  pix.poly(
    [
      { x: x - 10, y: y - 9 },
      { x, y: y - 12 },
      { x: x + 10, y: y - 9 },
      { x: x + 9, y: y + 3 },
      { x, y: y + 12 },
      { x: x - 9, y: y + 3 },
    ],
    color,
  );
}

/** 작은 칸으로는 읽히지 않는 글자(배율·잠금)는 원래 해상도에서 픽셀 글꼴로 */
export function drawLabels(ctx: CanvasRenderingContext2D, engine: PinballEngine, theme: TableTheme, t: number): void {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 12px ${PIXEL_FONT}`;
  for (let m = 2; m <= MAX_MULTIPLIER; m++) {
    const { x, y } = MULT_INSERTS[m - 2];
    ctx.fillStyle = engine.multiplier >= m ? theme.table : withAlpha(theme.wall, 0.7);
    ctx.fillText(`×${m}`, x, y + 1);
  }
  if (engine.lockLit) {
    ctx.font = `700 13px ${PIXEL_FONT}`;
    ctx.fillStyle = Math.sin(t * 10) > 0 ? theme.bumperFlash : theme.bumper;
    ctx.fillText('잠금', SAUCERS.lock.x, SAUCERS.lock.y + 62);
  }
  if (engine.rampComboLeft > 0) {
    const rampIn = RAMP.center[0];
    ctx.font = `700 13px ${PIXEL_FONT}`;
    ctx.fillStyle = theme.coin;
    ctx.fillText(`×${Math.min(MAX_RAMP_COMBO, engine.rampCombo + 1)}`, rampIn.x, rampIn.y + 58);
  }
  if (engine.jackpotLit) {
    ctx.font = `700 13px ${PIXEL_FONT}`;
    ctx.fillStyle = Math.sin(t * 10) > 0 ? theme.bumperFlash : theme.bumper;
    ctx.fillText('잭팟', SAUCERS.attic.x, SAUCERS.attic.y + 28);
  }
  // 보너스 구멍이 다음에 줄 보상 — 왼쪽 돌아가는 길의 벽과 오른쪽 레일 사이에 들어가게 두 줄로 쓴다
  ctx.font = `700 12px ${PIXEL_FONT}`;
  ctx.fillStyle = withAlpha(theme.coin, 0.9);
  ctx.fillText('다음', SAUCERS.bonus.x + 4, SAUCERS.bonus.y - 40);
  ctx.fillText(BONUS_LABELS[BONUS_ORDER[engine.bonusIndex % BONUS_ORDER.length]], SAUCERS.bonus.x + 4, SAUCERS.bonus.y - 26);
}
