import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ApiError, type ApiClient } from '../../src/api/index.ts';
import { entitlementStore } from '../../src/entitlement/index.ts';
import { purchase } from '../../src/shop/index.ts';
import { emitLocalReset } from '../../src/sync/index.ts';
import { INITIAL_WALLET, walletStore } from '../../src/wallet/index.ts';

/**
 * 코인으로 사기 (스펙 5.8): 대기열을 먼저 비우고(방금 번 코인이 반영되게) → POST /v2/shop/purchase → 내 상태 다시 받기.
 * 대기열에 넣지 않는다: 연결이 없으면 그 자리에서 알린다.
 */

function setup(answer: () => Promise<unknown>, opts: { balanceAfterRefresh?: number } = {}) {
  const calls: string[] = [];
  const bodies: unknown[] = [];
  let balance = 4250;
  const no = () => Promise.reject(new Error('부르지 않는다'));
  const api: ApiClient = {
    get: no,
    put: no,
    del: no,
    async post<T>(path: string, body?: unknown, o?: { auth?: boolean }) {
      calls.push(`post ${path}${o?.auth ? ' auth' : ''}`);
      bodies.push(body);
      return (await answer()) as T;
    },
  };
  const deps = {
    api,
    queue: {
      async flush() {
        calls.push('flush');
        return true;
      },
    },
    async refreshMe() {
      calls.push('refreshMe');
      if (opts.balanceAfterRefresh !== undefined) balance = opts.balanceAfterRefresh;
      return true;
    },
    balance: () => balance,
  };
  return { deps, calls, bodies };
}

const input = { productId: 'game.minesweeper', price: 3000, key: 'buy-key-0001' };

afterEach(() => {
  emitLocalReset();
  // 이 파일은 저장소를 내 상태에 잇지 않으므로 직접 처음 상태로 돌린다
  entitlementStore.set({ owned: [], equipped: [] });
  walletStore.set(INITIAL_WALLET);
});

test('purchase: 대기열을 먼저 비운 다음에 보낸다 (부른 차례를 확인)', async () => {
  const { deps, calls, bodies } = setup(async () => ({ orderId: 'o1', productId: 'game.minesweeper', balance: 1250, replayed: false }));
  await purchase(input, deps);
  assert.deepEqual(calls, ['flush', 'post /v2/shop/purchase auth', 'refreshMe']);
  assert.deepEqual(bodies, [{ productId: 'game.minesweeper', idempotencyKey: 'buy-key-0001' }]);
});

test('purchase: 되면 done과 서버가 준 잔액, 그리고 내 상태를 다시 받는다 (받기 전에도 산 것과 잔액이 바로 보인다)', async () => {
  const { deps, calls } = setup(async () => ({ orderId: 'o1', productId: 'game.minesweeper', balance: 1250, replayed: false }));
  deps.refreshMe = async () => {
    calls.push('refreshMe');
    // 다시 받기가 연결 문제로 실패해도
    return false;
  };
  assert.deepEqual(await purchase(input, deps), { kind: 'done', balance: 1250 });
  assert.ok(calls.includes('refreshMe'));
  assert.ok(entitlementStore.get().owned.includes('game.minesweeper'), '산 것은 바로 가진 것이다');
  assert.equal(walletStore.get().confirmed, 1250);
});

test('purchase: 409 insufficient_coins면 short이고 shortBy는 다시 받은 잔액으로 계산한다', async () => {
  const { deps, calls } = setup(() => Promise.reject(new ApiError(409, 'insufficient_coins', '코인이 모자라요')), { balanceAfterRefresh: 1250 });
  assert.deepEqual(await purchase(input, deps), { kind: 'short', shortBy: 1750 });
  assert.deepEqual(calls, ['flush', 'post /v2/shop/purchase auth', 'refreshMe']);
});

test('purchase: 409 already_owned면 내 상태를 다시 받고 done', async () => {
  const { deps, calls } = setup(() => Promise.reject(new ApiError(409, 'already_owned', '이미 가지고 있어요')), { balanceAfterRefresh: 4250 });
  assert.deepEqual(await purchase(input, deps), { kind: 'done', balance: 4250 });
  assert.equal(calls.at(-1), 'refreshMe');
  assert.ok(entitlementStore.get().owned.includes('game.minesweeper'));
});

test('purchase: 409 not_for_sale과 404는 unavailable', async () => {
  for (const err of [new ApiError(409, 'not_for_sale', 'x'), new ApiError(404, 'not_found', 'x')]) {
    const { deps } = setup(() => Promise.reject(err));
    assert.deepEqual(await purchase(input, deps), { kind: 'unavailable' }, err.code);
  }
});

test('purchase: 연결 실패면 offline, 그 밖의 실패와 모양이 틀린 답은 error (산 것으로 하지 않는다)', async () => {
  for (const [answer, kind] of [
    [() => Promise.reject(new ApiError(0, 'network', 'x')), 'offline'],
    [() => Promise.reject(new ApiError(502, 'bad_response', 'x')), 'offline'],
    [() => Promise.reject(new ApiError(500, 'internal', 'x')), 'error'],
    [async () => ({ orderId: 'o1' }), 'error'],
  ] as const) {
    const { deps } = setup(answer);
    assert.deepEqual(await purchase(input, deps), { kind }, kind);
    assert.ok(!entitlementStore.get().owned.includes('game.minesweeper'));
  }
});
