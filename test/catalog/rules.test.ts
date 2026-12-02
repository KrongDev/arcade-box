import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Catalog, CatalogGame, CatalogProduct } from '../../src/api/index.ts';
import type { ItemDef } from '../../src/games/contract.ts';
import { boardOrdering, canPlayGame, everyoneSet, featureOn, gameOffer, isStale, readCatalog, shopEntries, visibleGames } from '../../src/catalog/index.ts';

const game = (id: string, sortOrder: number, product: CatalogGame['product']): CatalogGame => ({
  id,
  name: `서버 ${id}`,
  description: '',
  iconUrl: null,
  sortOrder,
  productId: product?.id ?? null,
  product,
  boards: [{ id, label: id, ordering: 'higher' }],
});
const item = (id: string, over: Partial<CatalogProduct> = {}): CatalogProduct => ({
  id,
  kind: 'item',
  name: `서버 이름 ${id}`,
  description: '',
  iconUrl: null,
  gameId: id.split('.')[0],
  slot: id.split('.')[1],
  access: 'purchase',
  prices: [{ currency: 'COIN', amount: 1000 }],
  ...over,
});

const CATALOG: Catalog = {
  serverDate: '2026-11-27',
  features: { ads: false, kakaoLogin: false },
  games: [
    game('breakout', 3, { id: 'game.breakout', access: 'purchase', price: { currency: 'COIN', amount: 3000 } }),
    game('pinball', 1, { id: 'game.pinball', access: 'everyone', price: null }),
    game('minesweeper', 2, { id: 'game.minesweeper', access: 'purchase', price: { currency: 'COIN', amount: 3000 } }),
    game('newgame', 4, null),
  ],
  products: [
    { ...item('game.pinball', { kind: 'game', gameId: 'pinball', slot: null, access: 'everyone', prices: [] }) },
    item('pinball.ball.silver', { access: 'everyone', prices: [] }),
    item('pinball.ball.gold'),
    item('pinball.ball.notinmodule'),
  ],
};

const preview = () => ({ w: 1, h: 1, paths: [] });
const def = (id: string, name: string): ItemDef => ({ id, slot: id.split('.')[1], name, notes: [], preview });
const PINBALL = {
  id: 'pinball',
  items: [def('pinball.ball.silver', '모듈 은색'), def('pinball.ball.gold', '모듈 금색'), def('pinball.ball.ruby', '모듈 루비'), def('pinball.ball.fire', '모듈 불꽃')],
};

test('visibleGames: 묶음에 있고 서버 목록에도 있는 게임만, sortOrder 순으로', () => {
  const modules = [{ id: 'breakout' }, { id: 'minesweeper' }, { id: 'pinball' }];
  assert.deepEqual(
    visibleGames(modules, CATALOG).map((g) => g.id),
    ['pinball', 'minesweeper', 'breakout'],
  );
});

test('visibleGames: 서버 목록에만 있는 게임과 묶음에만 있는 게임은 빠진다', () => {
  const modules = [{ id: 'pinball' }, { id: 'tetris' }];
  assert.deepEqual(
    visibleGames(modules, CATALOG).map((g) => g.id),
    ['pinball'],
  );
});

test('gameOffer: 누구나 가진 게임은 everyone이고 price가 null, 파는 게임은 COIN 가격', () => {
  assert.deepEqual(gameOffer(CATALOG, 'pinball'), { productId: 'game.pinball', everyone: true, price: null });
  assert.deepEqual(gameOffer(CATALOG, 'breakout'), { productId: 'game.breakout', everyone: false, price: 3000 });
});

test('gameOffer: 상품이 없는 게임은 null', () => {
  assert.equal(gameOffer(CATALOG, 'newgame'), null);
  assert.equal(gameOffer(CATALOG, 'nothing'), null);
});

const owned = (ids: string[]) => (id: string) => ids.includes(id) || everyoneSet(CATALOG).has(id);

