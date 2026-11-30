import { ATTIC_MAX_STAY, BALL_R } from '../rules.ts';
import { ATTIC_EXIT_GATE, ATTIC_MOUTH_GATE, BONUS_CHUTE, CHARGE_TIME, FLIPPER_Y, GATE, KICKBACK, LANE_X, launchSpeed, LOCK_CHUTE, LOWER_LANES_Y, PLUNGER_Y, PULL_DISTANCE, RAIL, RAMP, REST_X, REST_Y, type RideDef, TABLE_H, WALL_R, WALLS } from '../table.ts';
import { trackAt } from '../path.ts';
import type { PinballEngine } from './index.ts';
import { type Ball, makeBall, type Ride } from './types.ts';
import { collideBalls, collideCapsule } from './collide.ts';
import { FLIPPER_R, flipperTip, updateFlippers } from './flippers.ts';
import { checkKickback, checkLanes, checkSpinner, collideBumper, collideSling, collideStandup, collideTarget, updateSpinner } from './devices.ts';
import { checkSaucers, SAUCER_COOLDOWN } from './saucers.ts';
import { collideAtticTarget, leaveAttic, updateLevel } from './attic.ts';
import { pickCoins, updateCoinSpawns } from './scoring.ts';
import { loseBall } from './save.ts';

/**
 * 핀볼 엔진: 물리 한 걸음 — 960분의 1초 고정 간격으로 나눠 계산하고, 공을 움직여 부딪히게 하고, 시간이 가는 것들을 줄인다.
 * PinballEngine(index.ts)이 부르는 함수들이다. 식·상수·처리 순서는 예전 engine.ts 그대로다.
 */

const GRAVITY = 900;

/** 속도 상한 — 한 번 계산할 때 1.8쯤 움직여서 벽(공 반지름 9 + 벽 2)을 뚫지 못한다 */
const MAX_SPEED = 1700;

/**
 * 물리를 한 번 계산하는 간격(초) — 960분의 1초. 화면이 초당 몇 번 그려지든 늘 이 간격으로 계산한다.
 * 프레임 시간을 그대로 나눠 쓰면 주사율이 다른 폰마다 플리퍼로 친 공의 세기와 각도가 달라진다.
 */
const PHYSICS_STEP = 1 / 120 / 8;

/** 한 프레임에 계산하는 시간의 상한 — 화면이 오래 멈췄다 돌아와도 공이 한꺼번에 멀리 가지 않는다 */
const MAX_FRAME = 1 / 30;

/** 정해진 길 — 길 위의 공은 물리 계산을 하지 않는다 */
const RIDES: Record<Ride['track'], RideDef> = {
  kick: KICKBACK.ride,
  chute: BONUS_CHUTE,
  lockChute: LOCK_CHUTE,
  rail: RAIL.ride,
};

/** dt초만큼 판을 움직인다 (PinballEngine.step) */
export function step(e: PinballEngine, dt: number): void {
  if (e.over) return;
  const frame = dt > 0 ? Math.min(dt, MAX_FRAME) : 0;
  const h = PHYSICS_STEP;
  e.time += frame;
  // 계산 간격으로 나누고 남은 시간은 다음 프레임으로 넘긴다 (90Hz면 10번, 11번을 번갈아 계산한다).
  // 나눗셈 오차로 한 번이 빠지지 않게 아주 조금 보탠다 (60Hz면 정확히 16번)
  e.owed += frame;
  const steps = Math.floor(e.owed / PHYSICS_STEP + 1e-6);
  e.owed = Math.max(0, e.owed - steps * PHYSICS_STEP);

  for (let i = 0; i < steps; i++) {
    updateFlippers(e, h);
    for (const ball of e.balls) {
      if (ball.held > 0) continue;
      if (ball.ride) advanceRide(e, ball, h);
      else integrateBall(e, ball, h);
    }
    collideBalls(e);
  }

  if (e.plungerLoaded && e.charging) e.charge = Math.min(1, e.charge + frame / CHARGE_TIME);

  updateTimers(e, frame);
  for (const c of e.coins) c.age += frame;
  updateCoinSpawns(e, frame);
  checkBalls(e, frame);

  const multi = e.isMultiball;
  if (e.wasMultiball && !multi) e.events.push({ type: 'multiballEnd' });
  e.wasMultiball = multi;
}

/** 발사대 위치에서 공 하나를 위로 쏜다 */
export function spawnLaunchedBall(e: PinballEngine, power: number, auto: boolean): void {
  e.gateClosed = false;
  e.balls.push(makeBall({ id: e.nextBallId++, x: REST_X, y: REST_Y + power * PULL_DISTANCE, vy: -launchSpeed(power) }));
  e.events.push({ type: 'launch', power, auto });
}

