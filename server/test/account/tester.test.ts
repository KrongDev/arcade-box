import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { isTester, setTester } from '../../src/account/index.ts';
import { users } from '../../src/account/schema.ts';
import { adminActions } from '../../src/admin/schema.ts';
import { commands } from '../../src/bundle/index.ts';
import { runCli } from '../../src/shared/cli/index.ts';
import { fakeIo } from '../helpers/cli.ts';
import { testDb } from '../helpers/db.ts';
import { loginGuest } from './helpers.ts';

const NOW = new Date('2026-11-27T03:00:00Z');

test('isTester·setTester: 처음에는 꺼져 있고, 켜고 끌 수 있다. 없거나 지워진 사용자는 false', async () => {
  const { db, close } = await testDb();
  try {
    const me = await loginGuest(db, NOW);
    assert.equal(await isTester(db, me.userId), false);
    assert.equal(await db.transaction((tx) => setTester(tx, me.userId, true)), true);
    assert.equal(await isTester(db, me.userId), true);
    assert.equal(await db.transaction((tx) => setTester(tx, me.userId, false)), true);
    assert.equal(await isTester(db, me.userId), false);

    const ghost = '00000000-0000-4000-8000-000000000000';
    assert.equal(await db.transaction((tx) => setTester(tx, ghost, true)), false);
    assert.equal(await isTester(db, ghost), false);
    assert.equal(await isTester(db, 'not-a-uuid'), false);
    assert.equal(await db.transaction((tx) => setTester(tx, 'not-a-uuid', true)), false);

    // 지워진(deleted로 남은) 사용자는 테스터가 아니고, 켤 수도 없다
    await db.transaction((tx) => setTester(tx, me.userId, true));
    await db.update(users).set({ status: 'deleted' }).where(eq(users.id, me.userId));
    assert.equal(await isTester(db, me.userId), false);
    assert.equal(await db.transaction((tx) => setTester(tx, me.userId, true)), false);
  } finally {
    await close();
  }
});

test('user tester <사용자> on은 is_tester를 켜고 admin_actions에 남긴다. 없는 사용자는 404', async () => {
  const { db, close } = await testDb();
  try {
    const cmds = commands(db, 'ops-kim', { dataDir: '/nonexistent', publicKey: null });
    const me = await loginGuest(db, NOW);
    const on = fakeIo();
    assert.equal(await runCli(['user', 'tester', me.userId, 'on', '--reason', '운영자 폰', '--yes'], cmds, on), 0, on.text());
    assert.equal(await isTester(db, me.userId), true);
    assert.match(on.text(), /테스터로 정했어요/);

    const off = fakeIo();
    assert.equal(await runCli(['user', 'tester', me.userId, 'off', '--reason', '확인 끝', '--yes'], cmds, off), 0, off.text());
    assert.equal(await isTester(db, me.userId), false);

    const rows = await db.select().from(adminActions).orderBy(adminActions.id);
    assert.deepEqual(
      rows.map((r) => [r.actor, r.action, r.targetUserId, r.reason, r.params]),
      [
        ['ops-kim', 'user.tester', me.userId, '운영자 폰', { positional: [me.userId, 'on'], flags: {} }],
        ['ops-kim', 'user.tester', me.userId, '확인 끝', { positional: [me.userId, 'off'], flags: {} }],
      ],
    );

    // 없는 사용자는 404이고 기록을 남기지 않는다
    const ghost = fakeIo();
    assert.equal(await runCli(['user', 'tester', '00000000-0000-4000-8000-000000000000', 'on', '--reason', 'x', '--yes'], cmds, ghost), 1);
    assert.match(ghost.text(), /없는 사용자/);
    // 모양이 틀리면 묻기 전에 거절한다
    for (const argv of [
      ['user', 'tester', 'not-a-uuid', 'on', '--reason', 'x'],
      ['user', 'tester', me.userId, 'yes', '--reason', 'x'],
      ['user', 'tester', me.userId, '--reason', 'x'],
      ['user', 'tester', '--reason', 'x'],
    ]) {
      const io = fakeIo();
      assert.equal(await runCli(argv, cmds, io), 1, argv.join(' '));
      assert.deepEqual(io.questions, [], argv.join(' '));
    }
    assert.equal((await db.select().from(adminActions)).length, 2);
  } finally {
    await close();
  }
});
