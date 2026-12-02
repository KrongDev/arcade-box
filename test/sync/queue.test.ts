import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../../src/api/index.ts';
import type { ApiClient } from '../../src/api/index.ts';
import { isTooFast, keepForRetry, readQueue, RETRY_DELAYS, sendOp, SyncQueue, TOO_FAST_DELAY_MS, type QueueOp, type QueueState } from '../../src/sync/index.ts';

const run = (key: string, coins = 10, day: string | null = '2026-11-27'): QueueOp => ({
  kind: 'run',
  key,
  report: { boardId: 'pinball', coins, score: 1000 + coins },
  expected: coins,
  day,
  gameVersion: null,
  value: 1000 + coins,
});

/** 광고 보상 한 번 (광고·카카오 계획 Task 4): 끝까지 본 광고의 보상을 같은 키로 청한다 */
const ad = (key: string, coins = 100): QueueOp => ({ kind: 'ad_reward', key, coins });

const offline = () => new ApiError(0, 'network', '연결 없음');
const rejected = (status: number, code: string) => new ApiError(status, code, '거절');

/**
 * 가짜 서버와 저장소를 붙인 대기열. send는 기본으로 통과하고, 테스트가 `answers`에 실패를 넣어 둘 수 있다.
 * 예약한 다시 보내기는 `timers`에 쌓이고 테스트가 직접 부른다 (가짜 시계).
 */