export function updateTimers(e: PinballEngine, frame: number): void {
  for (const b of e.bumpers) {
    b.flash = Math.max(0, b.flash - frame * 4);
    b.cooldown = Math.max(0, b.cooldown - frame);
  }
  for (const s of e.slings) {
    s.flash = Math.max(0, s.flash - frame * 5);
    s.cooldown = Math.max(0, s.cooldown - frame);
  }
  for (const t of e.targets) t.flash = Math.max(0, t.flash - frame * 3);
  for (const t of e.standups) t.flash = Math.max(0, t.flash - frame * 3);
  for (const t of e.atticTargets) t.flash = Math.max(0, t.flash - frame * 3);
  if (e.rampComboLeft > 0) {
    e.rampComboLeft -= frame;
    if (e.rampComboLeft <= 0) {
      e.rampComboLeft = 0;
      e.rampCombo = 0;
    }
  }
  if (e.atticReset > 0) {
    e.atticReset -= frame;
    if (e.atticReset <= 0) for (const t of e.atticTargets) t.lit = false;
  }
  for (const l of e.lanes) {
    l.flash = Math.max(0, l.flash - frame * 2);
    l.cooldown = Math.max(0, l.cooldown - frame);
  }
  for (const sc of Object.values(e.saucers)) {
    sc.flash = Math.max(0, sc.flash - frame * 1.5);
    sc.cooldown = Math.max(0, sc.cooldown - frame);
  }
  updateSpinner(e, frame);
  e.comboTimer = Math.max(0, e.comboTimer - frame);
  // 공 살리기 시간은 공이 아래쪽 길에 처음 내려온 뒤부터 간다 (발사 레인 안의 공은 세지 않는다)
  if (!e.saveCounting && e.balls.some((b) => b.held <= 0 && !b.ride && b.x < LANE_X && b.y > LOWER_LANES_Y)) e.saveCounting = true;
  if (e.saveCounting) e.saveTimer = Math.max(0, e.saveTimer - frame);

  if (e.bankReset > 0) {
    e.bankReset -= frame;
    if (e.bankReset <= 0) for (const t of e.targets) t.down = false;
  }
  if (e.standupReset > 0) {
    e.standupReset -= frame;
    if (e.standupReset <= 0) for (const t of e.standups) t.lit = false;
  }
  if (e.lanesReset > 0) {
    e.lanesReset -= frame;
    if (e.lanesReset <= 0) for (const l of e.lanes) l.lit = false;
  }
  if (e.pendingLaunch > 0) {
    e.pendingLaunch -= frame;
    if (e.pendingLaunch <= 0) {
      e.pendingLaunch = 0;
      spawnLaunchedBall(e, 1, true);
    }
  }
  // 구멍에 붙잡힌 공을 뱉는다
  for (const ball of e.balls) {
    if (ball.held <= 0) continue;
    ball.held -= frame;
    if (ball.held <= 0) {
      ball.held = 0;
      const from = ball.heldBy ?? 'lock';
      ball.heldBy = null;
      if (from === 'bonus') {
        // 미끄럼길로 왼쪽 안쪽 길까지 내려 준다
        ball.ride = { track: 'chute', s: 0, v: BONUS_CHUTE.startSpeed };
      } else if (from === 'attic') {
        // 다락 안쪽(왼쪽 아래 범퍼 쪽)으로 내보낸다
        ball.vx = -260 - e.random() * 80;
        ball.vy = 80 + e.random() * 60;
      } else {
        // 미끄럼길로 오른쪽 안쪽 길까지 내려 준다
        ball.ride = { track: 'lockChute', s: 0, v: LOCK_CHUTE.startSpeed };
      }
      e.saucers[from].cooldown = SAUCER_COOLDOWN;
    }
  }
}

