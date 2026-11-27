import { BALL_R, COIN_PICKUP_VALUE, COIN_SPAWN_INTERVAL, MAX_COINS_ON_TABLE, MAX_COINS_PER_RUN, MAX_SCORE, MILESTONES, POINTS } from '../rules.ts';
import { COIN_ZONES, SAUCERS } from '../table.ts';
import type { PinballEngine } from './index.ts';
import type { Ball } from './types.ts';

/**
 * 핀볼 엔진: 점수와 코인 — 배율을 곱한 점수와 점수 구간 보너스, 콤보, 판 위 동전(나오기·줍기)과 한 판 코인 상한.
 * PinballEngine(index.ts)이 부르는 함수들이다. 식·상수·처리 순서는 예전 engine.ts 그대로다.
 */

const COMBO_WINDOW = 1.2;

const COMBO_STEP = 5;

/** 기본 점수에 배율을 곱해 더하고, 실제로 더한 점수를 돌려준다 */
export function award(e: PinballEngine, base: number): number {
  const points = Math.min(base * e.multiplier * (e.isMultiball ? 2 : 1), MAX_SCORE - e.score);
  e.score += points;
  while (e.milestoneIndex < MILESTONES.length && e.score >= MILESTONES[e.milestoneIndex].score) {
    const m = MILESTONES[e.milestoneIndex];
    const coins = Math.min(m.coins, MAX_COINS_PER_RUN - e.coinsEarned);
    e.coinsEarned += coins;
    e.events.push({ type: 'milestone', score: m.score, coins });
    e.milestoneIndex++;
  }
  return points;
}

/** 짧은 간격으로 계속 맞히면 콤보가 쌓이고 COMBO_STEP번마다 보너스 */
export function hitCombo(e: PinballEngine, x: number, y: number): void {
  e.comboCount = e.comboTimer > 0 ? e.comboCount + 1 : 1;
  e.comboTimer = COMBO_WINDOW;
  if (e.comboCount % COMBO_STEP === 0) {
    const points = award(e, e.comboCount * POINTS.comboPerHit);
    e.events.push({ type: 'combo', count: e.comboCount, points, x, y });
  }
}

/** 공이 닿은 판 위 동전을 줍는다 — 코인(공 능력의 소수점은 모아 둔다)과 점수 */
export function pickCoins(e: PinballEngine, ball: Ball): void {
  for (let i = e.coins.length - 1; i >= 0; i--) {
    const c = e.coins[i];
    if (Math.hypot(ball.x - c.x, ball.y - c.y) < BALL_R + c.r + 2) {
      e.coins.splice(i, 1);
      e.coinCarry += COIN_PICKUP_VALUE * e.coinValue;
      const bonus = Math.floor(e.coinCarry);
      e.coinCarry -= bonus;
      const coins = Math.min(COIN_PICKUP_VALUE + bonus, MAX_COINS_PER_RUN - e.coinsEarned);
      e.coinsEarned += coins;
      const points = award(e, POINTS.coin);
      e.events.push({ type: 'coin', x: c.x, y: c.y, coins, points });
    }
  }
}

export function updateCoinSpawns(e: PinballEngine, frame: number): void {
  e.coinTimer -= frame;
  if (e.coinTimer > 0 || e.coins.length >= MAX_COINS_ON_TABLE) return;
  e.coinTimer = COIN_SPAWN_INTERVAL / (1 + e.coinSpawn);
  const area = COIN_ZONES.reduce((sum, z) => sum + z.w * z.h, 0);
  for (let tries = 0; tries < 30; tries++) {
    // 넓이에 비례해 구역 하나를 고르고 그 안의 한 점을 잡는다
    let pick = e.random() * area;
    const zone = COIN_ZONES.find((z) => (pick -= z.w * z.h) < 0) ?? COIN_ZONES[0];
    const x = zone.x + e.random() * zone.w;
    const y = zone.y + e.random() * zone.h;
    const clearOfBumpers = e.bumpers.every((b) => Math.hypot(b.x - x, b.y - y) > b.r + 30);
    const clearOfSaucer = Object.values(SAUCERS).every((sc) => Math.hypot(sc.x - x, sc.y - y) > 40);
    const clearOfCoins = e.coins.every((c) => Math.hypot(c.x - x, c.y - y) > 50);
    if (clearOfBumpers && clearOfSaucer && clearOfCoins) {
      e.coins.push({ id: e.nextCoinId++, x, y, r: 10, age: 0 });
      return;
    }
  }
}