function setup(opts: { stored?: unknown; send?: (op: QueueOp) => Promise<unknown> } = {}) {
  const sent: QueueOp[] = [];
  const failures: unknown[] = [];
  const timers: Array<{ fn: () => void; ms: number }> = [];
  const dropped: Array<{ op: QueueOp; error: unknown }> = [];
  const answered: QueueOp[] = [];
  const states: QueueState[] = [];
  let saved: unknown = opts.stored ?? null;
  const queue = new SyncQueue({
    send:
      opts.send ??
      (async (op) => {
        const fail = failures.shift();
        if (fail) throw fail;
        sent.push(op);
        return { ok: true };
      }),
    retryable: keepForRetry,
    tooFast: isTooFast,
    load: async () => saved,
    save: async (ops) => {
      saved = JSON.stringify(ops);
    },
    schedule: (fn, ms) => timers.push({ fn, ms }),
    onSent: (op) => answered.push(op),
    onDropped: (op, error) => dropped.push({ op, error }),
    onChange: (s) => states.push(s),
  });
  return { queue, sent, failures, timers, dropped, answered, states, saved: () => readQueue(saved) };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

test('enqueue한 것을 차례로 보내고, 보낸 것은 저장된 대기열에서 빠진다', async () => {
  const t = setup();
  await t.queue.start();
  t.queue.enqueue(run('key-aaaa1'));
  t.queue.enqueue(run('key-aaaa2'));
  assert.equal(await t.queue.flush(), true);
  assert.deepEqual(
    t.sent.map((op) => (op.kind === 'run' ? op.key : op.kind)),
    ['key-aaaa1', 'key-aaaa2'],
  );
  assert.deepEqual(t.answered.length, 2);
  assert.deepEqual(t.saved(), []);
  assert.deepEqual(t.queue.state(), { size: 0, pendingCoins: 0, sending: false, waiting: false });
});

test('연결 실패면 남겨 두고 3초, 10초, 30초, 60초, 300초 간격으로 다시 보낸다', async () => {
  assert.deepEqual(RETRY_DELAYS, [3000, 10000, 30000, 60000, 300000]);
  const t = setup();
  await t.queue.start();
  t.failures.push(offline(), offline(), offline());
  t.queue.enqueue(run('key-bbbb1'));
  assert.equal(await t.queue.flush(), false, '보내는 중인 것을 함께 기다리고, 연결 문제로 멈췄으면 false');
  assert.equal(t.queue.state().waiting, true);
  assert.equal(t.saved().length, 1, '저장된 대기열에 남는다');
  assert.equal(t.timers.length, 1, '예약은 한 번에 하나다');
  const delays: number[] = [];
  while (t.timers.length > 0) {
    const timer = t.timers.shift()!;
    delays.push(timer.ms);
    timer.fn();
    await settle();
    await settle();
  }
  assert.deepEqual(delays, [3000, 10000, 30000]);
  assert.equal(t.sent.length, 1);
  assert.equal(t.queue.state().waiting, false);
  assert.equal(t.queue.state().size, 0);
});

test('다시 보내는 간격은 실패할 때마다 늘고 성공하면 처음으로 돌아간다', async () => {
  const t = setup();
  await t.queue.start();
  t.failures.push(offline(), offline(), offline(), offline(), offline(), offline());
  t.queue.enqueue(run('key-cccc1'));
  await settle();
  const delays: number[] = [];
  while (t.timers.length > 0) {
    const timer = t.timers.shift()!;
    delays.push(timer.ms);
    timer.fn();
    await settle();
    await settle();
  }
  assert.deepEqual(delays, [3000, 10000, 30000, 60000, 300000, 300000]);
  assert.equal(t.sent.length, 1);
  // 다시 실패하면 3초부터
  t.failures.push(offline());
  t.queue.enqueue(run('key-cccc2'));
  await settle();
  assert.equal(t.timers[0]?.ms, 3000);
});

test('규칙으로 거절된 판(403 game_locked)은 버리고 onDropped를 부른다. 뒤의 것은 계속 보낸다', async () => {
  const t = setup();
  await t.queue.start();
  t.failures.push(rejected(403, 'game_locked'));
  t.queue.enqueue(run('key-dddd1', 30));
  t.queue.enqueue(run('key-dddd2', 20));
  assert.equal(await t.queue.flush(), true);
  assert.equal(t.dropped.length, 1);
  assert.equal(t.dropped[0].op.kind === 'run' && t.dropped[0].op.key, 'key-dddd1');
  assert.equal((t.dropped[0].error as ApiError).code, 'game_locked');
  assert.deepEqual(
    t.sent.map((op) => op.kind === 'run' && op.key),
    ['key-dddd2'],
  );
  assert.equal(t.queue.state().pendingCoins, 0);
});

test('대기열: ad_reward가 403 feature_off나 429 daily_limit이면 버리고 다음 항목을 보낸다', async () => {
  const t = setup();
  await t.queue.start();
  t.failures.push(rejected(403, 'feature_off'), rejected(429, 'daily_limit'));
  t.queue.enqueue(ad('key-ad-off1'));
  t.queue.enqueue(ad('key-ad-lim1'));
  t.queue.enqueue(run('key-after01', 20));
  assert.equal(await t.queue.flush(), true, '대기열이 막히지 않는다');
  assert.deepEqual(
    t.dropped.map((d) => [d.op.kind === 'ad_reward' && d.op.key, (d.error as ApiError).code]),
    [
      ['key-ad-off1', 'feature_off'],
      ['key-ad-lim1', 'daily_limit'],
    ],
  );
  assert.deepEqual(
    t.sent.map((op) => op.kind === 'run' && op.key),
    ['key-after01'],
  );
  assert.equal(t.timers.length, 0, '다시 보내기를 걸지 않는다');
  assert.deepEqual(t.saved(), []);
});

test('세션 문제(401)는 규칙 거절이 아니다: 버리지 않고 남겼다가 다시 보낸다', async () => {
  const t = setup();
  await t.queue.start();
  t.failures.push(rejected(401, 'unauthorized'));
  t.queue.enqueue(run('key-eeee1', 65));
  assert.equal(await t.queue.flush(), false);
  assert.equal(t.dropped.length, 0);
  assert.equal(t.queue.state().pendingCoins, 65, '번 코인을 잃지 않는다');
  assert.equal(t.saved().length, 1);
  t.timers.shift()!.fn();
  await settle();
  await settle();
  assert.equal(t.sent.length, 1);
  assert.equal(t.queue.state().size, 0);
});

test('keepForRetry: 버리는 것은 JSON 오류 답을 준 규칙 거절(400·403·404·409 …)뿐이다', () => {
  const keep = (e: unknown) => keepForRetry(e);
  assert.equal(keep(offline()), true);
  assert.equal(keep(rejected(500, 'internal')), true);
  assert.equal(keep(rejected(503, 'board_unavailable')), true);
  assert.equal(keep(rejected(429, 'too_fast')), true);
  assert.equal(keep(rejected(429, 'rate_limited')), true);
  assert.equal(keep(rejected(401, 'unauthorized')), true);
  assert.equal(keep(rejected(408, 'timeout')), true);
  // 공용 와이파이의 로그인 페이지처럼 JSON이 아닌 200·4xx 답은 서버의 거절이 아니다
  assert.equal(keep(new ApiError(200, 'bad_response', 'x')), true);
  assert.equal(keep(new ApiError(403, 'bad_response', 'x')), true);
  // 서버에 닿기 전의 알 수 없는 실패도 버리지 않는다 (코인을 잃지 않게)
  assert.equal(keep(new TypeError('x')), true);
  for (const [status, code] of [
    [400, 'invalid_coins'],
    [403, 'game_locked'],
    [403, 'stage_locked'],
    [404, 'not_found'],
    [409, 'idempotency_mismatch'],
    [413, 'body_too_large'],
  ] as const)
    assert.equal(keep(rejected(status, code)), false, code);
  assert.equal(isTooFast(rejected(429, 'too_fast')), true);
  assert.equal(isTooFast(rejected(429, 'rate_limited')), false);
  // 광고 보상의 하루 한도(429 daily_limit)와 꺼 둔 스위치(403 feature_off)는 다시 보내도 소용없는 거절이다
  assert.equal(keep(rejected(429, 'daily_limit')), false);
  assert.equal(keep(rejected(403, 'feature_off')), false);
  assert.equal(isTooFast(rejected(429, 'daily_limit')), false);
});

test('too_fast면 버리지 않고 간격을 두고 다시 보낸다', async () => {
  const t = setup();
  await t.queue.start();
  t.failures.push(rejected(429, 'too_fast'));
  t.queue.enqueue(run('key-ffff1'));
  t.queue.enqueue(run('key-ffff2'));
  assert.equal(await t.queue.flush(), false);
  assert.equal(t.dropped.length, 0);
  assert.equal(t.timers.length, 1);
  assert.equal(t.timers[0].ms, TOO_FAST_DELAY_MS);
  assert.ok(TOO_FAST_DELAY_MS > 3000, '서버의 판 사이 3초보다 길게 기다린다');
  // 연결이 없는 것이 아니다: 보내는 중으로 보인다
  assert.equal(t.queue.state().waiting, false);
  t.timers.shift()!.fn();
  await settle();
  await settle();
  await settle();
  assert.equal(t.sent.length, 2);
  assert.equal(t.queue.state().size, 0);
});

test('설정은 마지막 값 하나로 합친다. 장착은 같은 게임·자리의 앞 것을 지운다', async () => {
  const t = setup();
  t.failures.push(offline());
  await t.queue.start();
  t.queue.enqueue({ kind: 'settings', patch: { sound: false } });
  await settle();
  t.queue.enqueue({ kind: 'equip', gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' });
  t.queue.enqueue({ kind: 'settings', patch: { haptic: false } });
  t.queue.enqueue({ kind: 'equip', gameId: 'pinball', slot: 'table', productId: 'pinball.table.sunset' });
  t.queue.enqueue({ kind: 'equip', gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.emerald' });
  t.queue.enqueue({ kind: 'settings', patch: { sound: true } });
  await settle();
  assert.deepEqual(t.saved(), [
    { kind: 'equip', gameId: 'pinball', slot: 'table', productId: 'pinball.table.sunset' },
    { kind: 'equip', gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.emerald' },
    { kind: 'settings', patch: { sound: true, haptic: false } },
  ]);
});

test('보내는 중인 설정에는 합치지 않는다 (보낸 뒤 지우면 새 값을 잃는다)', async () => {
  let release: (() => void) | null = null;
  const sent: QueueOp[] = [];
  const t = setup({
    send: async (op) => {
      sent.push(op);
      if (sent.length === 1) await new Promise<void>((r) => (release = r));
      return {};
    },
  });
  await t.queue.start();
  t.queue.enqueue({ kind: 'settings', patch: { sound: false } });
  await settle();
  assert.equal(sent.length, 1);
  t.queue.enqueue({ kind: 'settings', patch: { haptic: false } });
  release!();
  assert.equal(await t.queue.flush(), true);
  assert.deepEqual(
    sent.map((op) => op.kind === 'settings' && op.patch),
    [{ sound: false }, { haptic: false }],
  );
});

test('pendingCoins는 남은 판의 expected를 더한 값이다', async () => {
  const t = setup();
  t.failures.push(offline());
  await t.queue.start();
  t.queue.enqueue(run('key-gggg1', 65));
  t.queue.enqueue({ kind: 'settings', patch: { sound: false } });
  t.queue.enqueue({ ...run('key-gggg2', 400), expected: 20 } as QueueOp);
  await settle();
  assert.equal(t.queue.state().pendingCoins, 85);
  assert.equal(t.queue.state().size, 3);
  assert.equal(t.states.at(-1)?.pendingCoins, 85, 'onChange로 알린다');
});

test('pendingCoins에는 못 보낸 광고 보상의 코인도 든다 ("연결되면 +100")', async () => {
  const t = setup();
  t.failures.push(offline());
  await t.queue.start();
  t.queue.enqueue(run('key-gggg3', 65));
  t.queue.enqueue(ad('key-ad-ggg1', 100));
  await settle();
  assert.equal(t.queue.state().pendingCoins, 165);
});

test('앱을 껐다 켜도 못 보낸 광고 보상을 같은 키로 한 번 보낸다', async () => {
  const first = setup();
  first.failures.push(offline());
  await first.queue.start();
  first.queue.enqueue(ad('key-ad-hhh1'));
  await settle();
  const second = setup({ stored: JSON.stringify(first.saved()) });
  await second.queue.start();
  assert.equal(second.states[0].pendingCoins, 100);
  assert.equal(await second.queue.flush(), true);
  assert.deepEqual(second.sent, [ad('key-ad-hhh1')]);
});

test('sendOp: ad_reward는 POST /v2/me/ad-reward에 요청 키만 싣고 세션을 붙인다', async () => {
  const calls: Array<{ method: string; path: string; body: unknown; auth: boolean | undefined }> = [];
  const api: ApiClient = {
    get: async () => undefined as never,
    post: async (path, body, opts) => {
      calls.push({ method: 'POST', path, body, auth: opts?.auth });
      return undefined as never;
    },
    put: async () => undefined as never,
    del: async () => undefined as never,
  };
  await sendOp(api, ad('key-ad-send1', 100));
  assert.deepEqual(calls, [{ method: 'POST', path: '/v2/me/ad-reward', body: { idempotencyKey: 'key-ad-send1' }, auth: true }]);
});

test('앱을 껐다 켜도(새 SyncQueue + 같은 저장) 남은 판을 같은 키로 보낸다', async () => {
  const first = setup();
  first.failures.push(offline());
  await first.queue.start();
  first.queue.enqueue(run('key-hhhh1', 65));
  await settle();
  const stored = JSON.stringify(first.saved());

  const second = setup({ stored });
  await second.queue.start();
  assert.equal(second.states[0].pendingCoins, 65, '켜자마자 못 보낸 코인이 보인다');
  assert.equal(await second.queue.flush(), true);
  assert.equal(second.sent.length, 1);
  assert.equal(second.sent[0].kind === 'run' && second.sent[0].key, 'key-hhhh1');
});

test('readQueue: 깨진 JSON, 배열이 아닌 값, 모르는 kind, 키가 없는 판은 버리고 맞는 항목은 남긴다', () => {
  assert.deepEqual(readQueue(null), []);
  assert.deepEqual(readQueue('{broken'), []);
  assert.deepEqual(readQueue('{"kind":"run"}'), []);
  assert.deepEqual(readQueue(42), []);
  const good = run('key-iiii1');
  const items = [
    good,
    { kind: 'attendance', gameId: 'pinball' }, // 옛 대기열의 모르는 종류
    { kind: 'run', report: { board: 'pinball', score: 1, coins: 1 } }, // 옛 모양: 키가 없다
    { ...good, key: 'bad key!' },
    { ...good, report: { boardId: 'pinball', coins: -1 } },
    { ...good, expected: 'ten' },
    { kind: 'settings', patch: { sound: false, extra: 1 } },
    { kind: 'settings', patch: { sound: 'no' } },
    { kind: 'settings', patch: {} },
    { kind: 'equip', gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' },
    { kind: 'equip', gameId: 'pinball', slot: 'ball' },
    ad('key-ad-iii1'),
    { kind: 'ad_reward', key: 'bad key!', coins: 100 },
    { kind: 'ad_reward', key: 'key-ad-iii2' },
    { kind: 'ad_reward', key: 'key-ad-iii3', coins: -1 },
    null,
    'text',
  ];
  assert.deepEqual(readQueue(JSON.stringify(items)), [
    good,
    { kind: 'settings', patch: { sound: false } },
    { kind: 'equip', gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' },
    ad('key-ad-iii1'),
  ]);
  // 이미 풀어낸 배열도 받는다. day와 gameVersion이 없던 판은 null로 읽는다
  const { day: _day, gameVersion: _v, value: _value, ...noDay } = good as Extract<QueueOp, { kind: 'run' }>;
  assert.deepEqual(readQueue([noDay]), [{ ...good, day: null, gameVersion: null, value: null }]);
  // 기록 값은 숫자나 null만 (기기에서만 쓰는 값이라 서버에 보내지 않는다)
  assert.deepEqual(readQueue([{ ...good, value: 'x' }]), [{ ...good, value: null }]);
});

test('깨진 저장값으로 시작해도 죽지 않고 빈 대기열이다', async () => {
  for (const stored of ['{broken', '"x"', 'null', JSON.stringify({ kind: 'run' }), undefined]) {
    const t = setup({ stored });
    await t.queue.start();
    assert.deepEqual(t.queue.state(), { size: 0, pendingCoins: 0, sending: false, waiting: false });
  }
  // 저장소를 읽다가 던져도
  const broken = new SyncQueue({
    send: async () => ({}),
    retryable: keepForRetry,
    tooFast: isTooFast,
    load: async () => {
      throw new Error('읽기 실패');
    },
    save: async () => undefined,
    schedule: () => undefined,
    onSent: () => undefined,
    onDropped: () => undefined,
    onChange: () => undefined,
  });
  await broken.start();
  assert.equal(broken.state().size, 0);
});

test('clear 뒤에는 보낼 것이 없고 저장된 대기열도 비어 있다', async () => {
  const t = setup();
  t.failures.push(offline());
  await t.queue.start();
  t.queue.enqueue(run('key-jjjj1'));
  t.queue.enqueue(run('key-jjjj2'));
  await settle();
  await t.queue.clear();
  assert.deepEqual(t.saved(), []);
  assert.deepEqual(t.queue.state(), { size: 0, pendingCoins: 0, sending: false, waiting: false });
  // 예약돼 있던 다시 보내기가 돌아도 보낼 것이 없다
  for (const timer of t.timers.splice(0)) timer.fn();
  await settle();
  assert.equal(await t.queue.flush(), true);
  assert.equal(t.sent.length, 0);
});

test('clear는 보내는 중인 요청이 끝날 때까지 기다리고, 그 답은 반영하지 않는다 (내 기록 지우기 전)', async () => {
  let release: (() => void) | null = null;
  const t = setup({
    send: () =>
      new Promise((resolve) => {
        release = () => resolve({});
      }),
  });
  await t.queue.start();
  t.queue.enqueue(run('key-kkkk1'));
  t.queue.enqueue(run('key-kkkk2'));
  await settle();
  let cleared = false;
  const clearing = t.queue.clear().then(() => (cleared = true));
  await settle();
  assert.equal(cleared, false, '보내는 중인 판이 끝나기 전에는 끝나지 않는다');
  release!();
  await clearing;
  assert.equal(t.answered.length, 0, '지운 뒤에 온 답은 알리지 않는다');
  assert.deepEqual(t.saved(), []);
  assert.equal(t.queue.state().size, 0);
});

test('sentCount는 서버가 받은 항목 수다 (내 상태를 받는 사이에 보낸 것이 있었는지 알려고)', async () => {
  const t = setup();
  await t.queue.start();
  assert.equal(t.queue.sentCount(), 0);
  t.queue.enqueue(run('key-llll1'));
  await t.queue.flush();
  assert.equal(t.queue.sentCount(), 1);
  assert.deepEqual(t.queue.ops(), []);
});

test('연결이 돌아와 보낸 뒤 too_fast면 낡은 긴 예약을 기다리지 않고 3.5초 뒤에 다시 보낸다', async () => {
  const t = setup();
  await t.queue.start();
  t.failures.push(offline());
  t.queue.enqueue(run('key-mmmm1'));
  await settle();
  assert.equal(t.timers.length, 1, '연결 없음: 다시 보내기를 예약했다');
  t.queue.enqueue(run('key-mmmm2'));
  // 앱이 앞으로 돌아와 바로 보낸다: 첫 판은 들어가고 둘째 판은 3초 규칙에 걸린다
  t.failures.push(undefined, rejected(429, 'too_fast'));
  assert.equal(await t.queue.flush(), false);
  assert.equal(t.sent.length, 1);
  assert.deepEqual(
    t.timers.map((x) => x.ms),
    [3000, TOO_FAST_DELAY_MS],
  );
  // 낡은 예약은 돌아도 아무것도 하지 않고, 새 예약이 보낸다
  t.timers.shift()!.fn();
  await settle();
  assert.equal(t.sent.length, 1);
  t.timers.shift()!.fn();
  await settle();
  await settle();
  assert.equal(t.sent.length, 2);
});

test('저장은 항목이 바뀔 때만 한다 (보내는 중·기다림만 바뀐 것은 쓰지 않는다)', async () => {
  let saves = 0;
  const queue = new SyncQueue({
    send: async () => ({}),
    retryable: keepForRetry,
    tooFast: isTooFast,
    load: async () => null,
    save: async () => {
      saves++;
    },
    schedule: () => undefined,
    onSent: () => undefined,
    onDropped: () => undefined,
    onChange: () => undefined,
  });
  await queue.start();
  const afterStart = saves;
  queue.enqueue(run('key-nnnn1'));
  await queue.flush();
  assert.equal(saves - afterStart, 2, '넣을 때 한 번, 보내서 뺄 때 한 번');
});

test('여러 곳에서 동시에 flush해도 항목마다 한 번씩만 보낸다 (느린 보내기·느린 저장)', async () => {
  const sent: string[] = [];
  const slow = () => new Promise((r) => setTimeout(r, 2));
  const queue = new SyncQueue({
    send: async (op) => {
      await slow();
      sent.push(op.kind === 'run' ? op.key : op.kind);
      return {};
    },
    retryable: keepForRetry,
    tooFast: isTooFast,
    load: async () => null,
    save: async () => {
      await slow();
    },
    schedule: () => undefined,
    onSent: () => undefined,
    onDropped: () => undefined,
    onChange: () => undefined,
  });
  await queue.start();
  queue.enqueue(run('key-oooo1'));
  queue.enqueue(run('key-oooo2'));
  const first = await Promise.all([queue.flush(), queue.flush(), queue.flush()]);
  assert.deepEqual(first, [true, true, true]);
  // 앞 고리가 저장을 마무리하는 동안 넣고 다시 flush
  queue.enqueue(run('key-oooo3'));
  const again = queue.flush();
  queue.enqueue(run('key-oooo4'));
  await Promise.all([again, queue.flush(), queue.flush()]);
  await queue.flush();
  assert.deepEqual(sent, ['key-oooo1', 'key-oooo2', 'key-oooo3', 'key-oooo4']);
});

test('clear는 걸어 둔 다시 보내기 예약도 거둔다 (다음 계정의 첫 실패가 3초부터)', async () => {
  const t = setup();
  await t.queue.start();
  t.failures.push(offline(), offline(), offline());
  t.queue.enqueue(run('key-pppp1'));
  await settle();
  t.timers.shift()!.fn();
  await settle();
  await settle();
  assert.equal(t.timers.at(-1)?.ms, 10000, '두 번 실패해 10초를 기다리는 중');
  await t.queue.clear();
  t.queue.enqueue(run('key-pppp2'));
  await settle();
  assert.equal(t.timers.at(-1)?.ms, 3000);
});

test('버린 항목을 알릴 때 남은 항목을 함께 준다 (기록을 다시 계산하려고)', async () => {
  const remaining: unknown[] = [];
  const t = setup();
  const queue = new SyncQueue({
    send: async (op) => {
      if (op.kind === 'run' && op.key === 'key-qqqq1') throw rejected(400, 'invalid_coins');
      return {};
    },
    retryable: keepForRetry,
    tooFast: isTooFast,
    load: async () => null,
    save: async () => undefined,
    schedule: () => undefined,
    onSent: () => undefined,
    onDropped: (_op, _error, rest) => remaining.push(rest.map((o) => (o.kind === 'run' ? o.key : o.kind))),
    onChange: () => undefined,
  });
  void t;
  queue.enqueue(run('key-qqqq1'));
  queue.enqueue(run('key-qqqq2'));
  await queue.start();
  await queue.flush();
  assert.deepEqual(remaining, [['key-qqqq2']]);
});

test('afterDrain: 고리 중에 다시 보낸 답(replayed)이나 버림이 있었으면 다 비운 뒤 한 번 부르고, flush가 그것까지 기다린다', async () => {
  const calls: Array<{ dropped: number; replayed: number }> = [];
  let answerReplayed = false;
  let failOnce: unknown = null;
  const queue = new SyncQueue({
    send: async () => {
      if (failOnce) {
        const e = failOnce;
        failOnce = null;
        throw e;
      }
      return { replayed: answerReplayed };
    },
    retryable: keepForRetry,
    tooFast: isTooFast,
    replayed: (answer) => (answer as { replayed?: boolean }).replayed === true,
    afterDrain: async (summary) => {
      await new Promise((r) => setTimeout(r, 2));
      calls.push(summary);
    },
    load: async () => null,
    save: async () => undefined,
    schedule: () => undefined,
    onSent: () => undefined,
    onDropped: () => undefined,
    onChange: () => undefined,
  });
  await queue.start();
  queue.enqueue(run('key-rrrr1'));
  await queue.flush();
  assert.deepEqual(calls, [], '보통 답만 왔으면 부르지 않는다');

  answerReplayed = true;
  queue.enqueue(run('key-rrrr2'));
  await queue.flush();
  assert.deepEqual(calls, [{ dropped: 0, replayed: 1 }]);

  // 연결 문제로 남은 동안에는 부르지 않고, 다 비운 고리에서 모아 부른다
  answerReplayed = false;
  failOnce = rejected(403, 'game_locked');
  queue.enqueue(run('key-rrrr3'));
  await queue.flush();
  assert.deepEqual(calls.at(-1), { dropped: 1, replayed: 0 });
  assert.equal(calls.length, 2);
});

test('whenIdle: 돌고 있는 고리(와 그 뒤의 다시 받기)가 끝날 때까지 기다린다. 돌고 있지 않으면 바로', async () => {
  let release: (() => void) | null = null;
  const t = setup({ send: () => new Promise((r) => (release = () => r({}))) });
  await t.queue.start();
  await t.queue.whenIdle();
  t.queue.enqueue(run('key-ssss1'));
  let idle = false;
  const waiting = t.queue.whenIdle().then(() => (idle = true));
  await settle();
  assert.equal(idle, false);
  release!();
  await waiting;
  assert.equal(t.queue.state().size, 0);
});

test('저장된 대기열을 읽지 못하면 덮어쓰지 않는다. 그사이 넣은 판은 다음에 읽힐 때 저장된 것과 합친다', async () => {
  const storedOp = run('key-tttt1', 40);
  let saved: string | null = JSON.stringify([storedOp]);
  let readBroken = true;
  let online = false;
  const sent: string[] = [];
  const queue = new SyncQueue({
    send: async (op) => {
      if (!online) throw offline();
      sent.push(op.kind === 'run' ? op.key : op.kind);
      return {};
    },
    retryable: keepForRetry,
    tooFast: isTooFast,
    load: async () => {
      if (readBroken) throw new Error('읽기 실패');
      return saved;
    },
    save: async (ops) => {
      saved = JSON.stringify(ops);
    },
    schedule: () => undefined,
    onSent: () => undefined,
    onDropped: () => undefined,
    onChange: () => undefined,
  });
  await queue.start();
  queue.enqueue(run('key-tttt2', 25));
  await queue.flush();
  // 읽지 못한 동안에는 저장하지 않는다: 저장된 판이 그대로다
  assert.deepEqual(readQueue(saved).map((o) => o.kind === 'run' && o.key), ['key-tttt1']);

  // 다음 flush에서 읽기가 되면 저장된 판을 앞에 합치고 저장한다
  readBroken = false;
  await queue.flush();
  assert.deepEqual(readQueue(saved).map((o) => o.kind === 'run' && o.key), ['key-tttt1', 'key-tttt2']);
  assert.equal(queue.state().pendingCoins, 65);
  online = true;
  assert.equal(await queue.flush(), true);
  assert.deepEqual(sent, ['key-tttt1', 'key-tttt2']);
  assert.deepEqual(readQueue(saved), []);
});

test('늦게 읽은 대기열과 그사이 넣은 광고 보상의 키가 같으면 하나만 남긴다 (연결되면 코인이 두 배로 보이지 않게)', async () => {
  let saved: string | null = JSON.stringify([ad('key-ad-late1'), run('key-late-run')]);
  let readBroken = true;
  const queue = new SyncQueue({
    send: async () => {
      throw offline();
    },
    retryable: keepForRetry,
    tooFast: isTooFast,
    load: async () => {
      if (readBroken) throw new Error('읽기 실패');
      return saved;
    },
    save: async (ops) => {
      saved = JSON.stringify(ops);
    },
    schedule: () => undefined,
    onSent: () => undefined,
    onDropped: () => undefined,
    onChange: () => undefined,
  });
  await queue.start();
  // 읽지 못한 동안 같은 키의 광고 보상과 새 광고 보상이 들어온다
  queue.enqueue(ad('key-ad-late1'));
  queue.enqueue(ad('key-ad-late2'));
  await queue.flush();
  // 다음 flush에서 읽기가 되면 저장된 것과 합친다
  readBroken = false;
  await queue.flush();
  assert.deepEqual(
    readQueue(saved).map((o) => (o.kind === 'run' || o.kind === 'ad_reward' ? `${o.kind}:${o.key}` : o.kind)),
    // 저장된 것 가운데 겹친 것은 빼고 앞에, 이번 실행에서 넣은 것은 뒤에
    ['run:key-late-run', 'ad_reward:key-ad-late1', 'ad_reward:key-ad-late2'],
  );
  assert.equal(queue.state().pendingCoins, 210, '판 10 + 광고 보상 둘(100씩)');
});

test('읽지 못한 채 clear하면 지우는 것이 뜻이라 빈 대기열을 저장한다', async () => {
  let saved: string | null = JSON.stringify([run('key-uuuu1')]);
  const queue = new SyncQueue({
    send: async () => ({}),
    retryable: keepForRetry,
    tooFast: isTooFast,
    load: async () => {
      throw new Error('읽기 실패');
    },
    save: async (ops) => {
      saved = JSON.stringify(ops);
    },
    schedule: () => undefined,
    onSent: () => undefined,
    onDropped: () => undefined,
    onChange: () => undefined,
  });
  await queue.start();
  await queue.clear();
  assert.equal(saved, '[]');
});

test('pause: 보내는 중인 것이 끝날 때까지 기다리고, 그 뒤로는 넣어도·예약이 와도·flush해도 보내지 않는다 (계정을 바꾸는 동안)', async () => {
  let release: (() => void) | null = null;
  const sent: string[] = [];
  const t = setup({
    send: (op) =>
      new Promise((resolve) => {
        sent.push((op as { key: string }).key);
        release = () => resolve({});
      }),
  });
  await t.queue.start();
  t.queue.enqueue(run('key-pppp1'));
  t.queue.enqueue(run('key-pppp2'));
  await settle();
  assert.deepEqual(sent, ['key-pppp1']);
  let paused = false;
  const pausing = t.queue.pause().then((resume) => {
    paused = true;
    return resume;
  });
  await settle();
  assert.equal(paused, false, '보내는 중인 판이 끝나기 전에는 멈췄다고 하지 않는다');
  release!();
  const resume = await pausing;
  await settle();
  assert.deepEqual(sent, ['key-pppp1'], '멈춘 뒤에는 다음 판을 보내지 않는다');
  t.queue.enqueue(run('key-pppp3'));
  assert.equal(await t.queue.flush(), false, '멈춘 동안 flush는 보내지 않고 남은 것이 있다고 답한다');
  await settle();
  assert.deepEqual(sent, ['key-pppp1']);
  assert.equal(t.queue.state().size, 2);

  // 다시 열면 남은 것을 보낸다. 두 번 불러도 한 번 연 것이다
  resume();
  resume();
  await settle();
  assert.deepEqual(sent, ['key-pppp1', 'key-pppp2']);
  release!();
  await settle();
  release!();
  await t.queue.whenIdle();
  assert.deepEqual(sent, ['key-pppp1', 'key-pppp2', 'key-pppp3']);
});

test('pause: 멈춘 동안에도 clear는 된다. 빈 대기열을 다시 열면 아무것도 보내지 않는다', async () => {
  const t = setup();
  await t.queue.start();
  const resume = await t.queue.pause();
  t.queue.enqueue(run('key-cccc1'));
  await t.queue.clear();
  resume();
  await t.queue.whenIdle();
  assert.equal(t.sent.length, 0);
  assert.deepEqual(t.saved(), []);
});

test('throttled: 판 사이 3초 규칙(too_fast)으로 간격을 두는 중이면 참이고, 연결 문제로 남은 것은 거짓이다 (연결·로그아웃이 기다릴지 알려고)', async () => {
  const t = setup();
  await t.queue.start();
  t.failures.push(rejected(429, 'too_fast'));
  t.queue.enqueue(run('key-tttt1'));
  t.queue.enqueue(run('key-tttt2'));
  assert.equal(await t.queue.flush(), false);
  assert.equal(t.queue.throttled(), true);
  t.timers.shift()!.fn();
  await t.queue.whenIdle();
  assert.equal(t.queue.state().size, 0);
  assert.equal(t.queue.throttled(), false, '다 보내면 내린다');

  t.failures.push(offline());
  t.queue.enqueue(run('key-tttt3'));
  assert.equal(await t.queue.flush(), false);
  assert.equal(t.queue.throttled(), false, '연결이 없어 남은 것은 간격이 아니다');
  assert.equal(t.queue.state().waiting, true);
});
