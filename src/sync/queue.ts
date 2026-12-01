import type { RunReport } from '../games/contract.ts';

/**
 * 보내기 대기열 (스펙 5.7, 표 K12). 판 결과·설정·장착은 기기에 먼저 반영하고 여기에 쌓아 서버로 차례로 보낸다.
 * 끝까지 본 광고의 보상도 여기로 보낸다 (광고·카카오 설계 5.1: 끊겨도 같은 키로 남았다가 연결되면 한 번만).
 * 대기열은 기기에 저장돼서 앱을 껐다 켜거나 연결이 끊겨도 남는다.
 *
 * - 판에는 대기열에 넣을 때 한 번 만든 요청 키가 붙어 함께 저장된다. 다시 보낼 때도, 앱을 껐다 켠 뒤에도 같은 키라서
 *   서버는 한 번만 반영한다 (Review Focus 1).
 * - 연결 문제·서버 오류·세션 문제는 남겨 두고 간격을 늘려 다시 보낸다. 서버가 규칙으로 거절한 것만 버린다
 *   (무엇을 남기는지는 `send.ts`의 keepForRetry 한 곳이 정한다).
 * - 판과 판 사이 3초 규칙(`too_fast`)에 걸리면 버리지 않고 조금 기다렸다 보낸다.
 *
 * 무엇을 어떻게 보내는지(`send`)와 저장소·시계는 부르는 쪽이 넣어 준다 (node --test로 확인한다).
 */

export type QueueOp =
  | {
      kind: 'run';
      /** 다시 보내도 한 번만 반영되게 하는 요청 키. 넣을 때 한 번 만든다 */
      key: string;
      report: RunReport;
      /** 하루 상한을 미리 반영해 화면에 보여 준 코인 ("+65 보내는 중") */
      expected: number;
      /** 넣을 때 알던 서버 날짜. 하루 상한을 미리 셀 때 같은 날의 판만 센다 */
      day: string | null;
      /** 판을 낸 묶음의 버전. 넣을 때 정해 두어야 묶음이 바뀐 뒤 다시 보내도 같은 내용이다 (서버는 다르면 거절한다) */
      gameVersion: number | null;
      /**
       * 이 판의 기록 값 (GameHost.finishRun의 value). 서버에 보내지 않고 기기에서만 쓴다:
       * 서버가 판을 버리면 남은 판들로 기기 기록을 다시 계산한다 (지뢰찾기는 점수를 report에 싣지 않는다)
       */
      value: number | null;
    }
  | { kind: 'settings'; patch: { sound?: boolean; haptic?: boolean } }
  | { kind: 'equip'; gameId: string; slot: string; productId: string }
  | {
      kind: 'ad_reward';
      /** 다시 보내도 한 번만 받게 하는 요청 키. 광고를 끝까지 본 때 한 번 만든다 */
      key: string;
      /** 받을 것으로 보여 준 코인 (내 상태의 adRewardCoins). 서버에 보내지 않고 "연결되면 +100"에만 쓴다 */
      coins: number;
    };

/** 연결 문제로 실패할 때마다 늘려 가는 다시 보내기 간격 (지금 앱과 같다) */
export const RETRY_DELAYS: readonly number[] = [3000, 10000, 30000, 60000, 300000];

/** `too_fast`(판 사이 3초)에 걸렸을 때 기다리는 시간. 서버의 3초보다 조금 길게 (지금 앱과 같다) */
export const TOO_FAST_DELAY_MS = 3500;

export interface QueueState {
  size: number;
  /** 남은 판의 expected와 광고 보상의 coins 합: 화면의 "아직 못 보낸 코인" */
  pendingCoins: number;
  /** 지금 서버에 보내는 중 */
  sending: boolean;
  /** 연결 문제로 다시 보내기를 기다리는 중 ("연결되면 +65") */
  waiting: boolean;
}

