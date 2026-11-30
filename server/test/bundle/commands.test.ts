import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adminActions } from '../../src/admin/schema.ts';
import { commands } from '../../src/bundle/index.ts';
import { appRelease, appVersions } from '../../src/bundle/schema.ts';
import { runCli } from '../../src/shared/cli/index.ts';
import type { Db } from '../../src/shared/db/index.ts';
import { fakeIo } from '../helpers/cli.ts';
import { bundleKit, sha256Hex, type BundleKit } from './helpers.ts';

const ACTOR = 'ops-kim';

async function run(k: BundleKit, argv: string[], answer = true) {
  const io = fakeIo(answer);
  const code = await runCli(argv, commands(k.db, ACTOR, k.env), io);
  return { code, text: io.text(), questions: io.questions };
}

const actions = (db: Db) => db.select().from(adminActions).orderBy(adminActions.id);
async function liveVersion(db: Db) {
  const [r] = await db.select().from(appRelease);
  if (!r?.liveVersionId) return null;
  return (await db.select().from(appVersions)).find((v) => v.id === r.liveVersionId)?.version ?? null;
}

test('app add-version·publish·withdraw·rollback은 admin_actions에 남는다', async () => {
  const k = await bundleKit();
  try {
    const b = await k.bundle(26112701, { minShellApi: 2 });
    const added = await run(k, ['app', 'add-version', '26112701', '--file', b.filePath, '--signature', b.signature, '--min-shell-api', '2', '--notes', '첫 묶음', '--reason', '첫 묶음', '--yes']);
    assert.equal(added.code, 0, added.text);
    assert.match(added.text, new RegExp(sha256Hex(b.bytes)));

    const out = await run(k, ['app', 'publish', '26112701', '--reason', '출시', '--yes']);
    assert.equal(out.code, 0, out.text);
    assert.equal(await liveVersion(k.db), 26112701);

    const b2 = await k.bundle(26112702);
    assert.equal((await run(k, ['app', 'add-version', '26112702', '--file', b2.filePath, '--signature', b2.signature, '--min-shell-api', '2', '--reason', '둘째', '--yes'])).code, 0);
    assert.equal((await run(k, ['app', 'publish', '26112702', '--reason', '업데이트', '--yes'])).code, 0);
    const b3 = await k.bundle(26112703);
    assert.equal((await run(k, ['app', 'add-version', '26112703', '--file', b3.filePath, '--signature', b3.signature, '--min-shell-api', '2', '--reason', '셋째', '--yes'])).code, 0);
    const wd = await run(k, ['app', 'withdraw', '26112703', '--reason', '테스터 폰에서 튕김', '--yes']);
    assert.equal(wd.code, 0, wd.text);
    const rb = await run(k, ['app', 'rollback', '--reason', '튕김 버그', '--yes']);
    assert.equal(rb.code, 0, rb.text);
    assert.match(rb.text, /26112702 → 26112701/);
    assert.equal(await liveVersion(k.db), 26112701);

    const acts = await actions(k.db);
    assert.deepEqual(
      acts.map((a) => [a.actor, a.action, a.targetRef, a.reason]),
      [
        [ACTOR, 'app.add_version', 'app@26112701', '첫 묶음'],
        [ACTOR, 'app.publish', 'app@26112701', '출시'],
        [ACTOR, 'app.add_version', 'app@26112702', '둘째'],
        [ACTOR, 'app.publish', 'app@26112702', '업데이트'],
        [ACTOR, 'app.add_version', 'app@26112703', '셋째'],
        [ACTOR, 'app.withdraw', 'app@26112703', '테스터 폰에서 튕김'],
        [ACTOR, 'app.rollback', 'app', '튕김 버그'],
      ],
    );
    assert.deepEqual(acts[1].params, { positional: ['26112701'], flags: {} });
    assert.match(out.text, new RegExp(`운영 기록 #${acts[1].id}`));

    assert.equal((await run(k, ['app', 'publish', '26112701', '--reason', 'x', '--yes'])).code, 1, '이미 지금 버전');
  } finally {
    await k.close();
  }
});

test('app list는 버전, 상태, 크기, 요구하는 껍데기, 실패 보고 수, 지금 버전을 보여 주고 기록을 남기지 않는다', async () => {
  const k = await bundleKit();
  try {
    const empty = await run(k, ['app', 'list']);
    assert.equal(empty.code, 0);
    assert.match(empty.text, /올린 묶음이 없어요/);

    const v1 = await k.add(1, { live: true, minShellApi: 2 });
    await k.add(2, { minShellApi: 3 });
    await k.db.update(appVersions).set({ failReports: 7 });
    const list = await run(k, ['app', 'list']);
    assert.equal(list.code, 0, list.text);
    assert.match(list.text, /지금 버전: 1/);
    assert.match(list.text, new RegExp(`1  live  ${v1.length}B  shell 2  실패 보고 7  ← 지금`));
    assert.match(list.text, /2  uploaded  \d+B  shell 3  실패 보고 7/);
    assert.deepEqual(list.questions, []);
    assert.equal((await actions(k.db)).length, 0);
    // 열쇠는 보여 주지 않는다
    for (const r of await k.db.select().from(appVersions)) assert.equal(list.text.includes(r.downloadKey), false);
  } finally {
    await k.close();
  }
});

test('app 명령은 인자가 틀리면 확인을 묻기 전에 거절한다', async () => {
  const k = await bundleKit();
  try {
    const bad: string[][] = [
      ['app', 'add-version', '1.5', '--file', 'x', '--signature', 'x', '--min-shell-api', '1', '--reason', 'r'],
      ['app', 'add-version', '../1', '--file', 'x', '--signature', 'x', '--min-shell-api', '1', '--reason', 'r'],
      ['app', 'add-version', '1', '--signature', 'x', '--min-shell-api', '1', '--reason', 'r'],
      ['app', 'add-version', '1', '--file', 'x', '--min-shell-api', '1', '--reason', 'r'],
      ['app', 'add-version', '1', '--file', 'x', '--signature', 'x', '--reason', 'r'],
      ['app', 'add-version', '1', '--file', 'x', '--signature', 'x', '--min-shell-api', 'abc', '--reason', 'r'],
      ['app', 'add-version', '--file', 'x', '--signature', 'x', '--min-shell-api', '1', '--reason', 'r'],
      ['app', 'publish', 'abc', '--reason', 'r'],
      ['app', 'publish', '--reason', 'r'],
      ['app', 'publish', '1', '2', '--reason', 'r'],
      ['app', 'withdraw', '01', '--reason', 'r'],
      ['app', 'rollback', '--to', '-1', '--reason', 'r'],
      ['app', 'rollback', '3', '--reason', 'r'],
      ['app', 'list', 'x'],
    ];
    for (const argv of bad) {
      const out = await run(k, argv);
      assert.equal(out.code, 1, argv.join(' '));
      assert.deepEqual(out.questions, [], `${argv.join(' ')}: 묻지 않는다`);
    }
    assert.equal((await actions(k.db)).length, 0);
    assert.equal((await k.db.select().from(appVersions)).length, 0);
  } finally {
    await k.close();
  }
});