test('shopEntries: 목록에 있는 아이템은 서버 이름과 가격으로 나온다', () => {
  const entries = shopEntries(PINBALL, CATALOG, owned([]));
  const gold = entries.find((e) => e.item.id === 'pinball.ball.gold');
  assert.deepEqual(gold && { ...gold, item: gold.item.id }, { item: 'pinball.ball.gold', name: '서버 이름 pinball.ball.gold', price: 1000, everyone: false, owned: false, forSale: true });
  const silver = entries.find((e) => e.item.id === 'pinball.ball.silver');
  assert.deepEqual(silver && { ...silver, item: silver.item.id }, { item: 'pinball.ball.silver', name: '서버 이름 pinball.ball.silver', price: null, everyone: true, owned: true, forSale: false });
});

test('shopEntries: 목록에 없지만 가진 아이템은 모듈 이름으로 나오고 forSale이 거짓이다', () => {
  const ruby = shopEntries(PINBALL, CATALOG, owned(['pinball.ball.ruby'])).find((e) => e.item.id === 'pinball.ball.ruby');
  assert.deepEqual(ruby && { ...ruby, item: ruby.item.id }, { item: 'pinball.ball.ruby', name: '모듈 루비', price: null, everyone: false, owned: true, forSale: false });
});

test('shopEntries: 목록에 없고 가지지도 않은 아이템은 나오지 않는다', () => {
  const ids = shopEntries(PINBALL, CATALOG, owned([])).map((e) => e.item.id);
  assert.deepEqual(ids, ['pinball.ball.silver', 'pinball.ball.gold'], '모듈 순서대로');
});

test('shopEntries: 목록에 있지만 모듈에 모양이 없는 아이템은 나오지 않는다', () => {
  const ids = shopEntries(PINBALL, CATALOG, owned(['pinball.ball.notinmodule'])).map((e) => e.item.id);
  assert.ok(!ids.includes('pinball.ball.notinmodule'));
});

test('readCatalog: 가격이 문자열인 상품, id가 없는 게임은 그 항목만 버리고 나머지는 남긴다. 모르는 필드는 무시한다', () => {
  const raw = {
    serverDate: '2026-11-27',
    future: { anything: true },
    games: [
      { ...CATALOG.games[1], extra: 1 },
      { ...CATALOG.games[0], id: undefined },
      { ...CATALOG.games[2], product: { id: 'game.minesweeper', access: 'purchase', price: { currency: 'COIN', amount: '3000' } } },
      { ...CATALOG.games[0], boards: [{ id: 'breakout', label: 'b', ordering: 'higher' }, { id: 'bad', ordering: 'sideways' }] },
      'nope',
    ],
    products: [
      { ...item('pinball.ball.gold'), extra: 'x' },
      item('pinball.ball.emerald', { prices: [{ currency: 'COIN', amount: '2500' as unknown as number }] }),
      item('pinball.ball.weird', { kind: 'bundle' as unknown as 'item' }),
      { ...item('pinball.ball.x'), id: 5 },
      null,
    ],
  };
  const out = readCatalog(raw);
  assert.ok(out);
  assert.deepEqual(
    out.games.map((g) => g.id),
    ['pinball', 'breakout'],
  );
  assert.deepEqual(out.games[0], CATALOG.games[1], '모르는 필드는 빼고 읽는다');
  assert.deepEqual(out.games[1].boards, [{ id: 'breakout', label: 'b', ordering: 'higher' }], '모양이 틀린 순위표만 버린다');
  assert.deepEqual(out.products, [item('pinball.ball.gold')]);
  assert.equal(out.serverDate, '2026-11-27');
});

test('readCatalog: features가 없거나 모양이 틀리면 둘 다 false (꺼진 것으로 본다)', () => {
  const base = { serverDate: '2026-11-27', games: [], products: [] };
  for (const features of [undefined, null, 'on', [], { ads: 'true', kakaoLogin: 1 }, {}]) {
    assert.deepEqual(readCatalog({ ...base, features })?.features, { ads: false, kakaoLogin: false }, JSON.stringify(features));
  }
  // 하나만 맞으면 그것만 읽고 나머지는 꺼진 것이다. 모르는 스위치는 무시한다
  assert.deepEqual(readCatalog({ ...base, features: { ads: true, kakaoLogin: 'yes', iap: true } })?.features, { ads: true, kakaoLogin: false });
  assert.deepEqual(readCatalog({ ...base, features: { ads: true, kakaoLogin: true } })?.features, { ads: true, kakaoLogin: true });
});

