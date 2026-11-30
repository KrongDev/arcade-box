import { BALLS_PER_GAME } from '../rules.ts';
import { PULL_DISTANCE, REST_X, REST_Y, SLINGS, type Point, type SaucerId } from '../table.ts';
import { createAtticTargets } from './attic.ts';
import { createBumpers, createLanes, createSling, createStandups, createTargets, shiftLanes } from './devices.ts';
import { createFlippers } from './flippers.ts';
import { armBallSave } from './save.ts';
import { spawnLaunchedBall, step } from './step.ts';
import type { AtticTarget, Ball, BallState, Bumper, CoinPickup, DropTarget, Flipper, PinballEvent, RolloverLane, Sling, Standup } from './types.ts';

/**
 * 핀볼 물리 엔진 — DOM에 의존하지 않는 순수 로직. 테스트와 화면은 이 파일만 가져온다.
 * PinballEngine은 상태와 공개 동작만 가진 얇은 조립이고, 일은 맡는 파일의 함수가 한다:
 *   step.ts(물리 한 걸음·고정 간격) · collide.ts(충돌) · flippers.ts · devices.ts(범퍼·슬링·타깃·레인·스피너·킥백)
 *   saucers.ts(구멍) · attic.ts(램프·다락·레일) · scoring.ts(점수·콤보·코인) · save.ts(공 살리기·공 잃기) · types.ts
 * 좌표는 판 논리 단위(TABLE_W × TABLE_H), 시간은 초. 판 배치는 table.ts, 점수 숫자는 rules.ts에 있다.
 *
 * 규칙
 *   위쪽 레인       공이 지나가면 불이 켜진다. 플리퍼를 누르면 켜진 불이 옆으로 옮겨 간다.
 *                   다 켜면 보너스 배율 +1 (최대 5배, 공을 잃으면 1배로)
 *   팝 범퍼         닿으면 공을 세게 차 낸다
 *   드롭 타깃       맞으면 쓰러진다. 다 쓰러뜨리면 잠금 구멍에 '잠금' 불이 켜진다
 *   잠금 구멍       공을 잠깐 붙잡았다 뱉는다. 잠금 불이 켜져 있으면 멀티볼(공 2개, 점수 2배),
 *                   멀티볼 중에 넣으면 잭팟
 *   보너스 구멍     들어갈 때마다 정해진 차례대로 보상을 준다 (rules.ts BONUS_ORDER)
 *   스피너          돌아가는 길 입구. 공이 빠르게 지나갈수록 여러 번 돌고, 돌 때마다 점수
 *   램프와 2층 다락 램프를 올라간 공은 2층(level 1)이 된다. 다락은 같은 평면의 닫힌 방이고 누르는 플리퍼가 없다 —
 *                   범퍼와 자동 키커가 공을 튕긴다. 타깃 셋을 맞히면 잭팟 불, 그 뒤 구멍에 넣으면 다락 잭팟.
 *                   램프를 12초 안에 또 올리면 점수가 2배, 3배…(최대 5배)
 *   레일            다락 출구로 나온 공은 레일을 타고 왼쪽 안쪽 길 위로 내려온다
 *   슬링샷          플리퍼 위 삼각 튕김대. 맞으면 공을 가운데로 차 낸다
 *   바깥 길         옆으로 들어간 공은 판 밖으로 빠진다
 *   킥백            왼쪽 바깥 길 바닥에 닿은 공을 한 번 살려 준다 (정해진 길을 따라 판 안으로 올려 보낸다).
 *                   공을 새로 받으면 켜지고, 오른쪽 타깃을 다 맞혀도 다시 켜진다
 *   오른쪽 타깃     맞히면 불이 켜진다. 셋 다 켜면 보너스와 함께 킥백이 다시 켜진다
 *   공 살리기       발사한 공이 아래쪽 길에 처음 내려온 뒤 BALL_SAVE_TIME초 안에 잃으면 한 번 돌려준다
 *   콤보            짧은 간격으로 계속 맞히면 5번마다 보너스
 */

export * from '../rules.ts';
export * from '../table.ts';
export { flipperTip } from './flippers.ts';
export { makeBall } from './types.ts';
export type { AtticTarget, Ball, BallState, Bumper, CoinPickup, DropTarget, Flipper, PinballEvent, Ride, RolloverLane, Sling, Standup } from './types.ts';