export interface QueueDeps {
  send(op: QueueOp): Promise<unknown>;
  /** 남겨 두고 다시 보낼 실패인지. 아니면 버린다 */
  retryable(error: unknown): boolean;
  /** 판 사이 3초 규칙에 걸린 실패인지 */
  tooFast(error: unknown): boolean;
  /** 서버가 같은 키를 알아보고 처음 답을 다시 준 것인지 (그 답의 잔액·남은 코인은 지금 값이 아니다) */
  replayed?(answer: unknown): boolean;
  /**
   * 대기열을 다 비운 고리 끝에, 그사이 다시 준 답이나 버린 항목이 있었으면 한 번 부른다 (내 상태를 다시 받으려고).
   * flush는 이것까지 기다린다
   */
  afterDrain?(summary: { dropped: number; replayed: number }): Promise<void>;
  /** 다 비운 고리 끝에 따로 다시 받을 때인지 (도메인이 알린 것. 보고 나면 지운다) */
  needsRefresh?(): boolean;
  /** 기기에 저장된 대기열 (깨져 있을 수 있다) */
  load(): Promise<unknown>;
  save(ops: QueueOp[]): Promise<void>;
  schedule(fn: () => void, ms: number): void;
  onSent(op: QueueOp, answer: unknown): void;
  /** 서버가 규칙으로 거절해 버렸다. remaining은 버린 뒤 남은 항목이다 */
  onDropped(op: QueueOp, error: unknown, remaining: readonly QueueOp[]): void;
  onChange(state: QueueState): void;
}

const KEY = /^[A-Za-z0-9_-]{8,64}$/;
const ID = /^[a-z0-9][a-z0-9._-]{0,127}$/;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function readReport(v: unknown): RunReport | null {
  if (!isObj(v) || typeof v.boardId !== 'string' || !ID.test(v.boardId) || !isCount(v.coins)) return null;
  const out: RunReport = { boardId: v.boardId, coins: v.coins };
  for (const name of ['score', 'seconds', 'opened', 'correctFlags', 'wrongFlags', 'shields'] as const) {
    const n = v[name];
    if (n === undefined) continue;
    if (typeof n !== 'number' || !Number.isFinite(n)) return null;
    out[name] = n;
  }
  if (v.won !== undefined) {
    if (typeof v.won !== 'boolean') return null;
    out.won = v.won;
  }
  return out;
}

function readOp(v: unknown): QueueOp | null {
  if (!isObj(v)) return null;
  switch (v.kind) {
    case 'run': {
      const report = readReport(v.report);
      if (typeof v.key !== 'string' || !KEY.test(v.key) || !report || !isCount(v.expected)) return null;
      const day = typeof v.day === 'string' ? v.day : null;
      const gameVersion = typeof v.gameVersion === 'number' && Number.isSafeInteger(v.gameVersion) && v.gameVersion > 0 ? v.gameVersion : null;
      const value = typeof v.value === 'number' && Number.isFinite(v.value) ? v.value : null;
      return { kind: 'run', key: v.key, report, expected: v.expected, day, gameVersion, value };
    }
    case 'settings': {
      if (!isObj(v.patch)) return null;
      const patch: { sound?: boolean; haptic?: boolean } = {};
      for (const name of ['sound', 'haptic'] as const) {
        const b = v.patch[name];
        if (b === undefined) continue;
        if (typeof b !== 'boolean') return null;
        patch[name] = b;
      }
      return Object.keys(patch).length > 0 ? { kind: 'settings', patch } : null;
    }
    case 'equip': {
      const { gameId, slot, productId } = v;
      if (typeof gameId !== 'string' || typeof slot !== 'string' || typeof productId !== 'string' || !gameId || !slot || !ID.test(productId)) return null;
      return { kind: 'equip', gameId, slot, productId };
    }
    case 'ad_reward': {
      if (typeof v.key !== 'string' || !KEY.test(v.key) || !isCount(v.coins)) return null;
      return { kind: 'ad_reward', key: v.key, coins: v.coins };
    }
    default:
      return null;
  }
}

/**
 * 기기에 저장된 대기열을 읽는다 (JSON 글이든 풀어낸 값이든). 모양이 맞는 항목만 남긴다:
 * 깨진 JSON, 배열이 아닌 값은 빈 대기열이고, 모르는 종류·키가 없는 판(옛 대기열) 같은 항목은 그것만 버린다 (Review Focus 3).
 */
export function readQueue(raw: unknown): QueueOp[] {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const out: QueueOp[] = [];
  for (const item of value) {
    const op = readOp(item);
    if (op) out.push(op);
  }
  return out;
}

