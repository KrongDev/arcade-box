import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RunAnswer } from '../../src/api/index.ts';
import { applyMe, emitQueueChange, emitReach, emitSent, type QueueOp } from '../../src/sync/index.ts';
import { bindWallet, INITIAL_WALLET, walletStore } from '../../src/wallet/index.ts';
import { sampleMe } from '../helpers/sample-me.ts';

const runOp: QueueOp = { kind: 'run', key: 'key-wallet1', report: { boardId: 'pinball', coins: 65, score: 100 }, expected: 65, day: '2026-11-27', gameVersion: null, value: 100 };
const answer = (over: Partial<RunAnswer>): RunAnswer => ({ boardId: 'pinball', recordValue: 100, isBest: true, firstClear: false, coins: 65, coinsLeftToday: 1435, balance: 65, replayed: false, ...over });

test('지갑: 보이는 숫자는 서버가 확인한 잔액이고, 못 보낸 코인과 보내는 중·연결 없음은 대기열에서 온다', (t) => {
  const off = bindWallet();
  t.after(off);
  applyMe(sampleMe({ balance: 1000, runCoins: { earnedToday: 0, limit: 1500 } }));
  emitQueueChange({ size: 1, pendingCoins: 65, sending: true, waiting: false });
  assert.deepEqual(walletStore.get(), { confirmed: 1000, pending: 65, sending: true, online: true, reached: true, today: { earned: 0, limit: 1500, date: '2026-11-27', known: true } });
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
  assert.deepEqual(walletStore.get().today, { earned: 165, limit: 1500, date: '2026-11-27', known: true });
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

test('지갑: 다시 보낸 판의 답(replayed)은 처음 반영 때의 값이라 잔액·오늘 번 코인에 쓰지 않는다', (t) => {
  const off = bindWallet();
  t.after(off);
  applyMe(sampleMe({ balance: 115, runCoins: { earnedToday: 65, limit: 1500 } }));
  emitSent(runOp, answer({ balance: 65, coinsLeftToday: 1435, replayed: true }));
  assert.equal(walletStore.get().confirmed, 115);
  assert.equal(walletStore.get().today.earned, 65);
});

test('지갑: 판의 날짜가 지갑의 날짜와 다르면 남은 양을 쓰지 않는다 (잔액은 쓴다)', (t) => {
  const off = bindWallet();
  t.after(off);
  applyMe(sampleMe({ serverDate: '2026-11-28', balance: 100, runCoins: { earnedToday: 0, limit: 1500 } }));
  emitSent({ ...runOp, day: '2026-11-27' }, answer({ balance: 165, coinsLeftToday: 0 }));
  assert.equal(walletStore.get().confirmed, 165);
  assert.deepEqual(walletStore.get().today, { earned: 0, limit: 1500, date: '2026-11-28', known: true });
});

test('지갑: 켤 때 저장값으로 편 내 상태는 오늘이 언제인지 모른다(known 거짓). 다시 보낸 것이 아닌 판의 답을 받으면 안다', async (t) => {
  const off = bindWallet();
  t.after(off);
  const { loadCachedMe, STORAGE_KEYS } = await import('../../src/sync/index.ts');
  const { memoryStore } = await import('../helpers/memory-store.ts');
  await loadCachedMe(memoryStore({ [STORAGE_KEYS.me]: JSON.stringify(sampleMe({ serverDate: '2026-11-27', runCoins: { earnedToday: 1500, limit: 1500 } })) }));
  assert.deepEqual(walletStore.get().today, { earned: 1500, limit: 1500, date: null, known: false });
  emitSent({ ...runOp, day: null }, answer({ balance: 65, coinsLeftToday: 1435 }));
  assert.deepEqual(walletStore.get().today, { earned: 65, limit: 1500, date: null, known: true });
});

test('지갑: 판의 답에서 남은 양이 지갑이 아는 것보다 많으면 서버의 날이 바뀐 것이다: 날짜를 모름으로 두고 내 상태를 다시 받게 한다', async (t) => {
  const off = bindWallet();
  t.after(off);
  const { takeMeStale } = await import('../../src/sync/index.ts');
  takeMeStale();
  applyMe(sampleMe({ serverDate: '2026-11-27', balance: 1500, runCoins: { earnedToday: 1500, limit: 1500 } }));
  emitSent(runOp, answer({ coins: 65, balance: 1565, coinsLeftToday: 1435 }));
  assert.deepEqual(walletStore.get().today, { earned: 65, limit: 1500, date: null, known: true });
  assert.equal(walletStore.get().confirmed, 1565);
  assert.equal(takeMeStale(), true, '다시 받을 때라고 알린다');
  assert.equal(takeMeStale(), false, '한 번 가져가면 지운다');
});

test('지갑: 마지막 요청이 서버에 닿았는지(reached)는 서버 부르기의 알림에서 온다. 처음에는 닿은 것으로 본다', (t) => {
  const off = bindWallet();
  t.after(off);
  assert.equal(INITIAL_WALLET.reached, true);
  emitQueueChange({ size: 0, pendingCoins: 0, sending: false, waiting: false });
  emitReach(false);
  assert.equal(walletStore.get().reached, false);
  assert.equal(walletStore.get().online, true, '대기열의 연결 없음(메인 화면의 "연결되면 +N")은 따로 둔다');
  emitReach(true);
  assert.equal(walletStore.get().reached, true);
});
