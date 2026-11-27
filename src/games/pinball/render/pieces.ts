import { type Ball, type Flipper, flipperTip, type PinballEngine } from '../engine';
import { mix, P, Pix, type Pt } from '../pixel';
import { BALL_R } from '../rules';
import { LANE_X, PLUNGER_TOP, type Point, PULL_DISTANCE, RIGHT_X, TABLE_H } from '../table';
import type { TableTheme } from './index';

/** 핀볼 판 그리기: 발사대·동전·플리퍼·공. */

const SPRING_BOTTOM = TABLE_H - 2;
const GAUGE_HEIGHT = 150;
/** 발사대: 당긴 만큼 판(플런저 머리)이 내려가고 스프링이 눌린다. 당기는 중에는 힘 게이지가 찬다 */
export function drawPlunger(pix: Pix, engine: PinballEngine, theme: TableTheme): void {
  const pull = engine.plungerLoaded ? engine.charge * PULL_DISTANCE : 0;
  const headY = PLUNGER_TOP + pull;
  const left = LANE_X + 5;
  const right = RIGHT_X - 5;

  const coils = 7;
  const top = headY + 6;
  const step = (SPRING_BOTTOM - top) / coils;
  const spring: Pt[] = [{ x: (left + right) / 2, y: top }];
  for (let i = 0; i < coils; i++) spring.push({ x: i % 2 === 0 ? left + 3 : right - 3, y: top + step * (i + 0.5) });
  spring.push({ x: (left + right) / 2, y: SPRING_BOTTOM });
  pix.polyline(spring, 1, theme.plunger);
  pix.rect(left, headY, right - left, 6, theme.flipper);

  if (engine.charging) {
    const x = LANE_X + 3;
    const bottom = PLUNGER_TOP - 14;
    const h = GAUGE_HEIGHT * engine.charge;
    pix.rect(x, bottom - GAUGE_HEIGHT, 6, GAUGE_HEIGHT, 'rgba(255, 255, 255, 0.12)');
    // 게이지는 칸 단위로 끊어 찬다
    const cells = Math.floor(h / 9);
    for (let i = 0; i < cells; i++) pix.rect(x, bottom - (i + 1) * 9 + 2, 6, 6, engine.charge >= 1 ? theme.bumper : theme.coin);
  }
}

export function drawCoins(pix: Pix, engine: PinballEngine, theme: TableTheme): void {
  const edge = mix(theme.coin, '#000000', 0.25);
  for (const c of engine.coins) {
    const pop = Math.min(1, c.age * 4);
    const bob = Math.round(Math.sin(c.age * 3) * 1.4) * P * 0.5;
    const r = c.r * pop;
    // 동전이 빙글 도는 느낌: 가로 폭이 줄었다 늘어난다
    const spin = 0.4 + 0.6 * Math.abs(Math.cos(c.age * 2.4));
    const y = c.y + bob;
    pix.ellipse(c.x, y + P, r * spin, r, edge);
    pix.ellipse(c.x, y, r * spin, r, theme.coin);
    if (spin > 0.6) pix.rect(c.x - 1, y - r * 0.5, 2, r, edge);
  }
}

/** 플리퍼: 축 쪽이 두껍고 끝으로 갈수록 가는 모양. 아래 진한 띠가 두께다 */
export function drawFlipper(pix: Pix, f: Flipper, theme: TableTheme): void {
  const tip = flipperTip(f);
  const ang = Math.atan2(tip.y - f.py, tip.x - f.px);
  const r1 = 9;
  const r2 = 5;
  const shape = (dy: number): Pt[] => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 6; i++) {
      const a = ang + Math.PI / 2 + (Math.PI * i) / 6;
      pts.push({ x: f.px + Math.cos(a) * r1, y: f.py + dy + Math.sin(a) * r1 });
    }
    for (let i = 0; i <= 6; i++) {
      const a = ang - Math.PI / 2 + (Math.PI * i) / 6;
      pts.push({ x: tip.x + Math.cos(a) * r2, y: tip.y + dy + Math.sin(a) * r2 });
    }
    return pts;
  };
  pix.poly(shape(7), 'rgba(0, 0, 0, 0.25)');
  pix.poly(shape(3.5), mix(theme.flipper, theme.plunger, 0.55));
  const face = shape(0);
  pix.poly(face, f.pressed ? mix(theme.flipper, '#ffffff', 0.25) : theme.flipper);
  pix.polyline([...face, face[0]], 1, theme.bumper);
  pix.rect(f.px - 3, f.py - 3, 6, 6, theme.plunger);
}

export function drawBall(pix: Pix, p: Point | Ball, theme: TableTheme, lift = 0): void {
  const { x, y } = p;
  pix.ellipse(x + 2 + lift * 0.5, y + 5 + lift, BALL_R, BALL_R * 0.75, 'rgba(0, 0, 0, 0.3)');
  pix.disc(x, y, BALL_R, theme.ballDark);
  pix.disc(x - 1.5, y - 1.5, BALL_R - 1.5, mix(theme.ballLight, theme.ballDark, 0.3));
  pix.rect(x - 5, y - 5, 3, 3, theme.ballLight);
}
