import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Catalog } from '../../src/api/index.ts';
import { BUILTIN_CATALOG, everyoneSet } from '../../src/catalog/index.ts';
import { owns } from '../../src/entitlement/index.ts';
import { cabinetSlides, headlineRecord } from '../../src/home/cabinet.ts';

/** 오락기 화면에 띄울 게임 (시안 ①): 묶음과 서버 목록에 둘 다 있는 게임, 이름은 서버 값, 안 산 게임은 가격 */

const modules = [
  { id: 'pinball', name: '모듈 핀볼', description: '모듈 설명' },
  { id: 'minesweeper', name: '모듈 지뢰찾기', description: '모듈 설명' },
  { id: 'breakout', name: '모듈 벽돌깨기', description: '모듈 설명' },
];

const owner = (catalog: Catalog, owned: string[]) => {
  const everyone = everyoneSet(catalog);
  return (id: string) => owns(id, owned, everyone);
};

test('cabinetSlides: 누구나 가진 게임과 산 게임은 playable, 안 산 게임은 playable이 아니고 가격이 있다', () => {
  const slides = cabinetSlides(BUILTIN_CATALOG, modules, owner(BUILTIN_CATALOG, ['game.breakout']));
  assert.deepEqual(
    slides.map((s) => [s.id, s.playable, s.price]),
    [
      ['pinball', true, null],
      ['minesweeper', false, 3000],
      ['breakout', true, null],
    ],
  );
  // 이름과 설명은 서버 목록의 값이다
  assert.equal(slides[1].name, '지뢰찾기');
  assert.equal(slides[1].description, BUILTIN_CATALOG.games.find((g) => g.id === 'minesweeper')!.description);
  assert.equal(slides[1].productId, 'game.minesweeper');
});

test('cabinetSlides: 연결 없이 처음 켠 상태(묶음에 넣은 목록, 가진 것 없음)에서 핀볼은 playable이다', () => {
  const slides = cabinetSlides(BUILTIN_CATALOG, modules, owner(BUILTIN_CATALOG, []));
  assert.equal(slides.find((s) => s.id === 'pinball')?.playable, true);
  assert.deepEqual(
    slides.filter((s) => !s.playable).map((s) => s.id),
    ['minesweeper', 'breakout'],
  );
});

test('cabinetSlides: 묶음에 없는 게임은 빠지고, 팔지 않는 게임은 가격 없이 잠긴다', () => {
  const catalog: Catalog = {
    ...BUILTIN_CATALOG,
    games: [
      ...BUILTIN_CATALOG.games.map((g) => (g.id === 'breakout' ? { ...g, product: null, productId: null } : g)),
      { id: 'golf', name: '골프', description: '', iconUrl: null, sortOrder: 0, productId: null, product: null, boards: [] },
    ],
  };
  const slides = cabinetSlides(catalog, modules, owner(catalog, []));
  assert.deepEqual(
    slides.map((s) => s.id),
    ['pinball', 'minesweeper', 'breakout'],
  );
  assert.deepEqual(slides[2], { id: 'breakout', name: '벽돌깨기', description: slides[2].description, playable: false, price: null, productId: null });
});

test('headlineRecord: 오락기 화면 위의 HI 기록은 가장 어려운 단계부터 기록이 있는 것, 없으면 null', () => {
  const records: Record<string, number | null> = { 'ms.easy': 300, 'ms.normal': 120, 'ms.hard': null, pinball: 0 };
  const best = (id: string) => records[id] ?? null;
  assert.equal(headlineRecord(['ms.easy', 'ms.normal', 'ms.hard'], best), 120);
  assert.equal(headlineRecord(['pinball'], best), null, '0점은 기록이 아니다');
  assert.equal(headlineRecord(['nope'], best), null);
});

test('cabinetSlides: 판매를 멈춘 게임도 가진 사람에게는 playable이고 가격 없이 "플레이", 가지지 않은 사람에게는 잠긴다', () => {
  const catalog: Catalog = {
    ...BUILTIN_CATALOG,
    games: BUILTIN_CATALOG.games.map((g) => (g.id === 'minesweeper' ? { ...g, product: null, productId: 'game.minesweeper' } : g)),
  };
  const mine = cabinetSlides(catalog, modules, owner(catalog, ['game.minesweeper'])).find((s) => s.id === 'minesweeper');
  assert.deepEqual([mine?.playable, mine?.price, mine?.productId], [true, null, 'game.minesweeper']);
  const theirs = cabinetSlides(catalog, modules, owner(catalog, [])).find((s) => s.id === 'minesweeper');
  assert.deepEqual([theirs?.playable, theirs?.price], [false, null]);
});
