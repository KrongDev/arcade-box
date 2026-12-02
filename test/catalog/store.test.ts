import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { ApiError, type ApiClient, type Catalog } from '../../src/api/index.ts';
import { BUILTIN_CATALOG, CATALOG_KEY, catalogStore, featureOn, loadCatalog, markFeatureOff, refreshCatalog } from '../../src/catalog/index.ts';
import { memoryStore } from '../helpers/memory-store.ts';

const api = (answer: () => Promise<unknown>): ApiClient => {
  const no = () => Promise.reject(new Error('부르지 않는다'));
  return { get: async <T>() => (await answer()) as T, post: no, put: no, del: no };
};

const SMALL: Catalog = { serverDate: '2026-11-27', features: { ads: true, kakaoLogin: false }, games: [BUILTIN_CATALOG.games[0]], products: [] };

beforeEach(() => catalogStore.set({ catalog: BUILTIN_CATALOG, fetchedAt: null }));

test('처음 켰을 때 저장된 목록이 없거나 깨져 있으면 묶음에 넣은 목록을 쓴다', async () => {
  for (const raw of [undefined, '{broken', '"x"', JSON.stringify({ catalog: { games: 'x' }, fetchedAt: 1 })]) {
    catalogStore.set({ catalog: SMALL, fetchedAt: 5 });
    await loadCatalog(memoryStore(raw === undefined ? {} : { [CATALOG_KEY]: raw }));
    assert.deepEqual(catalogStore.get(), { catalog: BUILTIN_CATALOG, fetchedAt: null }, String(raw));
  }
});

test('refreshCatalog: 받으면 저장하고, 다음에 켤 때 저장된 목록을 쓴다', async () => {
  const storage = memoryStore();
  assert.equal(await refreshCatalog({ api: api(async () => ({ ...SMALL, extra: 1 })), storage, now: () => 1000 }), true);
  assert.deepEqual(catalogStore.get(), { catalog: SMALL, fetchedAt: 1000 });
  catalogStore.set({ catalog: BUILTIN_CATALOG, fetchedAt: null });
  await loadCatalog(storage);
  assert.deepEqual(catalogStore.get(), { catalog: SMALL, fetchedAt: 1000 });
});

test('refreshCatalog: 연결이 없거나 답의 모양이 틀리면 false이고 지금 목록은 그대로다', async () => {
  const storage = memoryStore();
  assert.equal(await refreshCatalog({ api: api(() => Promise.reject(new ApiError(0, 'network', 'x'))), storage, now: () => 1 }), false);
  assert.equal(await refreshCatalog({ api: api(async () => '<html>'), storage, now: () => 1 }), false);
  assert.deepEqual(catalogStore.get(), { catalog: BUILTIN_CATALOG, fetchedAt: null });
  assert.equal(storage.writes.length, 0);
});

test('markFeatureOff: 서버가 403 feature_off로 답하면 받아 둔 목록의 그 스위치만 끈 것으로 본다 (다시 받을 때까지, 받은 때는 그대로)', () => {
  const on = { ...BUILTIN_CATALOG, features: { ads: true, kakaoLogin: true } };
  catalogStore.set({ catalog: on, fetchedAt: 1234 });
  markFeatureOff('ads');
  assert.deepEqual(catalogStore.get().catalog.features, { ads: false, kakaoLogin: true });
  assert.equal(featureOn(catalogStore.get().catalog, 'ads'), false, '광고 카드가 바로 사라진다');
  assert.equal(catalogStore.get().fetchedAt, 1234, '목록을 새로 받은 것이 아니다 (다음에 받을 때를 바꾸지 않는다)');
  assert.deepEqual(catalogStore.get().catalog.games, on.games, '다른 것은 그대로다');
  markFeatureOff('kakaoLogin');
  assert.deepEqual(catalogStore.get().catalog.features, { ads: false, kakaoLogin: false });
});
