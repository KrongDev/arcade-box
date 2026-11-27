import { BALL_R } from '../rules.ts';
import type { PinballEngine } from './index.ts';
import type { Ball } from './types.ts';

/**
 * 핀볼 엔진: 벽·선분·원 충돌 — 공과 캡슐(두께가 있는 선분)의 충돌, 공끼리의 충돌.
 * PinballEngine(index.ts)이 부르는 함수들이다. 식·상수·처리 순서는 예전 engine.ts 그대로다.
 */

/**
 * 이보다 약하게 닿는 것은 부딪힌 게 아니라 면에 얹혀 있는 것으로 본다.
 * 얹힌 공이 한 번 계산하는 동안 중력으로 면 쪽으로 얻는 속도는 많아야 1.6쯤이다 (램프 위).
 */
const RESTING_IMPACT = 12;

export interface Contact {
  /** 부딪힐 때 면을 향하던 속도 (0 이상) */
  impact: number;
  nx: number;
  ny: number;
}

/**
 * 공과 캡슐(두께가 있는 선분)의 충돌. 표면 속도(svx, svy)는 움직이는 플리퍼용.
 * 닿았으면 충돌 정보를, 아니면 null을 돌려준다.
 */
export function collideCapsule(
  ball: Ball,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number,
  bounce: number,
  surfaceVel?: (cx: number, cy: number) => [number, number],
): Contact | null {
  const abx = bx - ax;
  const aby = by - ay;
  const len2 = abx * abx + aby * aby;
  let t = len2 > 0 ? ((ball.x - ax) * abx + (ball.y - ay) * aby) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dx = ball.x - cx;
  const dy = ball.y - cy;
  const dist = Math.hypot(dx, dy);
  const minDist = BALL_R + radius;
  if (dist >= minDist) return null;

  let nx: number;
  let ny: number;
  if (dist < 1e-6) {
    const l = Math.sqrt(len2) || 1;
    nx = -aby / l;
    ny = abx / l;
  } else {
    nx = dx / dist;
    ny = dy / dist;
  }
  ball.x = cx + nx * minDist;
  ball.y = cy + ny * minDist;

  const [svx, svy] = surfaceVel ? surfaceVel(cx, cy) : [0, 0];
  const rvx = ball.vx - svx;
  const rvy = ball.vy - svy;
  const vn = rvx * nx + rvy * ny;
  if (vn < 0) {
    const tx = -ny;
    const ty = nx;
    const vt = rvx * tx + rvy * ty;
    const newVn = -vn * bounce;
    // 세게 부딪히면 면을 따라가는 속도를 조금 잃는다. 면에 얹혀 미끄러질 때는 잃지 않는다 —
    // 닿아 있는 동안 계속 깎으면 경사면에서 공이 빨라지지 못하고 일정한 속도로 기어 내려온다 (그 속도도 프레임 간격에 따라 달라진다)
    const newVt = -vn > RESTING_IMPACT ? vt * 0.99 : vt;
    ball.vx = svx + nx * newVn + tx * newVt;
    ball.vy = svy + ny * newVn + ty * newVt;
  }
  return { impact: Math.max(0, -vn), nx, ny };
}

/** 공끼리 부딪힘 (멀티볼) — 같은 무게의 탄성 충돌 */
export function collideBalls(e: PinballEngine): void {
  const balls = e.balls;
  for (let i = 0; i < balls.length; i++) {
    for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i];
      const b = balls[j];
      if (a.held > 0 || b.held > 0 || a.ride || b.ride) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= BALL_R * 2 || dist < 1e-6) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = (BALL_R * 2 - dist) / 2;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const impulse = rel * 0.95;
        a.vx += nx * impulse;
        a.vy += ny * impulse;
        b.vx -= nx * impulse;
        b.vy -= ny * impulse;
      }
    }
  }
}