export class SyncQueue {
  private readonly deps: QueueDeps;
  private items: QueueOp[] = [];
  /** 지금 보내는 항목. 보내는 동안 합치거나 지우지 않는다 (보낸 뒤 빼면 그사이 합친 값을 잃는다) */
  private inflight: QueueOp | null = null;
  private draining: Promise<boolean> | null = null;
  /** 보내는 고리(drain)가 돌고 있거나 돌려고 줄 서 있다. 끝내기로 정하는 바로 그때 내린다 */
  private looping = false;
  private waiting = false;
  /** 판 사이 3초 규칙(too_fast)에 걸려 잠깐 기다렸다 보내는 중이다 (연결 문제가 아니다) */
  private throttle = false;
  private failures = 0;
  private retryScheduled = false;
  private retryToken = 0;
  /** clear할 때마다 는다. 그 전에 시작한 보내기의 답은 반영하지 않는다 */
  private generation = 0;
  private started = false;
  /** 저장된 대기열을 읽었다. 읽기 전에는 저장하지 않는다 */
  private loaded = false;
  private sent = 0;
  private saving: Promise<void> = Promise.resolve();
  /** afterDrain에 알릴 것: 지난번 알린 뒤로 버린 항목과 다시 준 답의 수 */
  private dropped = 0;
  private replayedCount = 0;
  /** 멈춤을 건 수 (계정을 바꾸는 동안). 0보다 크면 새 항목을 보내지 않는다 */
  private paused = 0;

  constructor(deps: QueueDeps) {
    this.deps = deps;
  }

  /**
   * 저장된 대기열을 읽고 보내기 시작한다. 그 전에 넣은 것은 뒤에 붙는다.
   * 읽기에 실패하면(저장된 것이 없는 것과 다르다) 저장하지 않는다: 못 보낸 판을 빈 대기열로 덮지 않게 (Review Focus 3).
   * 그동안 넣은 항목은 메모리에서 보내고, flush 때마다 다시 읽어 보고, 읽히면 저장된 항목과 합친 뒤에 저장한다.
   */
  async start(): Promise<void> {
    this.started = true;
    if (!(await this.load())) this.changed(false);
    void this.flush();
  }

  /** 저장된 대기열을 읽어 앞에 합친다. 읽었으면 참 */
  private async load(): Promise<boolean> {
    let stored: QueueOp[];
    try {
      stored = readQueue(await this.deps.load());
    } catch {
      return false;
    }
    // 이번 실행에서 넣은 판·광고 보상과 키가 같은 것은 겹친 것이다
    const keyOf = (o: QueueOp) => (o.kind === 'run' || o.kind === 'ad_reward' ? o.key : null);
    const keys = new Set(this.items.map(keyOf).filter((k) => k !== null));
    this.items = [
      ...stored.filter((o) => {
        const key = keyOf(o);
        return key === null || !keys.has(key);
      }),
      ...this.items,
    ];
    this.loaded = true;
    this.changed();
    return true;
  }

  enqueue(op: QueueOp): void {
    const free = (o: QueueOp) => o !== this.inflight;
    if (op.kind === 'settings') {
      // 설정은 마지막 값만 뜻이 있으니 하나로 합친다 (보내는 중인 것은 빼고)
      const prev = this.items.findIndex((o) => o.kind === 'settings' && free(o));
      if (prev >= 0) {
        const merged = { ...(this.items[prev] as Extract<QueueOp, { kind: 'settings' }>).patch, ...op.patch };
        this.items.splice(prev, 1);
        op = { kind: 'settings', patch: merged };
      }
    } else if (op.kind === 'equip') {
      // 같은 게임·자리의 앞 장착은 뜻이 없다
      const { gameId, slot } = op;
      this.items = this.items.filter((o) => !(o.kind === 'equip' && o.gameId === gameId && o.slot === slot && free(o)));
    }
    this.items.push(op);
    this.changed();
    // 연결이 없어 다시 보내기를 기다리는 중이면 바로 보내지 않는다 (예약한 때에 함께 간다. 켤 때·앞으로 돌아올 때는 flush)
    if (this.started && !this.waiting) void this.flush();
  }

