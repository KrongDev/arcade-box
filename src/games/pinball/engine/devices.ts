import { BALL_R, MAX_MULTIPLIER, POINTS } from '../rules.ts';
import { BUMPERS, DROP_TARGETS, KICKBACK, LANES, type Point, type SlingShape, SPINNER, STANDUPS, WALL_R, type Zone } from '../table.ts';
import type { PinballEngine } from './index.ts';
import type { Ball, Bumper, DropTarget, RolloverLane, Sling, Standup } from './types.ts';
import { collideCapsule } from './collide.ts';
import { award, hitCombo } from './scoring.ts';

/**
 * 핀볼 엔진: 판 위 장치 — 범퍼, 슬링샷, 드롭 타깃, 오른쪽 타깃, 위쪽 레인, 스피너, 킥백.
 * PinballEngine(index.ts)이 부르는 함수들이다. 식·상수·처리 순서는 예전 engine.ts 그대로다.
 */

export const TARGET_R = 3;

const SLING_KICK = 760;

/** 슬링샷이 반응하는 최소 충돌 속도 — 굴러 내려오는 공은 차지 않는다 */
const SLING_TRIGGER = 90;

export const TARGET_TRIGGER = 40;

/** 스피너: 지나가는 속도 180마다 한 번 돌고(1~8번), 이 간격으로 한 번씩 점수를 준다 */
const SPINNER_SPEED_PER_SPIN = 180;

const SPINNER_MAX_SPINS = 8;

const SPINNER_TICK = 0.06;

const inZone = (p: Point, z: Zone) => p.x >= z.x && p.x <= z.x + z.w && p.y >= z.y && p.y <= z.y + z.h;

export function createSling(shape: SlingShape): Sling {
  // 차는 면(tip→top)의 법선 중 판 안쪽(toward)을 보는 쪽
  const ex = shape.top.x - shape.tip.x;
  const ey = shape.top.y - shape.tip.y;
  const len = Math.hypot(ex, ey);
  let nx = -ey / len;
  let ny = ex / len;
  const mx = (shape.top.x + shape.tip.x) / 2;
  const my = (shape.top.y + shape.tip.y) / 2;
  if (nx * (shape.toward.x - mx) + ny * (shape.toward.y - my) < 0) {
    nx = -nx;
    ny = -ny;
  }
  return { side: shape.side, top: shape.top, corner: shape.corner, tip: shape.tip, nx, ny, kicker: shape.kicker, flash: 0, cooldown: 0 };
}

export function createBumpers(): Bumper[] {
  return BUMPERS.map((b) => ({ ...b, flash: 0, cooldown: 0 }));
}

export function createStandups(): Standup[] {
  return STANDUPS.map((t) => ({ ...t, lit: false, flash: 0 }));
}

export function createTargets(): DropTarget[] {
  return DROP_TARGETS.map((t) => ({ ...t, down: false, flash: 0 }));
}

export function createLanes(): RolloverLane[] {
  return LANES.map((l) => ({ ...l, lit: false, flash: 0, cooldown: 0 }));
}

/** 켜진 레인 불을 플리퍼 쪽으로 한 칸 옮긴다 (다 켜졌으면 그대로) */
export function shiftLanes(e: PinballEngine, side: 'left' | 'right'): void {
  const lit = e.lanes.map((l) => l.lit);
  if (lit.every(Boolean) || !lit.some(Boolean)) return;
  const n = lit.length;
  for (let i = 0; i < n; i++) e.lanes[i].lit = side === 'left' ? lit[(i + 1) % n] : lit[(i + n - 1) % n];
}

export function collideBumper(e: PinballEngine, ball: Ball, b: Bumper, index: number): void {
  const dx = ball.x - b.x;
  const dy = ball.y - b.y;
  const dist = Math.hypot(dx, dy);
  const minDist = BALL_R + b.r;
  if (dist >= minDist || dist < 1e-6) return;
  const nx = dx / dist;
  const ny = dy / dist;
  ball.x = b.x + nx * minDist;
  ball.y = b.y + ny * minDist;
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    ball.vx -= 2 * vn * nx;
    ball.vy -= 2 * vn * ny;
  }
  // 범퍼가 공을 바깥으로 세게 차 낸다
  const out = ball.vx * nx + ball.vy * ny;
  const kick = Math.max(0, b.kick - out);
  ball.vx += nx * kick;
  ball.vy += ny * kick;
  if (b.cooldown <= 0) {
    b.cooldown = 0.08;
    b.flash = 1;
    const points = award(e, b.attic ? POINTS.atticBumper : POINTS.bumper);
    e.events.push({ type: 'bumper', x: b.x, y: b.y, points, index });
    hitCombo(e, b.x, b.y);
  }
}

