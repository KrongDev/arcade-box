import type { BonusAward } from '../rules.ts';
import type { Point, SaucerId } from '../table.ts';

/**
 * 핀볼 엔진의 타입 — 판 위 장치의 상태, 공, 엔진이 남기는 사건.
 */

export interface Bumper {
  x: number;
  y: number;
  r: number;
  /** 공을 차 내는 힘 */
  kick: number;
  /** 2층 다락의 범퍼 */
  attic?: boolean;
  flash: number;
  cooldown: number;
}

export interface Sling {
  side: 'left' | 'right';
  /** 세 꼭짓점: top–corner, corner–tip은 그냥 벽이고 tip–top 면이 공을 차는 면이다 */
  top: Point;
  corner: Point;
  tip: Point;
  /** 차는 면이 판 안쪽을 보는 방향 */
  nx: number;
  ny: number;
  /** 2층 다락의 자동 키커 */
  kicker?: boolean;
  flash: number;
  cooldown: number;
}

export interface DropTarget {
  x: number;
  y1: number;
  y2: number;
  down: boolean;
  flash: number;
}

/** 2층 타깃 — 다락 위쪽의 가로 막대. 쓰러지지 않고 불만 켜진다 */
export interface AtticTarget {
  x1: number;
  x2: number;
  y: number;
  lit: boolean;
  flash: number;
}

/** 오른쪽 타깃 — 쓰러지지 않고 불만 켜진다 */
export interface Standup {
  x: number;
  y1: number;
  y2: number;
  lit: boolean;
  flash: number;
}

export interface RolloverLane {
  x: number;
  y: number;
  lit: boolean;
  flash: number;
  cooldown: number;
}

export interface CoinPickup {
  id: number;
  x: number;
  y: number;
  r: number;
  age: number;
}

export interface Flipper {
  side: 'left' | 'right';
  px: number;
  py: number;
  len: number;
  rest: number;
  up: number;
  angle: number;
  angVel: number;
  pressed: boolean;
}

export interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 구멍에 붙잡혀 있는 남은 시간 (0이면 자유)과 붙잡은 구멍 */
  held: number;
  heldBy: SaucerId | null;
  slow: number;
  /** 0 = 1층, 1 = 2층 다락 (다락 안에 있으면 1) */
  level: 0 | 1;
  /** 램프 난간 사이에 있는지 — 램프를 올라와서 다락에 들어간 것인지 알려고 적어 둔다 */
  onRamp: boolean;
  /** 2층에 머문 시간 */
  atticTime: number;
  /** 정해진 길(레일·킥백·구멍의 미끄럼길)을 타는 중이면 그 길과 지나온 거리·속도. 타는 동안에는 아무것과도 부딪히지 않는다 */
  ride: Ride | null;
}

export interface Ride {
  track: 'kick' | 'rail' | 'chute' | 'lockChute';
  s: number;
  v: number;
}

/** 공 하나를 만든다 (안 준 값은 멈춘 상태) */
export function makeBall(init: Partial<Ball> & { x: number; y: number }): Ball {
  return { id: 0, vx: 0, vy: 0, held: 0, heldBy: null, slow: 0, level: 0, onRamp: false, atticTime: 0, ride: null, ...init };
}

export type BallState = 'ready' | 'live';

export type PinballEvent =
  | { type: 'launch'; power: number; auto: boolean }
  | { type: 'flip'; side: 'left' | 'right' }
  | { type: 'bumper'; x: number; y: number; points: number; index: number }
  | { type: 'sling'; x: number; y: number; points: number; nx: number; ny: number }
  | { type: 'target'; x: number; y: number; points: number }
  | { type: 'bank'; points: number }
  | { type: 'rollover'; x: number; y: number; points: number }
  | { type: 'lanes'; multiplier: number; points: number }
  | { type: 'saucer'; x: number; y: number; points: number; jackpot: boolean }
  | { type: 'multiball' }
  | { type: 'multiballEnd' }
  | { type: 'ballSaved' }
  | { type: 'combo'; count: number; points: number; x: number; y: number }
  | { type: 'coin'; x: number; y: number; coins: number; points: number }
  | { type: 'milestone'; score: number; coins: number }
  /** x는 마지막 공이 판 아래로 나간 가로 위치 */
  | { type: 'drain'; ballsLeft: number; x: number }
  | { type: 'gameOver' }
  | { type: 'kickback'; x: number; y: number }
  | { type: 'standup'; x: number; y: number; points: number }
  /** relit은 꺼져 있던 킥백이 다시 켜졌을 때 true */
  | { type: 'standupBank'; points: number; relit: boolean }
  | { type: 'spinner'; x: number; y: number; points: number }
  | { type: 'bonus'; x: number; y: number; award: BonusAward; points: number; coins: number }
  /** 램프를 올라 2층에 들어감. combo는 이번에 곱해진 배수(1~5) */
  | { type: 'ramp'; x: number; y: number; points: number; combo: number }
  | { type: 'atticTarget'; x: number; y: number; points: number }
  | { type: 'jackpotLit' }
  | { type: 'atticHole'; x: number; y: number; points: number; jackpot: boolean }
  /** 다락 출구에서 레일을 타기 시작함 / 레일 끝에서 내려옴 */
  | { type: 'rail'; x: number; y: number }
  | { type: 'railEnd'; x: number; y: number }
  /** 어딘가에 끼어 멈춘 공을 튕겨 줬다 (그 자리). 화면에는 쓰지 않고, 봇 테스트가 끼는 자리를 찾는 데 쓴다 */
  | { type: 'nudge'; x: number; y: number };