  /**
   * 지금 보낸다. 이미 보내는 중이면 그것을 함께 기다린다.
   * 다 비웠으면 true, 연결 문제(또는 too_fast)로 남았으면 false. 던지지 않는다.
   */
  flush(): Promise<boolean> {
    // 멈춘 동안에는 보내지 않는다: 돌던 고리가 끝나기를 기다려 남은 것이 있는지만 알린다
    if (this.paused > 0) return this.whenIdle().then(() => this.items.length === 0);
    // 보내는 고리가 돌고 있으면 함께 기다린다 (그사이 넣은 것도 그 고리가 보낸다). 고리가 이미 끝났으면 그 뒤에 새로 돈다
    if (this.draining && this.looping) return this.draining;
    // 앞 고리가 저장을 마무리하는 동안 새 고리를 줄 세운다. 줄 선 고리도 "돌고 있음"이라 다음 flush는 여기에 합류한다
    this.looping = true;
    const next = (this.draining ?? Promise.resolve(true))
      .then(async () => {
        if (this.started && !this.loaded) await this.load();
        return this.drain();
      })
      .then(async (done) => {
        // 끝났다고 알리기 전에 저장까지 마친다 (보낸 것이 저장된 대기열에서도 빠진 뒤)
        await this.saving;
        if (done && this.deps.afterDrain && (this.dropped > 0 || this.replayedCount > 0 || this.deps.needsRefresh?.() === true)) {
          const summary = { dropped: this.dropped, replayed: this.replayedCount };
          this.dropped = 0;
          this.replayedCount = 0;
          await this.deps.afterDrain(summary).catch(() => undefined);
        }
        return done;
      });
    this.draining = next;
    void next.finally(() => {
      if (this.draining === next) this.draining = null;
    });
    return next;
  }

  /**
   * 보내기를 멈춘다 (계정을 바꾸는 동안: 연결 정리, 로그아웃, 삭제). 보내는 중인 요청(과 그 뒤의 다시 받기)이 끝날 때까지 기다리고,
   * 그 뒤로는 넣어도·예약이 와도·flush해도 보내지 않는다. 옛 세션으로 출발한 판이 401을 받고 다시 받은 세션(새 계정)으로
   * 다시 가는 일이 없게, 세션을 바꾸기 전에 부른다. 돌려준 함수로 다시 연다 (여러 번 불러도 한 번). 다시 열 때 남은 것이 있으면 보낸다.
   */
  async pause(): Promise<() => void> {
    this.paused++;
    await this.whenIdle();
    let resumed = false;
    return () => {
      if (resumed) return;
      resumed = true;
      this.paused--;
      // 멈춘 동안 걸어 둔 다시 보내기는 아무것도 하지 않고 지나갔을 수 있다: 남은 것이 있으면 지금 한 번 보내 본다
      if (this.paused === 0 && this.started && this.items.length > 0) void this.flush();
    };
  }

  /** 돌고 있는 고리(와 그 뒤의 afterDrain)가 끝날 때까지 기다린다. 보내기를 새로 시작하지 않는다 */
  async whenIdle(): Promise<void> {
    while (this.draining) await this.draining;
  }

  /** 모두 지운다 (계정이 바뀔 때). 보내는 중인 요청이 끝날 때까지 기다리고, 그 답은 반영하지 않는다. 걸어 둔 예약도 거둔다 */
  async clear(): Promise<void> {
    this.generation++;
    this.items = [];
    // 지우는 것이 뜻이라 저장된 대기열을 읽지 못했어도 빈 대기열을 저장한다
    this.loaded = true;
    this.cancelRetry();
    // 보내던 고리가 끝나며 옛 계정의 내 상태를 다시 받지 않게 먼저 비운다
    this.dropped = 0;
    this.replayedCount = 0;
    await this.whenIdle();
    this.items = [];
    this.waiting = false;
    this.throttle = false;
    this.failures = 0;
    this.dropped = 0;
    this.replayedCount = 0;
    this.changed();
    await this.saving;
  }

  /** 남은 것이 판 사이 3초 규칙 때문에 기다리는 것인지 (연결·로그아웃이 "연결 없음"과 가르려고) */
  throttled(): boolean {
    return this.throttle && this.items.length > 0;
  }

