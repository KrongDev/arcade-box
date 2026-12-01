import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { ApiClient } from '../../src/api/index.ts';
import { bindReward, claimAttendance, rewardStore } from '../../src/reward/index.ts';
import { applyMe, emitLocalReset, emitSent, noteServerWrite, refreshMe, writeEpoch, type QueueOp } from '../../src/sync/index.ts';
import { bindWallet, walletStore } from '../../src/wallet/index.ts';
import { memoryStore } from '../helpers/memory-store.ts';
import { sampleMe } from '../helpers/sample-me.ts';

/**
 * 잔액을 쓰는 서버 답들의 차례 (스펙 2절 "화면의 코인이 올랐다가 줄면 실패"): 내 상태, 판의 답, 출석의 답, 구매의 답.
 * 한 요청이 가는 동안 다른 쓰기가 서버에 닿았으면 그 답의 잔액은 낡았을 수 있어 쓰지 않고 내 상태를 다시 받는다.
 */

afterEach(() => emitLocalReset());

/** 지갑의 확인된 코인이 바뀐 차례를 모은다 */
function watchConfirmed(t: { after(fn: () => void): void }): number[] {
  const seen = [walletStore.get().confirmed];
  t.after(walletStore.subscribe(() => {
    if (walletStore.get().confirmed !== seen.at(-1)) seen.push(walletStore.get().confirmed);
  }));
  return seen;
}

const increasing = (xs: number[]) => xs.every((x, i) => i === 0 || x >= xs[i - 1]);

/** GET /v2/me는 붙잡아 둘 수 있고, 출석은 바로 답한다 */
function server(state: { balance: number; claimed: boolean }) {
  const gates: Array<() => void> = [];
  let hold = false;
  const no = () => Promise.reject(new Error('부르지 않는다'));
  const api: ApiClient = {
    async get<T>() {
      // 요청을 받은 그 순간의 서버 상태로 답을 만들어 두고, 붙잡혀 있으면 늦게 돌려준다
      const answer = sampleMe({ balance: state.balance, rewards: { attendanceClaimedToday: state.claimed, adRewardsLeft: 0, adRewardCoins: 100 } });
      if (hold) await new Promise<void>((r) => gates.push(r));
      return answer as T;
    },
    async post<T>() {
      state.balance += 50;
      state.claimed = true;
      return { coins: 50, balance: state.balance, replayed: false } as T;
    },
    put: no,
    del: no,
  };
  return { api, gates, setHold: (v: boolean) => (hold = v) };
}

test('먼저 출발한 GET /v2/me가 출석 뒤에 와도 확인된 코인과 받음 표시를 되돌리지 않는다 (다시 받아 새 값을 편다)', async (t) => {
  const offs = [bindWallet(), bindReward()];
  t.after(() => offs.forEach((off) => off()));
  applyMe(sampleMe({ balance: 1000 }));
  const state = { balance: 1000, claimed: false };
  const s = server(state);
  const seen = watchConfirmed(t);

  s.setHold(true);
  const refreshing = refreshMe({ api: s.api, storage: memoryStore() });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(await claimAttendance({ api: s.api, newKey: () => 'order-key-1' }), { kind: 'done', coins: 50 });
  assert.equal(walletStore.get().confirmed, 1050);
  // 붙잡아 둔 GET(출석 전의 상태)을 푼다. 다시 받는 GET은 바로 답한다
  s.setHold(false);
  s.gates.splice(0).forEach((go) => go());
  assert.equal(await refreshing, true);
  assert.equal(walletStore.get().confirmed, 1050);
  assert.equal(rewardStore.get().attendanceClaimedToday, true, '받음 표시가 되돌아가지 않는다');
  assert.ok(increasing(seen), `코인이 줄지 않는다: ${seen.join(' → ')}`);
});

