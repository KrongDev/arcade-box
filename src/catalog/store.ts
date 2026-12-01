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

/**
 * 서버가 그 기능을 꺼 두었다고 답했다 (쓰는 도중 스위치를 끔, 403 feature_off): 받아 둔 목록의 그 스위치를 바로 끈 것으로 본다.
 * 목록을 바로 다시 받지 않는다: 목록은 60초 캐시(`Cache-Control: public, max-age=60`)라 곧바로 받으면 옛 값(켜짐)이 올 수 있다.
 * 저장하지 않고 받은 때(`fetchedAt`)도 그대로다: 다음에 받는 목록(오래됐을 때, 다시 켤 때)이 정한다
 */
export function markFeatureOff(name: keyof Catalog['features']): void {
  catalogStore.set((s) => ({ ...s, catalog: { ...s.catalog, features: { ...s.catalog.features, [name]: false } } }));
}
