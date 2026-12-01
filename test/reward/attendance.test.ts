import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ApiError, type ApiClient } from '../../src/api/index.ts';
import { bindReward, canClaimAttendance, claimAttendance, rewardStore } from '../../src/reward/index.ts';
import { applyMe, emitLocalReset, writeEpoch } from '../../src/sync/index.ts';
import { bindWallet, walletStore } from '../../src/wallet/index.ts';
import { sampleMe } from '../helpers/sample-me.ts';

/** POST만 받는 가짜 서버. 보낸 본문을 남긴다 */
function fakeApi(answer: (body: unknown) => Promise<unknown>) {
  const sent: Array<{ path: string; body: unknown; auth: boolean }> = [];
  const no = () => Promise.reject(new Error('부르지 않는다'));
  const api: ApiClient = {
    get: no,
    put: no,
    del: no,
    async post<T>(path: string, body?: unknown, opts?: { auth?: boolean }) {
      sent.push({ path, body, auth: opts?.auth === true });
      return (await answer(body)) as T;
    },
  };
  return { api, sent };
}

let keys = 0;
const newKey = () => `attend-key-${++keys}`;

afterEach(() => emitLocalReset());

test('claimAttendance: 되면 done과 받은 코인, 409 already_claimed면 already, 연결 실패면 offline', async (t) => {
  const offs = [bindReward(), bindWallet()];
  t.after(() => offs.forEach((off) => off()));
  applyMe(sampleMe({ balance: 100 }));

  const ok = fakeApi(async () => ({ coins: 50, balance: 150, replayed: false }));
  assert.deepEqual(await claimAttendance({ api: ok.api, newKey }), { kind: 'done', coins: 50 });
  assert.equal(ok.sent[0].path, '/v2/me/attendance');
  assert.equal(ok.sent[0].auth, true);
  // 받은 뒤의 잔액이 보이는 숫자가 되고 버튼은 받음이 된다
  assert.equal(walletStore.get().confirmed, 150);
  assert.equal(rewardStore.get().attendanceClaimedToday, true);

  applyMe(sampleMe({ balance: 150 }));
  const already = fakeApi(() => Promise.reject(new ApiError(409, 'already_claimed', '오늘 출석 보상을 이미 받았어요')));
  assert.deepEqual(await claimAttendance({ api: already.api, newKey }), { kind: 'already' });
  assert.equal(rewardStore.get().attendanceClaimedToday, true);

  applyMe(sampleMe({ balance: 150 }));
  const offline = fakeApi(() => Promise.reject(new ApiError(0, 'network', '서버에 연결하지 못했어요')));
  assert.deepEqual(await claimAttendance({ api: offline.api, newKey }), { kind: 'offline' });
  assert.equal(rewardStore.get().attendanceClaimedToday, false, '연결이 없으면 받은 것으로 하지 않는다');
  assert.equal(walletStore.get().confirmed, 150);

  const broken = fakeApi(() => Promise.reject(new ApiError(500, 'internal', 'x')));
  assert.deepEqual(await claimAttendance({ api: broken.api, newKey }), { kind: 'error' });
  const odd = fakeApi(async () => '<html>');
  assert.deepEqual(await claimAttendance({ api: odd.api, newKey }), { kind: 'error' });
});

test('claimAttendance: 같은 누름을 다시 보낼 때 같은 키를 쓴다 (받은 뒤에는 새 키)', async (t) => {
  const offs = [bindReward(), bindWallet()];
  t.after(() => offs.forEach((off) => off()));
  let online = false;
  const { api, sent } = fakeApi(async () => {
    if (!online) throw new ApiError(0, 'network', 'x');
    return { coins: 50, balance: 50, replayed: false };
  });
  assert.equal((await claimAttendance({ api, newKey })).kind, 'offline');
  assert.equal((await claimAttendance({ api, newKey })).kind, 'offline');
  online = true;
  assert.equal((await claimAttendance({ api, newKey })).kind, 'done');
  const used = sent.map((s) => (s.body as { idempotencyKey: string }).idempotencyKey);
  assert.equal(used.length, 3);
  assert.equal(new Set(used).size, 1, '답을 받지 못한 누름은 같은 키로 다시 보낸다');
  // 다음 날의 누름은 새 키다
  applyMe(sampleMe({ serverDate: '2026-11-28' }));
  await claimAttendance({ api, newKey });
  assert.notEqual((sent[3].body as { idempotencyKey: string }).idempotencyKey, used[0]);
});

test('출석 버튼은 기기 날짜가 아니라 서버가 준 attendanceClaimedToday로 정한다 (기기 시계를 하루 앞으로 돌려도 같다)', (t) => {
  const off = bindReward();
  t.after(off);
  applyMe(sampleMe({ serverDate: '2026-11-27', rewards: { attendanceClaimedToday: true, adRewardsLeft: 0, adRewardCoins: 100 } }));
  assert.equal(canClaimAttendance(rewardStore.get()), false);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-28T09:00:00+09:00') });
  assert.equal(canClaimAttendance(rewardStore.get()), false, '기기 시계로는 다시 켜지지 않는다');
  // 서버가 날이 바뀌었다고 알려 줘야 다시 받을 수 있다
  applyMe(sampleMe({ serverDate: '2026-11-28', rewards: { attendanceClaimedToday: false, adRewardsLeft: 0, adRewardCoins: 100 } }));
  assert.equal(canClaimAttendance(rewardStore.get()), true);
});

test('claimAttendance: already_claimed도 서버 쓰기로 센다 (먼저 출발한 내 상태가 늦게 와 출석 카드가 "받기"로 돌아가지 않게)', async (t) => {
  const offs = [bindReward(), bindWallet()];
  t.after(() => offs.forEach((off) => off()));
  const before = writeEpoch();
  const already = fakeApi(() => Promise.reject(new ApiError(409, 'already_claimed', '오늘 출석 보상을 이미 받았어요')));
  assert.deepEqual(await claimAttendance({ api: already.api, newKey }), { kind: 'already' });
  assert.notEqual(writeEpoch(), before, '이미 받음도 서버의 상태를 알려 준 쓰기의 답이다');
});
