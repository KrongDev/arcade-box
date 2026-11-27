import { BONUS_COINS, BONUS_ORDER, MAX_COINS_PER_RUN, POINTS } from '../rules.ts';
import { type SaucerId, SAUCERS } from '../table.ts';
import type { PinballEngine } from './index.ts';
import type { Ball } from './types.ts';
// 보너스 구멍의 지역 변수 award(보상 종류)와 이름이 겹쳐서 다른 이름으로 가져온다
import { award as addPoints, hitCombo } from './scoring.ts';
import { armBallSave } from './save.ts';

/**
 * 핀볼 엔진: 구멍 — 잠금 구멍(멀티볼·잭팟), 보너스 구멍(차례대로 보상), 2층 구멍(다락 잭팟).
 * PinballEngine(index.ts)이 부르는 함수들이다. 식·상수·처리 순서는 예전 engine.ts 그대로다.
 */

const SAUCER_HOLD = 0.9;

const SAUCER_LOCK_HOLD = 1.6;

/** 구멍이 공을 뱉은 뒤 다시 붙잡기까지 */
export const SAUCER_COOLDOWN = 0.5;

/** 구멍 가까이 온 공을 붙잡는다. 구멍마다 한 번에 공 하나 */
export function checkSaucers(e: PinballEngine, ball: Ball): void {
  for (const id of Object.keys(SAUCERS) as SaucerId[]) {
    const def = SAUCERS[id];
    if (e.saucers[id].cooldown > 0 || e.balls.some((b) => b.heldBy === id)) continue;
    if (Math.hypot(ball.x - def.x, ball.y - def.y) > def.catchR) continue;
    ball.x = def.x;
    ball.y = def.y;
    ball.vx = 0;
    ball.vy = 0;
    ball.heldBy = id;
    ball.held = SAUCER_HOLD;
    e.saucers[id].flash = 1;
    if (id === 'lock') enterLock(e, ball);
    else if (id === 'bonus') enterBonus(e);
    else enterAtticHole(e);
    hitCombo(e, def.x, def.y);
    return;
  }
}

export function enterLock(e: PinballEngine, ball: Ball): void {
  const { x, y } = SAUCERS.lock;
  if (e.lockLit && !e.isMultiball) {
    // 멀티볼: 이 공을 붙잡아 두는 동안 발사대에서 공 하나를 더 쏜다
    e.lockLit = false;
    ball.held = SAUCER_LOCK_HOLD;
    e.pendingLaunch = 0.5;
    const points = addPoints(e, POINTS.saucer);
    e.events.push({ type: 'saucer', x, y, points, jackpot: false });
    e.events.push({ type: 'multiball' });
  } else {
    const jackpot = e.isMultiball;
    const points = addPoints(e, jackpot ? POINTS.jackpot : POINTS.saucer);
    e.events.push({ type: 'saucer', x, y, points, jackpot });
  }
}

/** 보너스 구멍: 차례대로 다음 보상을 준다 */
export function enterBonus(e: PinballEngine): void {
  const { x, y } = SAUCERS.bonus;
  const award = BONUS_ORDER[e.bonusIndex % BONUS_ORDER.length];
  e.bonusIndex = (e.bonusIndex + 1) % BONUS_ORDER.length;
  let points = 0;
  let coins = 0;
  if (award === 'small') points = addPoints(e, POINTS.bonusSmall);
  else if (award === 'big') points = addPoints(e, POINTS.bonusBig);
  else if (award === 'coins') {
    coins = Math.min(BONUS_COINS, MAX_COINS_PER_RUN - e.coinsEarned);
    e.coinsEarned += coins;
  } else if (award === 'save') {
    e.saveUsed = false;
    armBallSave(e);
  } else e.lockLit = true;
  e.events.push({ type: 'bonus', x, y, award, points, coins });
}

/** 2층 구멍: 잭팟 불이 켜져 있으면 다락 잭팟 */
export function enterAtticHole(e: PinballEngine): void {
  const { x, y } = SAUCERS.attic;
  const jackpot = e.jackpotLit;
  e.jackpotLit = false;
  const points = addPoints(e, jackpot ? POINTS.atticJackpot : POINTS.atticHole);
  e.events.push({ type: 'atticHole', x, y, points, jackpot });
}
