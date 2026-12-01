import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SYNC_LABEL, syncStatusOf } from '../../src/settings/index.ts';

/**
 * 설정의 '기록 저장' (스펙 5.7). 대기열(못 보낸 것, 보내는 중, 연결 문제로 기다림)과 마지막 요청이 서버에 닿았는지로 정한다.
 * 메인 화면의 코인 표시와 같은 지갑 상태(WalletState)를 본다.
 */

const base = { online: true, pending: 0, sending: false, reached: true };

test('보낼 것이 없고 마지막 요청이 서버에 닿았으면 서버와 맞춰져 있다', () => {
  assert.equal(syncStatusOf(base), 'synced');
  assert.equal(SYNC_LABEL.synced, '서버와 맞춰져 있어요');
});

test('보낼 것이 없어도 마지막 요청이 서버에 닿지 못했으면 맞춰져 있다고 하지 않는다', () => {
  const status = syncStatusOf({ ...base, reached: false });
  assert.equal(status, 'unreachable');
  assert.notEqual(SYNC_LABEL[status], SYNC_LABEL.synced);
  assert.equal(SYNC_LABEL[status], '서버에 연결되지 않았어요 · 연결되면 맞춰요');
});

test('못 보낸 것이 있으면 보내는 중, 연결 문제로 기다리면 연결되지 않음 (닿았는지보다 먼저 본다)', () => {
  assert.equal(syncStatusOf({ ...base, pending: 65 }), 'sending');
  assert.equal(syncStatusOf({ ...base, sending: true, reached: false }), 'sending');
  assert.equal(syncStatusOf({ ...base, online: false, pending: 65 }), 'offline');
  assert.equal(syncStatusOf({ ...base, online: false, pending: 65, reached: false }), 'offline');
});
