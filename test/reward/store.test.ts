import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMe, emitLocalReset } from '../../src/sync/index.ts';
import { bindReward, rewardStore } from '../../src/reward/index.ts';
import { sampleMe } from '../helpers/sample-me.ts';

test('출석: 받았는지는 서버가 준 attendanceClaimedToday와 서버 날짜로만 정한다', (t) => {
  const off = bindReward();
  t.after(off);
  assert.deepEqual(rewardStore.get(), { attendanceClaimedToday: false, adRewardsLeft: 0, adRewardCoins: 100, date: null });
  applyMe(sampleMe({ serverDate: '2026-11-27', rewards: { attendanceClaimedToday: true, adRewardsLeft: 3, adRewardCoins: 100 } }));
  assert.deepEqual(rewardStore.get(), { attendanceClaimedToday: true, adRewardsLeft: 3, adRewardCoins: 100, date: '2026-11-27' });
  emitLocalReset();
  assert.equal(rewardStore.get().attendanceClaimedToday, false);
});
