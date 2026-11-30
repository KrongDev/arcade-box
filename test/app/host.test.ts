import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ApiError, type ApiClient } from '../../src/api/index.ts';
import { createGameHost, type HostDeps } from '../../src/app/host.ts';
import { BUILTIN_CATALOG, catalogStore } from '../../src/catalog/index.ts';
import { bindEntitlement, entitlementStore } from '../../src/entitlement/index.ts';
import { playStore } from '../../src/play/index.ts';
import { applyMe, createSyncQueue, emitLocalReset } from '../../src/sync/index.ts';
import { bindWallet, walletStore } from '../../src/wallet/index.ts';
import { memoryStore } from '../helpers/memory-store.ts';
import { sampleMe } from '../helpers/sample-me.ts';

/**
 * 게임 화면에 넘겨주는 GameHost를 도메인 저장소(지갑·보유·기록)로 만든다.
 * 한 판은 기기에 먼저 반영하고 대기열에 넣는다 (스펙 5.7).
 */

const offline: ApiClient = (() => {
  const fail = () => Promise.reject(new ApiError(0, 'network', 'x'));
  return { get: fail, post: fail, put: fail, del: fail };
})();

const SLOTS = [
  { id: 'table', name: '판', defaultItemId: 'pinball.table.classic' },
  { id: 'ball', name: '공', defaultItemId: 'pinball.ball.silver' },
];

function deps(over: Partial<HostDeps> = {}): HostDeps & { queue: ReturnType<typeof createSyncQueue> } {
  // 시작하지 않은 대기열: 넣기만 하고 보내지 않는다 (연결이 없는 것과 같다)
  const queue = createSyncQueue({ api: offline, storage: memoryStore(), schedule: () => undefined });
  let n = 0;
  return { queue, newKey: () => `host-key-${++n}`, gameVersion: 0, slots: SLOTS, ordering: (id) => (id === 'golf' ? 'lower' : 'higher'), ...over } as HostDeps & {
    queue: typeof queue;
  };
}

afterEach(() => {
  emitLocalReset();
  playStore.set({ server: {}, local: {} });
  catalogStore.set({ catalog: BUILTIN_CATALOG, fetchedAt: null });
});

test('createGameHost.coins: 지갑의 확인된 코인 (못 보낸 코인은 더하지 않는다)', (t) => {
  t.after(bindWallet());
  applyMe(sampleMe({ balance: 1250 }));
  const host = createGameHost('pinball', deps(), () => undefined);
  assert.equal(host.coins(), 1250);
  applyMe(sampleMe({ balance: 1300 }));
  assert.equal(host.coins(), 1300, '부를 때마다 지금 값을 읽는다');
});

test('createGameHost.finishRun: 대기열에 판을 넣고, 못 보낸 코인을 지갑의 pending에 더하고, 하루 상한을 미리 반영한 코인을 돌려준다', (t) => {
  t.after(bindWallet());
  applyMe(sampleMe({ balance: 1000, runCoins: { earnedToday: 1480, limit: 1500 } }));
  const d = deps({ gameVersion: 7 });
  const host = createGameHost('pinball', d, () => undefined);
  const out = host.finishRun({ report: { boardId: 'pinball', coins: 65, score: 900 }, value: 900 });
  assert.deepEqual(out, { coins: 20, capped: true, isBest: true, best: 900, isBestTime: false, bestSeconds: null, firstClear: false });
  assert.deepEqual(d.queue.ops(), [
    { kind: 'run', key: 'host-key-1', report: { boardId: 'pinball', coins: 65, score: 900 }, expected: 20, day: '2026-11-27', gameVersion: 7, value: 900 },
  ]);
  assert.equal(walletStore.get().pending, 20);
  assert.equal(walletStore.get().confirmed, 1000, '보이는 숫자는 미리 올리지 않는다');
  // 다음 판은 남은 양이 0이다
  const next = host.finishRun({ report: { boardId: 'pinball', coins: 30, score: 10 }, value: 10 });
  assert.deepEqual([next.coins, next.capped], [0, true]);
});

test('createGameHost.record: 기기 기록과 서버 기록 가운데 좋은 쪽', () => {
  playStore.set({
    server: { pinball: { best: 500, bestSeconds: null, cleared: false }, golf: { best: 40, bestSeconds: 30, cleared: true } },
    local: { pinball: { best: 700, bestSeconds: null, cleared: false }, golf: { best: 45, bestSeconds: 20, cleared: true } },
  });
  const host = createGameHost('pinball', deps(), () => undefined);
  assert.deepEqual(host.record('pinball'), { best: 700, bestSeconds: null, cleared: false });
  // 순서가 lower인 순위표는 작은 값이 좋다 (순서는 목록에서 온다)
  assert.deepEqual(host.record('golf'), { best: 40, bestSeconds: 20, cleared: true });
  assert.deepEqual(host.record('minesweeper.hard'), { best: null, bestSeconds: null, cleared: false });
});

test('createGameHost.equipped: 장착한 것이 없으면 기본 아이템, 가진 것을 장착했으면 그것, 가지지 않은 것이면 기본 아이템', (t) => {
  t.after(bindEntitlement());
  const host = createGameHost('pinball', deps(), () => undefined);
  assert.equal(host.equipped('table'), 'pinball.table.classic');
  applyMe(sampleMe({ owned: ['pinball.table.sunset'], equipped: [{ gameId: 'pinball', slot: 'table', productId: 'pinball.table.sunset' }, { gameId: 'pinball', slot: 'ball', productId: 'pinball.ball.gold' }] }));
  assert.equal(host.equipped('table'), 'pinball.table.sunset');
  assert.equal(host.equipped('ball'), 'pinball.ball.silver', '회수된 아이템은 기본 아이템으로');
  // 다른 게임의 장착은 보지 않는다
  entitlementStore.set({ owned: ['pinball.table.sunset'], equipped: [{ gameId: 'breakout', slot: 'table', productId: 'pinball.table.sunset' }] });
  assert.equal(host.equipped('table'), 'pinball.table.classic');
  // 모르는 자리면 던지지 않고 빈 글을 준다 (게임은 모르는 ID를 자기 기본 아이템으로 바꾼다)
  assert.equal(host.equipped('nope'), '');
});

test('exit는 넘겨준 나가기를 부른다', () => {
  let exited = 0;
  createGameHost('pinball', deps(), () => exited++).exit();
  assert.equal(exited, 1);
});
