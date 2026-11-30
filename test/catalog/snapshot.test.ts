import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BUILTIN_CATALOG, readCatalog } from '../../src/catalog/index.ts';
import { GAME_MODULES } from '../../src/games/index.ts';
import { snapshotCatalog } from '../../tools/catalog-snapshot.ts';

const FILE = new URL('../../src/catalog/builtin-catalog.json', import.meta.url);

test('저장소의 builtin-catalog.json은 tools/catalog-snapshot.ts가 지금 만드는 것과 같다 (오래됐으면 실패)', async () => {
  // 도구는 서버를 이 프로세스 안에서 띄우고(PGlite + 처음 자료) GET /v2/catalog의 진짜 답을 받는다 (serverDate만 비운다)
  const fresh = await snapshotCatalog();
  const stored = JSON.parse(readFileSync(FILE, 'utf8')) as unknown;
  assert.deepEqual(stored, fresh, '서버의 처음 자료가 바뀌었다. npm run catalog:snapshot으로 다시 만든다');
  assert.equal(readFileSync(FILE, 'utf8'), `${JSON.stringify(fresh, null, 2)}\n`, '도구가 쓰는 모양 그대로다');
});

test('builtin-catalog.json의 게임은 pinball, minesweeper, breakout이고 핀볼은 누구나 가진 게임이다', () => {
  assert.deepEqual(
    BUILTIN_CATALOG.games.map((g) => g.id),
    ['pinball', 'minesweeper', 'breakout'],
  );
  assert.equal(BUILTIN_CATALOG.games[0].product?.access, 'everyone');
  assert.equal(BUILTIN_CATALOG.serverDate, '', '묶음에 넣은 목록은 날짜를 모른다');
  // 앱이 그대로 읽을 수 있고, 하나도 버려지지 않는다
  assert.deepEqual(readCatalog(BUILTIN_CATALOG), BUILTIN_CATALOG);
  // 묶음에 등록된 게임은 모두 목록에 있다 (연결 없이 처음 켜도 게임이 보이게)
  for (const m of GAME_MODULES) assert.ok(BUILTIN_CATALOG.games.some((g) => g.id === m.id), m.id);
});

test('builtin-catalog.json에 숨긴 유료 아이템은 들어가지 않는다', () => {
  const ids = BUILTIN_CATALOG.products.map((p) => p.id);
  for (const hidden of ['pinball.table.neon', 'pinball.ball.ruby', 'minesweeper.tile.gold', 'minesweeper.map.temple']) assert.ok(!ids.includes(hidden), hidden);
  for (const p of BUILTIN_CATALOG.products) assert.ok(p.prices.every((price) => price.currency === 'COIN'), `${p.id}에 원화 가격이 있다`);
  assert.ok(ids.includes('pinball.ball.gold'));
});