test('refreshMe: 세 번 모두 그사이 쓰기가 끼면 펴지 않고, 나중에 다시 받게 한다 (결국 서버 값과 같아진다)', async (t) => {
  const offs = [bindWallet(), bindReward()];
  t.after(() => offs.forEach((off) => off()));
  applyMe(sampleMe({ balance: 1000 }));
  const seen = watchConfirmed(t);
  let gets = 0;
  let busy = true;
  const no = () => Promise.reject(new Error('부르지 않는다'));
  const api: ApiClient = {
    async get<T>() {
      gets++;
      const answer = sampleMe({ balance: 1000 });
      // 답이 오기 전에 매번 다른 쓰기(예: 다른 화면의 출석)가 끝난다
      if (busy) noteServerWrite(writeEpoch());
      return answer as T;
    },
    post: no,
    put: no,
    del: no,
  };
  walletStore.set((w) => ({ ...w, confirmed: 1050 }));
  const retry: { again: (() => void) | null } = { again: null };
  assert.equal(await refreshMe({ api, storage: memoryStore(), retryLater: (fn) => (retry.again = fn) }), false);
  assert.equal(gets, 3);
  assert.equal(walletStore.get().confirmed, 1050, '낡았을 수 있는 답은 펴지 않는다');
  assert.ok(retry.again, '다시 받을 길을 남긴다');
  // 다시 받을 때는 쓰기가 끝나 있다: 서버 값(1,050)이 된다
  busy = false;
  api.get = async <T,>() => sampleMe({ balance: 1050 }) as T;
  retry.again();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(walletStore.get().confirmed, 1050);
  assert.ok(increasing(seen), seen.join(' → '));
});

test('판의 답과 출석의 답이 서버가 반영한 차례와 거꾸로 와도 코인이 줄지 않는다', async (t) => {
  const offs = [bindWallet(), bindReward()];
  t.after(() => offs.forEach((off) => off()));
  applyMe(sampleMe({ balance: 1000 }));
  const seen = watchConfirmed(t);
  const runOp: QueueOp = { kind: 'run', key: 'order-run-1', report: { boardId: 'pinball', coins: 65, score: 100 }, expected: 65, day: '2026-11-27', gameVersion: null, value: 100 };
  // 둘 다 같은 때(쓰기 번호 e0)에 출발했다. 서버는 판(1,065) 다음 출석(1,115)을 반영했다
  const e0 = writeEpoch();
  const no = () => Promise.reject(new Error('부르지 않는다'));
  const api: ApiClient = { get: no, put: no, del: no, post: async <T,>() => ({ coins: 50, balance: 1115, replayed: false }) as T };
  // 출석의 답이 먼저 온다 (출발 뒤 다른 쓰기가 없었으니 쓴다)
  assert.equal((await claimAttendance({ api, newKey: () => 'order-key-2' })).kind, 'done');
  assert.equal(walletStore.get().confirmed, 1115);
  // 판의 답(1,065)이 늦게 온다: 그사이 다른 쓰기가 있었으니 잔액은 쓰지 않는다
  emitSent(runOp, { boardId: 'pinball', recordValue: 100, isBest: true, firstClear: false, coins: 65, coinsLeftToday: 1435, balance: 1065, replayed: false }, { fresh: noteServerWrite(e0) });
  assert.equal(walletStore.get().confirmed, 1115);
  assert.ok(increasing(seen), seen.join(' → '));
});

test('다시 보낸 출석의 답(replayed)은 잔액을 쓰지 않는다 (받음 표시만)', async (t) => {
  const offs = [bindWallet(), bindReward()];
  t.after(() => offs.forEach((off) => off()));
  applyMe(sampleMe({ balance: 1115 }));
  const no = () => Promise.reject(new Error('부르지 않는다'));
  const api: ApiClient = { get: no, put: no, del: no, post: async <T,>() => ({ coins: 50, balance: 1050, replayed: true }) as T };
  assert.deepEqual(await claimAttendance({ api, newKey: () => 'order-key-3' }), { kind: 'done', coins: 50 });
  assert.equal(walletStore.get().confirmed, 1115);
  assert.equal(rewardStore.get().attendanceClaimedToday, true);
});