export class PinballEngine {
  /** 판 위에서 움직이는(또는 구멍에 붙잡힌) 공 */
  balls: Ball[] = [];
  /** 발사대에 다음 공이 올라가 있는지 */
  plungerLoaded = true;
  ballsLeft = BALLS_PER_GAME;
  /** 스프링을 당기는 중인지, 당긴 정도(0~1) */
  charging = false;
  charge = 0;
  score = 0;
  /** 이번 판에 얻은 코인 (동전 줍기 + 점수 구간 보너스), MAX_COINS_PER_RUN까지 */
  coinsEarned = 0;
  over = false;
  gateClosed = false;
  /** 레인 보너스 배율 (1~MAX_MULTIPLIER) */
  multiplier = 1;
  /** 타깃을 다 쓰러뜨려 구멍에 잠금 불이 켜졌는지 */
  lockLit = false;
  /** 공 살리기 남은 시간. 공이 아래쪽 길에 처음 내려온 뒤부터 줄어든다 */
  saveTimer = 0;
  saveUsed = false;
  /** 공 살리기 시간이 가기 시작했는지 (엔진 안에서만 쓴다) */
  saveCounting = false;
  comboCount = 0;
  bumpers: Bumper[] = createBumpers();
  slings: Sling[] = SLINGS.map(createSling);
  targets: DropTarget[] = createTargets();
  standups: Standup[] = createStandups();
  atticTargets: AtticTarget[] = createAtticTargets();
  /** 2층 타깃을 다 맞혀 잭팟 구멍에 불이 켜졌는지 */
  jackpotLit = false;
  /** 램프를 연속으로 올린 횟수(다음에 곱해질 배수는 이 값 + 1, 최대 5)와 연속이 이어지는 남은 시간 */
  rampCombo = 0;
  rampComboLeft = 0;
  /** 킥백이 켜져 있는지 — 왼쪽 바깥 길의 공을 한 번 살려 준다 */
  kickbackLit = true;
  lanes: RolloverLane[] = createLanes();
  flippers: Flipper[] = createFlippers();
  coins: CoinPickup[] = [];
  /** 구멍마다: 공을 붙잡은 순간 1 → 0으로 줄어드는 번쩍임, 뱉은 뒤 다시 붙잡기까지 남은 시간 */
  saucers: Record<SaucerId, { flash: number; cooldown: number }> = { lock: { flash: 0, cooldown: 0 }, bonus: { flash: 0, cooldown: 0 }, attic: { flash: 0, cooldown: 0 } };
  /** 보너스 구멍이 다음에 줄 보상 (BONUS_ORDER의 몇 번째인지) */
  bonusIndex = 0;
  /** 스피너: 그림용 각도·도는 빠르기, 아직 점수를 주지 않은 바퀴 수 */
  spinner = { angle: 0, speed: 0, pending: 0, flash: 0 };
  time = 0;

  // ── 아래는 엔진 안(engine/*.ts의 함수)에서만 쓰는 상태다. 화면과 테스트는 쓰지 않는다
  /** 아직 물리로 계산하지 않은 시간 (계산 간격보다 짧다) */
  owed = 0;

  events: PinballEvent[] = [];
  nextCoinId = 1;
  nextBallId = 1;
  coinTimer = 1.5;
  comboTimer = 0;
  bankReset = 0;
  lanesReset = 0;
  standupReset = 0;
  atticReset = 0;
  pendingLaunch = 0;
  spinnerTick = 0;
  wasMultiball = false;
  milestoneIndex = 0;
  /** 공 능력으로 생긴 코인 소수점 — 1이 쌓이면 코인 하나를 더 준다 */
  coinCarry = 0;
  random: () => number;
  /** 장착 능력: 판 위 동전 빈도 +비율, 동전 하나의 코인 +비율 */
  readonly coinSpawn: number;
  readonly coinValue: number;

  constructor(random: () => number = Math.random, gear: { coinSpawn?: number; coinValue?: number } = {}) {
    this.random = random;
    this.coinSpawn = Math.max(0, gear.coinSpawn ?? 0);
    this.coinValue = Math.max(0, gear.coinValue ?? 0);
  }

  /** 발사대에 공이 있으면 'ready' */
  get ballState(): BallState {
    return this.plungerLoaded ? 'ready' : 'live';
  }

  /** 공이 2개 이상 판 위에 있거나 곧 나올 예정 — 점수 2배 */
  get isMultiball(): boolean {
    return this.balls.length + (this.pendingLaunch > 0 ? 1 : 0) > 1;
  }

  /** 발사대 위 공의 위치 (발사대가 비었으면 null) */
  plungerBall(): Point | null {
    return this.plungerLoaded ? { x: REST_X, y: REST_Y + this.charge * PULL_DISTANCE } : null;
  }

  setFlipper(side: 'left' | 'right', pressed: boolean): void {
    for (const f of this.flippers) {
      if (f.side !== side || f.pressed === pressed) continue;
      f.pressed = pressed;
      if (pressed && !this.over) {
        this.events.push({ type: 'flip', side });
        shiftLanes(this, side);
      }
    }
  }

  /** 스프링을 당기기 시작한다 (발사대에 공이 있을 때만) */
  startCharge(): boolean {
    if (this.over || !this.plungerLoaded || this.charging) return false;
    this.charging = true;
    this.charge = 0;
    return true;
  }

  /** 당긴 스프링을 놓아 발사한다. 발사했으면 true */
  release(): boolean {
    if (!this.charging) return false;
    const power = this.charge;
    this.charging = false;
    this.charge = 0;
    return this.launch(power);
  }

  /** 발사하지 않고 스프링을 되돌린다 (일시정지 등) */
  cancelCharge(): void {
    this.charging = false;
    this.charge = 0;
  }

  /** 발사대에 공이 있을 때만 발사한다. power 0~1 (끝까지 당김 = 1). 발사했으면 true */
  launch(power = 1): boolean {
    if (this.over || !this.plungerLoaded) return false;
    const p = Math.max(0, Math.min(1, power));
    this.plungerLoaded = false;
    if (!this.saveUsed) armBallSave(this);
    spawnLaunchedBall(this, p, false);
    return true;
  }

  drainEvents(): PinballEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /** dt초만큼 판을 움직인다 (물리는 960분의 1초 간격으로 나눠 계산한다, step.ts) */
  step(dt: number): void {
    step(this, dt);
  }
}