export function collideSling(e: PinballEngine, ball: Ball, s: Sling): void {
  collideCapsule(ball, s.top.x, s.top.y, s.corner.x, s.corner.y, WALL_R, 0.3);
  collideCapsule(ball, s.corner.x, s.corner.y, s.tip.x, s.tip.y, WALL_R, 0.3);
  const c = collideCapsule(ball, s.tip.x, s.tip.y, s.top.x, s.top.y, WALL_R, 0.5);
  // 차는 면 쪽에서 세게 부딪혔을 때만 찬다 (모서리 뒤쪽이나 굴러 내려오는 공은 제외)
  if (!c || c.impact < SLING_TRIGGER || s.cooldown > 0 || c.nx * s.nx + c.ny * s.ny < 0.5) return;
  const vt = ball.vx * -s.ny + ball.vy * s.nx;
  ball.vx = s.nx * SLING_KICK + -s.ny * vt * 0.5;
  ball.vy = s.ny * SLING_KICK + s.nx * vt * 0.5;
  s.cooldown = 0.12;
  s.flash = 1;
  const points = award(e, s.kicker ? POINTS.kicker : POINTS.sling);
  e.events.push({ type: 'sling', x: ball.x, y: ball.y, points, nx: s.nx, ny: s.ny });
  hitCombo(e, ball.x, ball.y);
}

export function collideTarget(e: PinballEngine, ball: Ball, t: DropTarget): void {
  if (t.down) return;
  const c = collideCapsule(ball, t.x, t.y1, t.x, t.y2, TARGET_R, 0.35);
  if (!c || c.impact < TARGET_TRIGGER) return;
  t.down = true;
  t.flash = 1;
  const points = award(e, POINTS.target);
  e.events.push({ type: 'target', x: t.x, y: (t.y1 + t.y2) / 2, points });
  hitCombo(e, t.x, (t.y1 + t.y2) / 2);
  if (e.targets.every((x) => x.down)) {
    const bank = award(e, POINTS.bank);
    e.lockLit = true;
    e.bankReset = 1.2;
    e.events.push({ type: 'bank', points: bank });
  }
}

export function collideStandup(e: PinballEngine, ball: Ball, t: Standup): void {
  const c = collideCapsule(ball, t.x, t.y1, t.x, t.y2, TARGET_R, 0.35);
  // 켜진 타깃은 튕기기만 한다
  if (!c || c.impact < TARGET_TRIGGER || t.lit) return;
  t.lit = true;
  t.flash = 1;
  const y = (t.y1 + t.y2) / 2;
  const points = award(e, POINTS.standup);
  e.events.push({ type: 'standup', x: t.x, y, points });
  hitCombo(e, t.x, y);
  if (e.standups.every((x) => x.lit)) {
    const bank = award(e, POINTS.standupBank);
    const relit = !e.kickbackLit;
    e.kickbackLit = true;
    e.standupReset = 1.0;
    e.events.push({ type: 'standupBank', points: bank, relit });
  }
}

export function checkLanes(e: PinballEngine, ball: Ball): void {
  for (const l of e.lanes) {
    if (l.cooldown > 0 || Math.abs(ball.x - l.x) > 14 || Math.abs(ball.y - l.y) > 16) continue;
    l.cooldown = 0.5;
    l.flash = 1;
    const wasLit = l.lit;
    l.lit = true;
    const points = award(e, POINTS.rollover);
    e.events.push({ type: 'rollover', x: l.x, y: l.y, points });
    hitCombo(e, l.x, l.y);
    if (!wasLit && e.lanes.every((x) => x.lit) && e.lanesReset <= 0) {
      e.multiplier = Math.min(MAX_MULTIPLIER, e.multiplier + 1);
      const bonus = award(e, POINTS.lanes);
      e.lanesReset = 1.0;
      for (const x of e.lanes) x.flash = 1;
      e.events.push({ type: 'lanes', multiplier: e.multiplier, points: bonus });
    }
  }
}

/** 공이 스피너 선을 지나갔으면 속도에 따라 몇 바퀴 돌린다 */
export function checkSpinner(e: PinballEngine, ball: Ball, prevY: number): void {
  if ((prevY - SPINNER.y) * (ball.y - SPINNER.y) >= 0 || Math.abs(ball.x - SPINNER.x) > SPINNER.half) return;
  const spins = Math.max(1, Math.min(SPINNER_MAX_SPINS, Math.round(Math.abs(ball.vy) / SPINNER_SPEED_PER_SPIN)));
  e.spinner.pending += spins;
  e.spinner.speed = Math.sign(ball.vy || 1) * (8 + spins * 4);
}

/** 스피너가 도는 동안 한 바퀴에 한 번씩 점수를 준다 */
export function updateSpinner(e: PinballEngine, frame: number): void {
  const sp = e.spinner;
  sp.flash = Math.max(0, sp.flash - frame * 6);
  sp.angle += sp.speed * frame;
  if (sp.pending <= 0) {
    // 다 돌았으면 천천히 멈춘다
    sp.speed *= Math.max(0, 1 - frame * 4);
    return;
  }
  e.spinnerTick -= frame;
  while (e.spinnerTick <= 0 && sp.pending > 0) {
    e.spinnerTick += SPINNER_TICK;
    sp.pending -= 1;
    sp.flash = 1;
    const points = award(e, POINTS.spinner);
    e.events.push({ type: 'spinner', x: SPINNER.x, y: SPINNER.y, points });
  }
  if (sp.pending <= 0) e.spinnerTick = 0;
}

/** 왼쪽 바깥 길 바닥에 닿은 공: 킥백이 켜져 있으면 살려서 판 안으로 올려 보낸다 */
export function checkKickback(e: PinballEngine, ball: Ball): void {
  if (!e.kickbackLit || !inZone(ball, KICKBACK.sensor)) return;
  e.kickbackLit = false;
  ball.ride = { track: 'kick', s: 0, v: KICKBACK.ride.startSpeed };
  e.events.push({ type: 'kickback', x: ball.x, y: ball.y });
}
