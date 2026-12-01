import type { Catalog, CatalogGame, CatalogProduct, Currency, Features, Ordering, ProductAccess, ProductKind } from '../api/index.ts';
import type { GameModule, ItemDef } from '../games/contract.ts';

/**
 * 서버 목록(`GET /v2/catalog`)의 규칙 (스펙 5.8). 가격과 판매 여부는 서버 목록이, 아이템의 모양은 게임 모듈이 정한다.
 * 서버가 낯선 값을 주면 그 항목만 건너뛴다 (Review Focus 4).
 */

const KINDS: readonly ProductKind[] = ['game', 'item', 'coin_pack'];
const ACCESS: readonly ProductAccess[] = ['everyone', 'purchase'];
const CURRENCIES: readonly Currency[] = ['COIN', 'KRW'];
const ORDERINGS: readonly Ordering[] = ['higher', 'lower'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isTextOrNull = (v: unknown): v is string | null => v === null || isText(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v);

function readGameProduct(v: unknown): CatalogGame['product'] | undefined {
  if (v === null) return null;
  if (!isObj(v) || !isText(v.id) || !oneOf(ACCESS, v.access)) return undefined;
  if (v.price === null) return { id: v.id, access: v.access, price: null };
  if (!isObj(v.price) || v.price.currency !== 'COIN' || !isAmount(v.price.amount)) return undefined;
  return { id: v.id, access: v.access, price: { currency: 'COIN', amount: v.price.amount } };
}

function readGame(v: unknown): CatalogGame | null {
  if (!isObj(v) || !isText(v.id) || v.id === '' || !isText(v.name) || typeof v.sortOrder !== 'number' || !Number.isFinite(v.sortOrder)) return null;
  // 게임 상품의 모양이 틀리면 살 수 있는지 알 수 없으니 그 게임을 뺀다
  const product = readGameProduct(v.product);
  if (product === undefined) return null;
  const boards: CatalogGame['boards'] = [];
  if (Array.isArray(v.boards)) {
    for (const b of v.boards) if (isObj(b) && isText(b.id) && isText(b.label) && oneOf(ORDERINGS, b.ordering)) boards.push({ id: b.id, label: b.label, ordering: b.ordering });
  }
  return {
    id: v.id,
    name: v.name,
    description: isText(v.description) ? v.description : '',
    iconUrl: isText(v.iconUrl) ? v.iconUrl : null,
    sortOrder: v.sortOrder,
    // 옛 답·옛 보관 목록에는 없다: 파는 상품의 id로 대신한다
    productId: isText(v.productId) && v.productId !== '' ? v.productId : (product?.id ?? null),
    product,
    boards,
  };
}

function readProduct(v: unknown): CatalogProduct | null {
  if (!isObj(v) || !isText(v.id) || v.id === '' || !oneOf(KINDS, v.kind) || !isText(v.name) || !oneOf(ACCESS, v.access)) return null;
  if (!isTextOrNull(v.gameId ?? null) || !isTextOrNull(v.slot ?? null) || !Array.isArray(v.prices)) return null;
  const prices: CatalogProduct['prices'] = [];
  for (const p of v.prices) {
    // 가격 하나라도 모양이 틀리면 그 상품을 뺀다 (얼마에 파는지 모르는 상품을 보여 주지 않는다)
    if (!isObj(p) || !oneOf(CURRENCIES, p.currency) || !isAmount(p.amount)) return null;
    prices.push({ currency: p.currency, amount: p.amount });
  }
  return {
    id: v.id,
    kind: v.kind,
    name: v.name,
    description: isText(v.description) ? v.description : '',
    iconUrl: isText(v.iconUrl) ? v.iconUrl : null,
    gameId: (v.gameId as string | null | undefined) ?? null,
    slot: (v.slot as string | null | undefined) ?? null,
    access: v.access,
    prices,
  };
}

/**
 * 서버 스위치를 읽는다 (광고·카카오 설계 5.5). 없거나(옛 서버·옛 보관 목록) 모양이 틀리면 꺼진 것으로 본다: 받아 둔 값이 없으면 꺼짐.
 * 스위치마다 따로 본다 (하나가 틀려도 다른 하나는 읽는다). 모르는 스위치는 무시한다
 */
function readFeatures(v: unknown): Features {
  if (!isObj(v)) return { ads: false, kakaoLogin: false };
  return { ads: v.ads === true, kakaoLogin: v.kakaoLogin === true };
}

/** 그 스위치가 켜져 있나. 목록(서버가 준 것, 없으면 기기에 받아 둔 것, 그것도 없으면 묶음에 넣은 것: 꺼짐)을 따른다 */
export function featureOn(catalog: Catalog, name: keyof Features): boolean {
  return catalog.features[name];
}

/** 서버 답이나 기기에 저장한 목록을 읽는다. 모양이 맞지 않는 게임·상품은 그 항목만 버리고, 모르는 필드는 무시한다 */
export function readCatalog(raw: unknown): Catalog | null {
  if (!isObj(raw) || !Array.isArray(raw.games) || !Array.isArray(raw.products)) return null;
  const games: CatalogGame[] = [];
  for (const g of raw.games) {
    const game = readGame(g);
    if (game) games.push(game);
  }
  const products: CatalogProduct[] = [];
  for (const p of raw.products) {
    const product = readProduct(p);
    if (product) products.push(product);
  }
  return { serverDate: isText(raw.serverDate) ? raw.serverDate : '', features: readFeatures(raw.features), games, products };
}

/** 보이는 게임: 묶음에 있으면서 서버 목록(live)에도 있는 게임, sortOrder 순 (스펙 5.5) */
export function visibleGames(modules: readonly { id: string }[], catalog: Catalog): CatalogGame[] {
  const inBundle = new Set(modules.map((m) => m.id));
  return catalog.games.filter((g) => inBundle.has(g.id)).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
}

/**
 * 그 게임을 할 수 있나 (스펙 5.8): 누구나 가진 게임이거나 그 게임의 game 상품을 가졌다.
 * 판매를 멈춰 목록에 가격이 없어도 가진 사람은 한다 (서버도 가진 사람의 판을 받는다). 메인 화면·상점 탭·순위표 탭이 함께 쓴다.
 */
export function canPlayGame(game: Pick<CatalogGame, 'product' | 'productId'>, isOwned: (productId: string) => boolean): boolean {
  if (game.product?.access === 'everyone') return true;
  return game.productId !== null && isOwned(game.productId);
}

/** 그 게임을 사는 상품. 누구나 가진 게임은 everyone이고 가격이 없다. 상품이 없으면 null */
export function gameOffer(catalog: Catalog, gameId: string): { productId: string; everyone: boolean; price: number | null } | null {
  const product = catalog.games.find((g) => g.id === gameId)?.product;
  if (!product) return null;
  const everyone = product.access === 'everyone';
  return { productId: product.id, everyone, price: everyone ? null : (product.price?.amount ?? null) };
}

/** 누구나 가진 상품 (보유 행이 없어도 가진 것) */
export function everyoneSet(catalog: Catalog): Set<string> {
  const out = new Set<string>();
  for (const p of catalog.products) if (p.access === 'everyone') out.add(p.id);
  for (const g of catalog.games) if (g.product?.access === 'everyone') out.add(g.product.id);
  return out;
}

export interface ShopEntry {
  item: ItemDef;
  /** 서버 목록에 있으면 서버 이름, 없으면 모듈 이름 */
  name: string;
  /** 코인 가격. 목록에 없거나 누구나 가진 것이면 null */
  price: number | null;
  everyone: boolean;
  owned: boolean;
  /** 코인으로 살 수 있다 */
  forSale: boolean;
}

/**
 * 상점에 보일 아이템 (스펙 5.8): 게임 모듈에 모양이 있는 아이템 가운데 서버 목록에 있거나 내가 가진 것, 모듈 순서대로.
 * 서버가 숨긴 유료 아이템은 목록에 없어서, 운영자가 지급한 사람에게만 "가진 것"으로 보인다 (살 수는 없다).
 */
export function shopEntries(module: Pick<GameModule, 'id' | 'items'>, catalog: Catalog, isOwned: (productId: string) => boolean): ShopEntry[] {
  const out: ShopEntry[] = [];
  for (const item of module.items) {
    const product = catalog.products.find((p) => p.id === item.id && p.kind === 'item');
    const owned = isOwned(item.id);
    if (!product && !owned) continue;
    const everyone = product?.access === 'everyone';
    const price = product && !everyone ? (product.prices.find((p) => p.currency === 'COIN')?.amount ?? null) : null;
    out.push({ item, name: product?.name ?? item.name, price, everyone, owned, forSale: price !== null && !owned });
  }
  return out;
}

/** 목록을 다시 받을 때가 됐나: 받은 적이 없거나 10분이 넘었으면 참 (기기 시계가 뒤로 갔어도 참) */
export const STALE_MS = 10 * 60 * 1000;
export function isStale(fetchedAt: number | null, now: number): boolean {
  return fetchedAt === null || now < fetchedAt || now - fetchedAt > STALE_MS;
}

/** 순위표의 순서 (목록의 boards[].ordering). 목록에 없는 순위표는 높을수록 좋은 것으로 본다 */
export function boardOrdering(catalog: Catalog, boardId: string): Ordering {
  for (const g of catalog.games) {
    const board = g.boards.find((b) => b.id === boardId);
    if (board) return board.ordering;
  }
  return 'higher';
}
