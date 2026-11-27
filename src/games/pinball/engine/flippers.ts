import { FLIPPERS } from '../table.ts';
import type { PinballEngine } from './index.ts';
import type { Flipper } from './types.ts';

/**
 * 핀볼 엔진: 플리퍼 — 만들기, 끝 위치, 누른 쪽으로 돌리기.
 * PinballEngine(index.ts)이 부르는 함수들이다. 식·상수·처리 순서는 예전 engine.ts 그대로다.
 */

export const FLIPPER_R = 7;

export function createFlippers(): Flipper[] {
  return FLIPPERS.map((f) => ({ ...f, angle: f.rest, angVel: 0, pressed: false }));
}

export function flipperTip(f: Flipper): { x: number; y: number } {
  return { x: f.px + Math.cos(f.angle) * f.len, y: f.py + Math.sin(f.angle) * f.len };
}

export function updateFlippers(e: PinballEngine, h: number): void {
  for (const f of e.flippers) {
    const target = f.pressed ? f.up : f.rest;
    const speed = f.pressed ? 24 : 12;
    const prev = f.angle;
    const diff = target - f.angle;
    const stepMax = speed * h;
    f.angle = Math.abs(diff) <= stepMax ? target : f.angle + Math.sign(diff) * stepMax;
    f.angVel = (f.angle - prev) / h;
  }
}
