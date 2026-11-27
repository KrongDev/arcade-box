import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { adminActions } from '../../src/admin/schema.ts';
import { commands, getGame } from '../../src/game/index.ts';
import { runCli } from '../../src/shared/cli/index.ts';
import type { Db } from '../../src/shared/db/index.ts';
import { fakeIo } from '../helpers/cli.ts';
import { gameKit, type GameKit } from './helpers.ts';

const sha256Hex = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

const ACTOR = 'ops-kim';

async function run(k: GameKit, argv: string[], answer = true) {
  const io = fakeIo(answer);
  const code = await runCli(argv, commands(k.db, ACTOR, k.env), io);
  return { code, text: io.text(), questions: io.questions };
}

const actions = (db: Db) => db.select().from(adminActions).orderBy(adminActions.id);

function png(): Buffer {
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
}

test('game add·update는 admin_actions에 남고, update --status live로 게임이 보인다', async () => {
  const k = await gameKit();
  try {
    assert.equal((await run(k, ['game', 'add', 'pinball', '--name', '핀볼', '--description', '공을 튕겨요', '--reason', '첫 게임', '--yes'])).code, 0);
    assert.equal((await getGame(k.db, 'pinball'))?.status, 'draft');
    const out = await run(k, ['game', 'update', 'pinball', '--status', 'live', '--reason', '출시', '--yes']);
    assert.equal(out.code, 0, out.text);
    assert.equal((await getGame(k.db, 'pinball'))?.status, 'live');
    const acts = await actions(k.db);
    assert.deepEqual(
      acts.map((a) => [a.actor, a.action, a.targetRef, a.reason]),
      [
        [ACTOR, 'game.add', 'pinball', '첫 게임'],
        [ACTOR, 'game.update', 'pinball', '출시'],
      ],
    );
    assert.deepEqual(acts[1].params, { positional: ['pinball'], flags: { status: 'live' } });
    assert.match(out.text, new RegExp(`운영 기록 #${acts[1].id}`));
  } finally {
    await k.close();
  }
});

test('game publish, game add-version, game rollback은 모르는 명령이다 (앱 묶음은 app 명령으로 올린다)', async () => {
  const k = await gameKit();
  try {
    const names = commands(k.db, ACTOR, k.env).map((c) => c.name);
    assert.deepEqual(names.sort(), ['game add', 'game list', 'game update']);
    for (const argv of [
      ['game', 'publish', 'pinball', '1', '--reason', 'r', '--yes'],
      ['game', 'add-version', 'pinball', '1', '--file', 'x', '--signature', 'x', '--min-shell-api', '1', '--reason', 'r', '--yes'],
      ['game', 'rollback', 'pinball', '--reason', 'r', '--yes'],
    ]) {
      const out = await run(k, argv);
      assert.equal(out.code, 1, argv.join(' '));
      assert.match(out.text, /모르는 명령/, argv.join(' '));
      assert.deepEqual(out.questions, []);
    }
    assert.equal((await actions(k.db)).length, 0);
  } finally {
    await k.close();
  }
});

test('game update --icon은 아이콘을 저장하고 그 이름을 게임에 단다', async () => {
  const k = await gameKit();
  try {
    assert.equal((await run(k, ['game', 'add', 'pinball', '--name', '핀볼', '--reason', '추가', '--yes'])).code, 0);
    const icon = png();
    const path = join(k.src, 'icon.png');
    await writeFile(path, icon);
    const out = await run(k, ['game', 'update', 'pinball', '--icon', path, '--sort', '2', '--status', 'live', '--reason', '아이콘', '--yes']);
    assert.equal(out.code, 0, out.text);
    const name = `${sha256Hex(icon)}.png`;
    const g = await getGame(k.db, 'pinball');
    assert.deepEqual({ iconPath: g?.iconPath, sortOrder: g?.sortOrder, status: g?.status }, { iconPath: name, sortOrder: 2, status: 'live' });
    assert.deepEqual(await readFile(join(k.dataDir, 'assets', name)), icon);

    // 그림이 아닌 파일은 거절하고 게임은 그대로다
    await writeFile(path, 'not an image');
    const bad = await run(k, ['game', 'update', 'pinball', '--icon', path, '--reason', '틀린 아이콘', '--yes']);
    assert.equal(bad.code, 1);
    assert.equal((await getGame(k.db, 'pinball'))?.iconPath, name);
    assert.equal((await actions(k.db)).length, 2, '실패한 명령은 운영 기록을 남기지 않는다');

    // 없는 게임에 아이콘을 주면 assets/에 아무것도 생기지 않는다 (거절할 것을 다 거절한 뒤에 파일을 쓴다)
    const other = Buffer.concat([icon, Buffer.from('다른 그림')]);
    await writeFile(path, other);
    const ghost = await run(k, ['game', 'update', 'nogame', '--icon', path, '--name', '없음', '--reason', '아이콘', '--yes']);
    assert.equal(ghost.code, 1);
    assert.match(ghost.text, /없는 게임/);
    assert.deepEqual(await readdir(join(k.dataDir, 'assets')), [name], '앞서 단 아이콘 하나뿐이다');
    assert.equal((await actions(k.db)).length, 2);
  } finally {
    await k.close();
  }
});

test('game 명령은 인자가 틀리면 확인을 묻기 전에 거절하고, game list는 기록을 남기지 않는다', async () => {
  const k = await gameKit();
  try {
    const bad: string[][] = [
      ['game', 'add', 'Pinball', '--name', 'x', '--reason', 'r'],
      ['game', 'add', 'pinball', '--reason', 'r'],
      ['game', 'update', 'pinball', '--status', 'gone', '--reason', 'r'],
      ['game', 'update', 'pinball', '--reason', 'r'],
    ];
    for (const argv of bad) {
      const out = await run(k, argv);
      assert.equal(out.code, 1, argv.join(' '));
      assert.deepEqual(out.questions, [], `${argv.join(' ')}: 묻지 않는다`);
    }
    assert.equal((await run(k, ['game', 'add', 'pinball', '--name', '핀볼', '--reason', '추가', '--yes'])).code, 0);
    const list = await run(k, ['game', 'list']);
    assert.equal(list.code, 0);
    assert.match(list.text, /pinball/);
    assert.match(list.text, /draft/);
    assert.doesNotMatch(list.text, /버전/, '게임에는 버전이 없다');
    assert.equal((await actions(k.db)).length, 1);
  } finally {
    await k.close();
  }
});
