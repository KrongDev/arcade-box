import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMe, createSyncQueue, onLocalReset, refreshMe, resetLocal, STORAGE_KEYS } from '../../src/sync/index.ts';
import { bindWallet, walletStore } from '../../src/wallet/index.ts';
import { memoryStore } from '../helpers/memory-store.ts';
import { sampleMe } from '../helpers/sample-me.ts';
import { ApiError, type ApiClient } from '../../src/api/index.ts';

const offlineApi: ApiClient = {
  get: () => Promise.reject(new ApiError(0, 'network', 'x')),
  post: () => Promise.reject(new ApiError(0, 'network', 'x')),
  put: () => Promise.reject(new ApiError(0, 'network', 'x')),
  del: () => Promise.reject(new ApiError(0, 'network', 'x')),
};

test('resetLocal: 계정이 바뀔 때 보관 자료(내 상태, 기록)와 대기열을 비우고 도메인에 알린다. 목록은 남긴다', async (t) => {
  const off = bindWallet();
  t.after(off);
  const storage = memoryStore({
    [STORAGE_KEYS.me]: JSON.stringify(sampleMe()),
    [STORAGE_KEYS.records]: '{}',
    'arcade-box.catalog': '{"games":[]}',
  });
  const queue = createSyncQueue({ api: offlineApi, storage, schedule: () => undefined });
  await queue.start();
  queue.enqueue({ kind: 'settings', patch: { sound: false } });
  applyMe(sampleMe({ balance: 500 }));
  assert.equal(walletStore.get().confirmed, 500);

  let resets = 0;
  const offReset = onLocalReset(() => resets++);
  t.after(offReset);
  await resetLocal({ storage, queue });

  assert.equal(queue.state().size, 0);
  assert.equal(storage.data.get(STORAGE_KEYS.me), undefined);
  assert.equal(storage.data.get(STORAGE_KEYS.records), undefined);
  assert.deepEqual(JSON.parse(storage.data.get(STORAGE_KEYS.queue) ?? '[]'), []);
  assert.equal(storage.data.get('arcade-box.catalog'), '{"games":[]}');
  assert.equal(resets, 1);
  assert.equal(walletStore.get().confirmed, 0, '지갑이 처음 상태로 돌아간다');
  assert.equal(walletStore.get().pending, 0);
});

test('resetLocal 전에 출발한 내 상태의 답(앞 계정)은 펴지 않고 새 계정의 것을 받는다 (앞 계정의 코인이 한순간도 보이지 않게)', async (t) => {
  const off = bindWallet();
  t.after(off);
  const storage = memoryStore();
  const queue = createSyncQueue({ api: offlineApi, storage, schedule: () => undefined });
  await queue.start();
  let release: (() => void) | null = null;
  let gets = 0;
  const api: ApiClient = {
    ...offlineApi,
    async get<T>() {
      gets++;
      if (gets === 1) {
        await new Promise<void>((r) => (release = r));
        return sampleMe({ userId: 'old-account', balance: 900 }) as T;
      }
      return sampleMe({ userId: 'new-account', balance: 7 }) as T;
    },
  };
  const refreshing = refreshMe({ api, storage, queue });
  await new Promise((r) => setTimeout(r, 0));
  await resetLocal({ storage, queue });
  const seen: number[] = [];
  const unsub = walletStore.subscribe(() => seen.push(walletStore.get().confirmed));
  t.after(unsub);
  release!();
  assert.equal(await refreshing, true);
  assert.ok(!seen.includes(900), `앞 계정의 잔액이 보였다: ${seen.join(',')}`);
  assert.equal(walletStore.get().confirmed, 7);
  assert.equal(JSON.parse(storage.data.get(STORAGE_KEYS.me) ?? '{}').userId, 'new-account');
});