export function integrateBall(e: PinballEngine, ball: Ball, h: number): void {
  // 램프 위에서는 오르막이라 더 세게 아래로 당겨진다
  ball.vy += (GRAVITY + (ball.onRamp ? RAMP.pull : 0)) * h;
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > MAX_SPEED) {
    ball.vx = (ball.vx / speed) * MAX_SPEED;
    ball.vy = (ball.vy / speed) * MAX_SPEED;
  }
  const prevY = ball.y;
  ball.x += ball.vx * h;
  ball.y += ball.vy * h;
  checkSpinner(e, ball, prevY);

  for (const w of WALLS) {
    if (w.oneWay && ball.vy < 0) continue;
    collideCapsule(ball, w.ax, w.ay, w.bx, w.by, WALL_R, w.bounce);
  }
  if (e.gateClosed) collideCapsule(ball, GATE.ax, GATE.ay, GATE.bx, GATE.by, WALL_R, GATE.bounce);
  // 다락의 입구는 2층 공에게, 출구는 1층 공에게 벽이다
  const gate = ball.level === 1 ? ATTIC_MOUTH_GATE : ATTIC_EXIT_GATE;
  collideCapsule(ball, gate.ax, gate.ay, gate.bx, gate.by, WALL_R, gate.bounce);
  if (!e.gateClosed && ball.x < LANE_X - BALL_R - 4 && ball.y < 300) e.gateClosed = true;

  for (const s of e.slings) collideSling(e, ball, s);
  for (const t of e.targets) collideTarget(e, ball, t);
  for (const t of e.standups) collideStandup(e, ball, t);
  for (const t of e.atticTargets) collideAtticTarget(e, ball, t);

  for (const f of e.flippers) {
    const tip = flipperTip(f);
    collideCapsule(ball, f.px, f.py, tip.x, tip.y, FLIPPER_R, 0.25, (cx, cy) => [-f.angVel * (cy - f.py), f.angVel * (cx - f.px)]);
  }

  e.bumpers.forEach((b, i) => collideBumper(e, ball, b, i));
  checkKickback(e, ball);
  checkLanes(e, ball);
  checkSaucers(e, ball);
  updateLevel(e, ball);

  pickCoins(e, ball);
}

/** 정해진 길 위의 공을 길 따라 옮긴다. 끝에 닿으면 놓아준다 */
export function advanceRide(e: PinballEngine, ball: Ball, h: number): void {
  const ride = ball.ride;
  if (!ride) return;
  const def = RIDES[ride.track];
  const here = trackAt(def.track, ride.s);
  ride.v = Math.max(def.minSpeed, Math.min(def.maxSpeed, ride.v + def.accel * here.ty * h));
  let s = ride.s + ride.v * h;
  // 같은 길의 앞 공을 지나치지 않는다
  for (const other of e.balls) {
    if (other !== ball && other.ride && other.ride.track === ride.track && other.ride.s > ride.s) s = Math.min(s, other.ride.s - 2 * BALL_R);
  }
  ride.s = Math.max(ride.s, s);
  const at = trackAt(def.track, ride.s);
  ball.x = at.x;
  ball.y = at.y;
  ball.vx = at.tx * ride.v;
  ball.vy = at.ty * ride.v;
  if (ride.s >= def.track.length) {
    ball.ride = null;
    ball.vx = def.release.vx;
    ball.vy = def.release.vy;
    if (ride.track === 'rail') {
      ball.level = 0;
      e.events.push({ type: 'railEnd', x: ball.x, y: ball.y });
    }
  }
}

export function checkBalls(e: PinballEngine, frame: number): void {
  const holding = e.flippers.some((f) => f.pressed);
  for (let i = e.balls.length - 1; i >= 0; i--) {
    const ball = e.balls[i];
    if (ball.held > 0 || ball.ride) continue;

    // 발사가 약해 레인으로 다시 떨어진 공은 잃지 않는다
    if (!e.gateClosed && ball.x > LANE_X && ball.y > PLUNGER_Y - 40 && Math.abs(ball.vy) < 40) {
      e.balls.splice(i, 1);
      if (e.balls.length === 0 && e.pendingLaunch <= 0) {
        e.plungerLoaded = true;
        e.charging = false;
        e.charge = 0;
      } else {
        // 멀티볼 중에는 다시 쏴 준다 (손가락이 발사대를 붙잡지 않게)
        e.pendingLaunch = Math.max(e.pendingLaunch, 0.3);
      }
      continue;
    }

    if (ball.y > TABLE_H + 30) {
      e.balls.splice(i, 1);
      if (e.balls.length === 0 && e.pendingLaunch <= 0) loseBall(e, ball.x);
      continue;
    }

    // 2층에 너무 오래 머문 공은 출구 바로 아래로 내보낸다
    if (ball.level === 1) {
      ball.atticTime += frame;
      if (ball.atticTime > ATTIC_MAX_STAY) leaveAttic(e, ball);
    }

    // 공이 어딘가에 끼어 멈추면 살짝 튕겨 준다 (플리퍼로 공을 잡아 둔 상태는 제외)
    const speed = Math.hypot(ball.vx, ball.vy);
    // 올린 플리퍼 위에 받쳐 둔 공만 봐준다. 플리퍼에서 먼 곳에 멈춘 공은 누르고 있어도 튕겨 준다
    const cradled = holding && ball.y > FLIPPER_Y - 60;
    ball.slow = speed < 15 && !cradled ? ball.slow + frame : 0;
    if (ball.slow > 2.5) {
      ball.slow = 0;
      e.events.push({ type: 'nudge', x: ball.x, y: ball.y });
      ball.vy = -420;
      ball.vx = (e.random() - 0.5) * 300;
    }
  }
}
