import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RunAnswer } from '../../src/api/index.ts';
import { applyMe, emitQueueChange, emitSent, type QueueOp } from '../../src/sync/index.ts';
import { bindWallet, walletStore } from '../../src/wallet/index.ts';
import { sampleMe } from '../helpers/sample-me.ts';

const runOp: QueueOp = { kind: 'run', key: 'key-wallet1', report: { boardId: 'pinball', coins: 65, score: 100 }, expected: 65, day: '2026-11-27', gameVersion: null };
const answer = (over: Partial<RunAnswer>): RunAnswer => ({ boardId: 'pinball', recordValue: 100, isBest: true, firstClear: false, coins: 65, coinsLeftToday: 1435, balance: 65, replayed: false, ...over });

test('지갑: 보이는 숫자는 서버가 확인한 잔액이고, 못 보낸 코인과 보내는 중·연결 없음은 대기열에서 온다', (t) => {
  const off = bindWallet();
  t.after(off);
  applyMe(sampleMe({ balance: 1000, runCoins: { earnedToday: 0, limit: 1500 } }));
  emitQueueChange({ size: 1, pendingCoins: 65, sending: true, waiting: false });
  assert.deepEqual(walletStore.get(), { confirmed: 1000, pending: 65, sending: true, online: true, today: { earned: 0, limit: 1500, date: '2026-11-27' } });
  emitQueueChange({ size: 1, pendingCoins: 65, sending: false, waiting: true });
  assert.equal(walletStore.get().online, false);
  assert.equal(walletStore.get().confirmed, 1000, '못 보낸 코인을 미리 더하지 않는다');
});

test('지갑: 판의 답(balance, coinsLeftToday)으로 잔액과 오늘 번 코인을 맞춘다', (t) => {
  const off = bindWallet();
  t.after(off);
  applyMe(sampleMe({ balance: 1000, runCoins: { earnedToday: 100, limit: 1500 } }));
  emitSent(runOp, answer({ coins: 65, balance: 1065, coinsLeftToday: 1335 }));
  assert.equal(walletStore.get().confirmed, 1065);
  assert.deepEqual(walletStore.get().today, { earned: 165, limit: 1500, date: '2026-11-27' });
  // 하루 상한이 없는 서버
  emitSent(runOp, answer({ balance: 1130, coinsLeftToday: null }));
  assert.equal(walletStore.get().today.limit, null);
  // 판이 아닌 것의 답은 지갑을 바꾸지 않는다
  emitSent({ kind: 'settings', patch: { sound: false } }, { settings: { sound: false, haptic: true } });
  assert.equal(walletStore.get().confirmed, 1130);
  // 모양이 틀린 답도 지갑을 망가뜨리지 않는다
  emitSent(runOp, { balance: 'x' });
  assert.equal(walletStore.get().confirmed, 1130);
});