test('featureOn: 서버가 준 값을 따른다', () => {
  assert.equal(featureOn(CATALOG, 'ads'), false);
  assert.equal(featureOn(CATALOG, 'kakaoLogin'), false);
  const on = { ...CATALOG, features: { ads: true, kakaoLogin: false } };
  assert.equal(featureOn(on, 'ads'), true);
  assert.equal(featureOn(on, 'kakaoLogin'), false);
  assert.equal(featureOn({ ...CATALOG, features: { ads: false, kakaoLogin: true } }, 'kakaoLogin'), true);
});

test('readCatalog: 객체가 아니면 null', () => {
  for (const raw of [null, undefined, 'x', 5, [], { games: 'x', products: [] }, { games: [], products: null }]) assert.equal(readCatalog(raw), null, JSON.stringify(raw));
});

test('isStale: 받은 적 없음 → 참, 9분 59초 → 거짓, 10분 1초 → 참', () => {
  const t0 = 1_800_000_000_000;
  assert.equal(isStale(null, t0), true);
  assert.equal(isStale(t0, t0 + 9 * 60_000 + 59_000), false);
  assert.equal(isStale(t0, t0 + 10 * 60_000 + 1000), true);
  // 기기 시계가 뒤로 갔으면 받은 때를 믿을 수 없으니 다시 받는다
  assert.equal(isStale(t0, t0 - 60_000), true);
});

test('boardOrdering: 목록의 순위표 순서, 목록에 없는 순위표는 higher', () => {
  const catalog: Catalog = {
    serverDate: '2026-11-27',
    features: { ads: false, kakaoLogin: false },
    games: [{ id: 'golf', name: '골프', description: '', iconUrl: null, sortOrder: 1, productId: null, product: null, boards: [{ id: 'golf.18', label: '18홀', ordering: 'lower' }] }],
    products: [],
  };
  assert.equal(boardOrdering(catalog, 'golf.18'), 'lower');
  assert.equal(boardOrdering(catalog, 'nope'), 'higher');
});

test('readCatalog: 게임의 productId(판매를 멈춰도 나오는 game 상품 ID)를 읽고, 없거나 틀린 옛 답·옛 보관 목록이면 product의 id로 대신한다', () => {
  const raw = (g: Record<string, unknown>) => ({ serverDate: '2026-11-27', games: [{ id: 'minesweeper', name: '지뢰찾기', sortOrder: 2, boards: [], ...g }], products: [] });
  assert.equal(readCatalog(raw({ productId: 'game.minesweeper', product: null }))?.games[0].productId, 'game.minesweeper');
  const sold = { id: 'game.minesweeper', access: 'purchase', price: { currency: 'COIN', amount: 3000 } };
  assert.equal(readCatalog(raw({ product: sold }))?.games[0].productId, 'game.minesweeper', '옛 답에는 productId가 없다');
  assert.equal(readCatalog(raw({ productId: 7, product: sold }))?.games[0].productId, 'game.minesweeper');
  assert.equal(readCatalog(raw({ product: null }))?.games[0].productId, null);
  assert.equal(readCatalog(raw({ productId: null, product: null }))?.games[0].productId, null);
});

test('canPlayGame: 누구나 가진 게임과 가진 게임(팔지 않아도)은 할 수 있다. 팔지도 않고 가지지도 않으면 못 한다', () => {
  const hidden: CatalogGame = { ...game('minesweeper', 2, null), productId: 'game.minesweeper' };
  const owned = (ids: string[]) => (id: string) => ids.includes(id);
  assert.equal(canPlayGame(game('pinball', 1, { id: 'game.pinball', access: 'everyone', price: null }), owned([])), true);
  assert.equal(canPlayGame(game('minesweeper', 2, { id: 'game.minesweeper', access: 'purchase', price: { currency: 'COIN', amount: 3000 } }), owned([])), false);
  assert.equal(canPlayGame(game('minesweeper', 2, { id: 'game.minesweeper', access: 'purchase', price: { currency: 'COIN', amount: 3000 } }), owned(['game.minesweeper'])), true);
  assert.equal(canPlayGame(hidden, owned(['game.minesweeper'])), true, '판매를 멈춰도 산 사람은 한다');
  assert.equal(canPlayGame(hidden, owned([])), false);
  assert.equal(canPlayGame({ ...hidden, productId: null }, owned(['game.minesweeper'])), false, 'game 상품이 없는 게임');
});