  state(): QueueState {
    let pendingCoins = 0;
    for (const op of this.items) {
      if (op.kind === 'run') pendingCoins += op.expected;
      else if (op.kind === 'ad_reward') pendingCoins += op.coins;
    }
    return { size: this.items.length, pendingCoins, sending: this.inflight !== null, waiting: this.waiting };
  }

  /** 남은 항목 (복사본) */
  ops(): QueueOp[] {
    return [...this.items];
  }

  /** 지금까지 서버가 받은 항목 수. 내 상태를 받는 사이에 보낸 것이 있었는지 알 때 쓴다 */
  sentCount(): number {
    return this.sent;
  }

  /** 바뀐 것을 알린다. 항목이 바뀌었으면(persist) 저장도 한다 (보내는 중·기다림만 바뀐 것은 저장하지 않는다) */
  private changed(persist = true): void {
    if (persist && this.loaded) {
      const snapshot = [...this.items];
      this.saving = this.saving.then(() => this.deps.save(snapshot)).catch(() => undefined);
    }
    this.deps.onChange(this.state());
  }

  private remove(op: QueueOp): void {
    const at = this.items.indexOf(op);
    if (at >= 0) this.items.splice(at, 1);
  }

  private retryLater(ms?: number): void {
    if (this.retryScheduled) return;
    this.retryScheduled = true;
    const delay = ms ?? RETRY_DELAYS[Math.min(this.failures, RETRY_DELAYS.length - 1)];
    if (ms === undefined) this.failures++;
    const token = ++this.retryToken;
    this.deps.schedule(() => {
      // 그사이 서버에 닿아 예약을 거둔 것이면 아무것도 하지 않는다
      if (token !== this.retryToken) return;
      this.retryScheduled = false;
      void this.flush();
    }, delay);
  }

  /** 서버에 닿았다: 연결 없음으로 걸어 둔 예약은 거둔다 (뒤에 too_fast로 짧게 다시 예약할 수 있게) */
  private cancelRetry(): void {
    if (!this.retryScheduled) return;
    this.retryScheduled = false;
    this.retryToken++;
  }

  /**
   * 맨 앞부터 차례로 보낸다. 끝내기로 정하는 바로 그때(await 없이) looping을 내린다:
   * 내린 뒤에 들어온 flush는 새 고리를 돌고, 그 전에 들어온 것은 이 고리의 while이 본다.
   */
  private async drain(): Promise<boolean> {
    const generation = this.generation;
    const exit = (done: boolean) => {
      this.looping = false;
      return done;
    };
    // 멈추면 보내던 것까지만 보내고 고리를 끝낸다 (남은 것은 다시 열 때 보낸다)
    while (this.items.length > 0 && this.paused === 0) {
      const op = this.items[0];
      this.inflight = op;
      this.changed(false);
      let answer: unknown;
      try {
        answer = await this.deps.send(op);
      } catch (error) {
        this.inflight = null;
        if (generation !== this.generation) return exit(true);
        if (this.deps.tooFast(error)) {
          // 서버에는 닿았다: 연결 없음이 아니라 잠깐 기다리는 것이다
          this.looping = false;
          this.waiting = false;
          this.throttle = true;
          this.changed(false);
          this.cancelRetry();
          this.retryLater(TOO_FAST_DELAY_MS);
          return exit(false);
        }
        if (this.deps.retryable(error)) {
          this.looping = false;
          this.waiting = true;
          this.throttle = false;
          this.changed(false);
          this.retryLater();
          return exit(false);
        }
        // 서버가 규칙으로 거절했다: 다시 보내도 소용없으니 버린다
        this.cancelRetry();
        this.remove(op);
        this.dropped++;
        this.changed();
        this.deps.onDropped(op, error, this.ops());
        continue;
      }
      this.inflight = null;
      if (generation !== this.generation) return exit(true);
      this.sent++;
      this.throttle = false;
      if (this.deps.replayed?.(answer)) this.replayedCount++;
      this.cancelRetry();
      this.failures = 0;
      this.waiting = false;
      this.remove(op);
      this.changed();
      this.deps.onSent(op, answer);
    }
    if (this.items.length > 0) return exit(false);
    this.looping = false;
    this.failures = 0;
    if (this.waiting) {
      this.waiting = false;
      this.changed(false);
    }
    return exit(true);
  }
}
