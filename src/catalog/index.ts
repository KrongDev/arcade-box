export { boardOrdering, canPlayGame, everyoneSet, featureOn, gameOffer, isStale, readCatalog, shopEntries, STALE_MS, visibleGames } from './rules.ts';
export type { ShopEntry } from './rules.ts';
export { BUILTIN_CATALOG } from './snapshot.ts';
export { CATALOG_KEY, catalogStore, loadCatalog, markFeatureOff, refreshCatalog } from './store.ts';
export type { CatalogState } from './store.ts';
export type { Catalog, CatalogGame, CatalogProduct } from '../api/index.ts';
