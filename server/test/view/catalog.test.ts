import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commands as adminCommands } from '../../src/admin/index.ts';
import { commands as gameCommands } from '../../src/game/index.ts';
import { commands as productCommands } from '../../src/product/index.ts';
import { runCli } from '../../src/shared/cli/index.ts';
import { fakeIo } from '../helpers/cli.ts';
import { loginGuest } from '../account/helpers.ts';
import { gameKit } from '../game/helpers.ts';
import { fakeClock } from '../helpers/clock.ts';
import { call } from '../helpers/http.ts';
import { NOW, seedView, viewHandler } from './helpers.ts';

interface CatalogBody {
  serverDate: string;
  games: Array<{
    id: string;
    name: string;
    description: string;
    iconUrl: string | null;
    sortOrder: number;
    productId: string | null;
    product: { id: string; access: string; price: { currency: string; amount: number } | null } | null;
    boards: Array<{ id: string; label: string; ordering: string }>;
  }>;
  products: Array<{ id: string; kind: string; name: string; description: string; iconUrl: string | null; gameId: string | null; slot: string | null; access: string; prices: Array<{ currency: string; amount: number }> }>;
}

test('목록은 live 게임과 on_sale 상품만 담고, 게임마다 상품·가격·순위표가 붙는다 (liveVersion은 없다)', async () => {
  const kit = await gameKit();
  try {
    await seedView(kit);
    const res = await call(viewHandler(kit.db, fakeClock(NOW.toISOString())), 'GET', '/v2/catalog');
    assert.equal(res.status, 200);
    const body = res.body as CatalogBody;
    assert.equal(body.serverDate, '2026-11-26');

    // breakout은 draft라 빠진다. 순서는 sort_order
    assert.deepEqual(
      body.games.map((g) => g.id),
      ['pinball', 'minesweeper'],
    );
    const [pinball, minesweeper] = body.games;
    assert.deepEqual(pinball, {
      id: 'pinball',
      name: '핀볼',
      description: '플리퍼로 공을 튕겨요',
      iconUrl: null,
      sortOrder: 1,
      productId: 'game.pinball',
      product: { id: 'game.pinball', access: 'everyone', price: null },
      boards: [{ id: 'pinball', label: '핀볼', ordering: 'higher' }],
    });
    assert.deepEqual(minesweeper.product, { id: 'game.minesweeper', access: 'purchase', price: { currency: 'COIN', amount: 3000 } });
    // 묶음은 앱 하나라 게임마다의 버전을 알려 주지 않는다 (앱 설계 5.9)
    for (const g of body.games) assert.equal(Object.hasOwn(g, 'liveVersion'), false, g.id);
    assert.equal(res.raw.toString('utf8').includes('liveVersion'), false);
    assert.deepEqual(minesweeper.boards, [
      { id: 'minesweeper.easy', label: '초급', ordering: 'higher' },
      { id: 'minesweeper.normal', label: '중급', ordering: 'higher' },
    ]);

    // 숨김·초안 상품, 내보내지 않은 게임(breakout)의 상품은 빠진다
    assert.deepEqual(body.products.map((p) => p.id).sort(), ['game.minesweeper', 'game.pinball', 'pinball.table.classic', 'pinball.table.sunset']);
    const sunset = body.products.find((p) => p.id === 'pinball.table.sunset');
    assert.deepEqual(sunset, {
      id: 'pinball.table.sunset',
      kind: 'item',
      name: '노을 판',
      description: '',
      iconUrl: null,
      gameId: 'pinball',
      slot: 'table',
      access: 'purchase',
      prices: [{ currency: 'COIN', amount: 1000 }],
    });
  } finally {
    await kit.close();
  }
});

test('game update minesweeper --status live로 draft 게임이 목록에 나온다', async () => {
  const kit = await gameKit();
  try {
    await seedView(kit);
    const handler = viewHandler(kit.db, fakeClock(NOW.toISOString()));
    const ids = async () => ((await call(handler, 'GET', '/v2/catalog')).body as CatalogBody).games.map((g) => g.id);
    const productIds = async () => ((await call(handler, 'GET', '/v2/catalog')).body as CatalogBody).products.map((p) => p.id);
    const cmds = gameCommands(kit.db, 'ops-kim', kit.env);
    const set = async (id: string, status: string) => {
      const io = fakeIo();
      assert.equal(await runCli(['game', 'update', id, '--status', status, '--reason', '시험', '--yes'], cmds, io), 0, io.text());
    };

    // 지뢰찾기를 draft로 내렸다가 다시 live로
    await set('minesweeper', 'draft');
    assert.deepEqual(await ids(), ['pinball']);
    await set('minesweeper', 'live');
    assert.deepEqual(await ids(), ['pinball', 'minesweeper']);
    // draft였던 벽돌깨기도 live로 하면 나오고, 그 게임의 상품도 함께 나온다
    assert.equal((await productIds()).includes('game.breakout'), false);
    await set('breakout', 'live');
    assert.deepEqual(await ids(), ['pinball', 'minesweeper', 'breakout']);
    assert.ok((await productIds()).includes('game.breakout'));
    assert.ok((await productIds()).includes('breakout.paddle.mint'));
  } finally {
    await kit.close();
  }
});

