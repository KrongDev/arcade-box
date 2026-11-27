import { BALL_R, MAX_RAMP_COMBO, POINTS, RAMP_COMBO_WINDOW } from '../rules.ts';
import { ATTIC, ATTIC_TARGETS, inPolygon, RAIL, RAMP } from '../table.ts';
import type { PinballEngine } from './index.ts';
import type { AtticTarget, Ball } from './types.ts';
import { collideCapsule } from './collide.ts';
import { TARGET_R, TARGET_TRIGGER } from './devices.ts';
import { award, hitCombo } from './scoring.ts';

/**
 * 핀볼 엔진: 램프와 2층 다락 — 층 정하기, 램프 연속, 2층 타깃, 다락을 나가 레일 타기.
 * PinballEngine(index.ts)이 부르는 함수들이다. 식·상수·처리 순서는 예전 engine.ts 그대로다.
 */

export function createAtticTargets(): AtticTarget[] {
  return ATTIC_TARGETS.map((t) => ({ ...t, lit: false, flash: 0 }));
}

/** 공이 어느 층에 있는지 위치로 정하고, 램프를 올라 다락에 들어온 순간에 점수를 준다 */
export function updateLevel(e: PinballEngine, ball: Ball): void {
  const inAttic = inPolygon(ATTIC.polygon, ball);
  if (inAttic && ball.level === 0) {
    ball.level = 1;
    ball.atticTime = 0;
    if (ball.onRamp) climbedRamp(e, ball);
  } else if (!inAttic && ball.level === 1) {
    const [a, b] = ATTIC.exit;
    const throughExit = ball.y > a.y - BALL_R && ball.x > Math.min(a.x, b.x) - BALL_R && ball.x < Math.max(a.x, b.x) + BALL_R;
    if (throughExit) startRail(e, ball);
    else ball.level = 0;
  }
  ball.onRamp = ball.level === 0 && inPolygon(RAMP.polygon, ball);
}

export function climbedRamp(e: PinballEngine, ball: Ball): void {
  e.rampCombo = Math.min(MAX_RAMP_COMBO, e.rampCombo + 1);
  e.rampComboLeft = RAMP_COMBO_WINDOW;
  const points = award(e, POINTS.ramp * e.rampCombo);
  e.events.push({ type: 'ramp', x: ball.x, y: ball.y, points, combo: e.rampCombo });
}

export function collideAtticTarget(e: PinballEngine, ball: Ball, t: AtticTarget): void {
  const c = collideCapsule(ball, t.x1, t.y, t.x2, t.y, TARGET_R, 0.35);
  if (!c || c.impact < TARGET_TRIGGER || t.lit) return;
  t.lit = true;
  t.flash = 1;
  const x = (t.x1 + t.x2) / 2;
  const points = award(e, POINTS.atticTarget);
  e.events.push({ type: 'atticTarget', x, y: t.y, points });
  hitCombo(e, x, t.y);
  if (e.atticTargets.every((a) => a.lit)) {
    e.jackpotLit = true;
    e.atticReset = 1.0;
    e.events.push({ type: 'jackpotLit' });
  }
}

/** 다락 안에 너무 오래 있던 공을 출구로 옮겨 레일을 태운다 */
export function leaveAttic(e: PinballEngine, ball: Ball): void {
  startRail(e, ball);
}

/** 레일 타기 시작 — 타는 동안은 2층(level 1)으로 둔다 (그릴 때 위층, 화면은 1층 공을 먼저 따라간다) */
export function startRail(e: PinballEngine, ball: Ball): void {
  ball.level = 1;
  ball.atticTime = 0;
  ball.onRamp = false;
  ball.ride = { track: 'rail', s: 0, v: RAIL.ride.startSpeed };
  e.events.push({ type: 'rail', x: ball.x, y: ball.y });
}
