import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import { createGame, getGame, listLiveGames, updateGame } from '../../src/game/index.ts';
import { gameKit, rule, type GameKit } from './helpers.ts';

async function make(k: GameKit, id: string) {
  await k.db.transaction((tx) => createGame(tx, { id, name: `게임 ${id}`, description: '' }));
}

test('마이그레이션 뒤 app.game_versions 표와 games.live_version_id 열이 없다', async () => {
  const k = await gameKit();
  try {
    const tables = (await k.db.execute(sql`select table_name from information_schema.tables where table_schema = 'app' and table_name = 'game_versions'`)) as { rows: unknown[] };
    assert.deepEqual(tables.rows, []);
    const columns = (await k.db.execute(
      sql`select column_name from information_schema.columns where table_schema = 'app' and table_name = 'games' order by ordinal_position`,
    )) as { rows: Array<{ column_name: string }> };
    assert.deepEqual(
      columns.rows.map((r) => r.column_name),
      ['id', 'name', 'description', 'icon_path', 'status', 'sort_order', 'created_at', 'updated_at'],
    );
  } finally {
    await k.close();
  }
});

test('listLiveGames는 draft·retired 게임을 빼고 순서대로 준다. 게임을 보이게 하는 길은 status live다', async () => {
  const k = await gameKit();
  try {
    for (const id of ['pinball', 'minesweeper', 'breakout', 'tetra']) await make(k, id);
    assert.deepEqual(await listLiveGames(k.db), [], '처음에는 모두 draft다');
    await k.db.transaction(async (tx) => {
      await updateGame(tx, 'minesweeper', { status: 'live', sortOrder: 2 });
      await updateGame(tx, 'pinball', { status: 'live', sortOrder: 1, iconPath: `${'b'.repeat(64)}.png` });
      await updateGame(tx, 'tetra', { status: 'retired' });
    });
    assert.deepEqual(await listLiveGames(k.db), [
      { id: 'pinball', name: '게임 pinball', description: '', iconPath: `${'b'.repeat(64)}.png`, status: 'live', sortOrder: 1 },
      { id: 'minesweeper', name: '게임 minesweeper', description: '', iconPath: null, status: 'live', sortOrder: 2 },
    ]);
    // getGame은 상태와 상관없이 준다
    assert.equal((await getGame(k.db, 'breakout'))?.status, 'draft');
    assert.equal((await getGame(k.db, 'tetra'))?.status, 'retired');
    assert.equal(await getGame(k.db, 'nogame'), null);
    assert.equal(await getGame(k.db, '../x'), null);
  } finally {
    await k.close();
  }
});

test('createGame·updateGame은 모양이 틀린 값을 거절하고, 설명은 줄바꿈(\\n)만 받는다', async () => {
  const k = await gameKit();
  try {
    const create = (input: Parameters<typeof createGame>[1]) => k.db.transaction((tx) => createGame(tx, input));
    const update = (id: string, patch: Parameters<typeof updateGame>[2]) => k.db.transaction((tx) => updateGame(tx, id, patch));
    await create({ id: 'pinball', name: '핀볼', description: '첫 줄\n둘째 줄', sortOrder: 3 });
    assert.equal((await getGame(k.db, 'pinball'))?.description, '첫 줄\n둘째 줄');
    await assert.rejects(create({ id: 'pinball', name: '또', description: '' }), rule(409, 'already_exists'));
    for (const id of ['p', 'Pinball', '1game', 'pin_ball', 'a'.repeat(33), '../x', 'pin ball']) {
      await assert.rejects(create({ id, name: 'x', description: '' }), rule(400, 'invalid_game_id'), id);
    }
    for (const name of ['', '줄\n바꿈', 'tab\t', 'x'.repeat(61)]) await assert.rejects(create({ id: 'other', name, description: '' }), rule(400, 'invalid_name'), JSON.stringify(name));
    for (const description of ['탭\t', 'CR\r\n', 'NUL\u0000', 'x'.repeat(1001)]) {
      await assert.rejects(create({ id: 'other', name: 'x', description }), rule(400, 'invalid_description'), JSON.stringify(description));
    }
    await assert.rejects(update('pinball', { status: 'gone' as never }), rule(400, 'invalid_status'));
    await assert.rejects(update('pinball', { iconPath: '../x.png' }), rule(400, 'invalid_icon'));
    await assert.rejects(update('pinball', { sortOrder: 1.5 }), rule(400, 'invalid_sort_order'));
    await assert.rejects(update('nogame', { name: 'x' }), rule(404, 'not_found'));
    await assert.rejects(update('pinball', {}), rule(400, 'nothing_to_update'));
    assert.deepEqual(await getGame(k.db, 'pinball'), { id: 'pinball', name: '핀볼', description: '첫 줄\n둘째 줄', iconPath: null, status: 'draft', sortOrder: 3 });
  } finally {
    await k.close();
  }
});