test('목록은 로그인 없이 받고 60초 캐시 헤더가 있다', async () => {
  const kit = await gameKit();
  try {
    await seedView(kit);
    const handler = viewHandler(kit.db, fakeClock(NOW.toISOString()));
    const anonymous = await call(handler, 'GET', '/v2/catalog');
    assert.equal(anonymous.status, 200);
    assert.equal(anonymous.headers['cache-control'], 'public, max-age=60');

    // 캐시를 함께 쓰므로 사용자마다 다른 값이 하나도 없다: 로그인해서 받아도 글자 하나 다르지 않다
    const me = await loginGuest(kit.db, NOW);
    const signedIn = await call(handler, 'GET', '/v2/catalog', { token: me.token });
    assert.equal(signedIn.status, 200);
    assert.equal(signedIn.raw.toString('utf8'), anonymous.raw.toString('utf8'));
    assert.ok(!signedIn.raw.toString('utf8').includes(me.userId));
  } finally {
    await kit.close();
  }
});

test('게임마다 game 상품 ID(productId)는 상품의 상태와 상관없이 나온다: 숨긴 상품이면 product는 null이고 productId는 그대로 (산 사람이 계속 하도록, 앱 설계 5.9)', async () => {
  const kit = await gameKit();
  try {
    await seedView(kit);
    const handler = viewHandler(kit.db, fakeClock(NOW.toISOString()));
    const games = async () => ((await call(handler, 'GET', '/v2/catalog')).body as CatalogBody).games;
    const cmds = productCommands(kit.db, 'ops-kim', kit.env);
    const io = fakeIo();
    assert.equal(await runCli(['product', 'update', 'game.minesweeper', '--status', 'hidden', '--reason', '판매 멈춤 시험', '--yes'], cmds, io), 0, io.text());
    const minesweeper = (await games()).find((g) => g.id === 'minesweeper');
    assert.equal(minesweeper?.product, null, '팔지 않는 상품은 가격과 함께 빠진다');
    assert.equal(minesweeper?.productId, 'game.minesweeper');
    // 목록의 products에도 숨긴 상품은 없다
    assert.equal(((await call(handler, 'GET', '/v2/catalog')).body as CatalogBody).products.some((p) => p.id === 'game.minesweeper'), false);

    // game 상품이 없는 게임은 null
    const gio = fakeIo();
    assert.equal(await runCli(['game', 'add', 'golf', '--name', '골프', '--reason', '시험', '--yes'], gameCommands(kit.db, 'ops-kim', kit.env), gio), 0, gio.text());
    assert.equal(await runCli(['game', 'update', 'golf', '--status', 'live', '--reason', '시험', '--yes'], gameCommands(kit.db, 'ops-kim', kit.env), gio), 0, gio.text());
    const golf = (await games()).find((g) => g.id === 'golf');
    assert.deepEqual([golf?.productId, golf?.product], [null, null]);
  } finally {
    await kit.close();
  }
});

test('목록: features는 처음에 둘 다 false이고, config set ads_enabled 1 뒤에는 ads가 true', async () => {
  const kit = await gameKit();
  try {
    await seedView(kit);
    const handler = viewHandler(kit.db, fakeClock(NOW.toISOString()));
    const features = async () => ((await call(handler, 'GET', '/v2/catalog')).body as { features: unknown }).features;
    assert.deepEqual(await features(), { ads: false, kakaoLogin: false });

    const set = async (key: string, value: string) => {
      const io = fakeIo();
      assert.equal(await runCli(['config', 'set', key, value, '--reason', '시험', '--yes'], adminCommands(kit.db, 'ops-kim'), io), 0, io.text());
    };
    await set('ads_enabled', '1');
    assert.deepEqual(await features(), { ads: true, kakaoLogin: false });
    await set('kakao_login_enabled', '1');
    assert.deepEqual(await features(), { ads: true, kakaoLogin: true });
    await set('ads_enabled', '0');
    assert.deepEqual(await features(), { ads: false, kakaoLogin: true });

    // 누구에게나 같은 답이라 60초 캐시는 그대로다 (스위치를 바꾸면 1분 안에 퍼진다)
    const res = await call(handler, 'GET', '/v2/catalog');
    assert.equal(res.headers['cache-control'], 'public, max-age=60');
  } finally {
    await kit.close();
  }
});
