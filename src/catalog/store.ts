import type { ApiClient, Catalog } from '../api/index.ts';
import type { KeyValueStore } from '../platform/types.ts';
import { createStore, type Store } from '../ui/store.ts';
import { readCatalog } from './rules.ts';
import { BUILTIN_CATALOG } from './snapshot.ts';

/**
 * 서버 목록과 그 보관 (스펙 5.8). 받은 목록은 기기에 두고(`arcade-box.catalog`), 없으면 묶음에 넣은 목록을 쓴다.
 * `fetchedAt`은 받은 때(기기 시계, ms)이고 다시 받을 때를 정하는 데만 쓴다. 날짜 판단에는 쓰지 않는다.
 */
export interface CatalogState {
  catalog: Catalog;
  fetchedAt: number | null;
}

export const CATALOG_KEY = 'arcade-box.catalog';

export const catalogStore: Store<CatalogState> = createStore<CatalogState>({ catalog: BUILTIN_CATALOG, fetchedAt: null });

/** 켤 때: 저장된 목록을 편다. 없거나 깨져 있으면 묶음에 넣은 목록이다 */
export async function loadCatalog(storage: KeyValueStore): Promise<void> {
  let state: CatalogState = { catalog: BUILTIN_CATALOG, fetchedAt: null };
  try {
    const raw = await storage.getItem(CATALOG_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as { catalog?: unknown; fetchedAt?: unknown };
      const catalog = readCatalog(saved?.catalog);
      if (catalog) state = { catalog, fetchedAt: typeof saved.fetchedAt === 'number' && Number.isFinite(saved.fetchedAt) ? saved.fetchedAt : null };
    }
  } catch {
    // 깨진 JSON, 읽기 실패: 묶음에 넣은 목록으로 시작한다
  }
  catalogStore.set(state);
}

/** 목록을 받아 저장하고 편다. 연결이 없거나 답의 모양이 틀리면 false이고 지금 목록은 그대로다 (던지지 않는다) */
export async function refreshCatalog(deps: { api: ApiClient; storage: KeyValueStore; now: () => number }): Promise<boolean> {
  try {
    const catalog = readCatalog(await deps.api.get<unknown>('/v2/catalog'));
    if (!catalog) return false;
    const state = { catalog, fetchedAt: deps.now() };
    catalogStore.set(state);
    await deps.storage.setItem(CATALOG_KEY, JSON.stringify(state)).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}
