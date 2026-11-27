import { BALL_SAVE_TIME } from '../rules.ts';
import type { PinballEngine } from './index.ts';

/**
 * 핀볼 엔진: 공 살리기와 공 잃기 — 살리기 시간을 켜고, 마지막 공이 빠지면 살려 주거나 남은 공을 줄인다.
 * PinballEngine(index.ts)이 부르는 함수들이다. 식·상수·처리 순서는 예전 engine.ts 그대로다.
 */

/** 공 살리기를 켠다. 시간은 공이 아래쪽 길에 내려올 때까지 멈춰 있다 */
export function armBallSave(e: PinballEngine): void {
  e.saveTimer = BALL_SAVE_TIME;
  e.saveCounting = false;
}

/** 판 위의 마지막 공이 빠졌을 때 (x는 공이 나간 가로 위치) */
export function loseBall(e: PinballEngine, x: number): void {
  if (e.saveTimer > 0 && !e.saveUsed) {
    e.saveUsed = true;
    e.saveTimer = 0;
    e.plungerLoaded = true;
    e.events.push({ type: 'ballSaved' });
    return;
  }
  e.ballsLeft -= 1;
  e.multiplier = 1;
  e.saveUsed = false;
  e.saveTimer = 0;
  e.comboTimer = 0;
  for (const l of e.lanes) l.lit = false;
  if (e.ballsLeft <= 0) {
    e.ballsLeft = 0;
    e.over = true;
    e.events.push({ type: 'drain', ballsLeft: 0, x });
    e.events.push({ type: 'gameOver' });
    return;
  }
  e.plungerLoaded = true;
  e.charging = false;
  e.charge = 0;
  e.gateClosed = false;
  e.kickbackLit = true;
  e.events.push({ type: 'drain', ballsLeft: e.ballsLeft, x });
}
