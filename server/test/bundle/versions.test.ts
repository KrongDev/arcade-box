import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { addVersion, publish, rollback, withdraw } from '../../src/bundle/index.ts';
import { appRelease, appVersions } from '../../src/bundle/schema.ts';
import type { Db } from '../../src/shared/db/index.ts';
import { bundleFiles, bundleKit, keyPair, rule, sha256Hex, signManifest, type BundleKit } from './helpers.ts';

const add = (k: BundleKit, input: Parameters<typeof addVersion>[1], env = k.env) => k.db.transaction((tx) => addVersion(tx, input, env));
const rows = (db: Db) => db.select().from(appVersions).orderBy(appVersions.version);
const pub = (db: Db, version: number) => db.transaction((tx) => publish(tx, version));
const pull = (db: Db, version: number) => db.transaction((tx) => withdraw(tx, version));
const back = (db: Db, to?: number) => db.transaction((tx) => rollback(tx, to));

/** 지금 버전과 버전마다의 상태 */
async function state(db: Db) {
  const vs = await rows(db);
  const [release] = await db.select().from(appRelease);
  const live = vs.find((v) => v.id === release?.liveVersionId)?.version ?? null;
  return { live, versions: Object.fromEntries(vs.map((v) => [v.version, v.status])) };
}

async function setup(k: BundleKit, versions: number[]) {
  for (const v of versions) await k.add(v);
}

// ── 올리기 (지금의 game/versions.test.ts에서 옮김) ─────────────────────

test('서명이 맞는 묶음을 올리면 uploaded로 들어가고 파일이 bundles/app/<버전>.zip에 놓인다', async () => {
  const k = await bundleKit();
  try {
    const b = await k.bundle(3, { minShellApi: 2 });
    const out = await add(k, { version: 3, filePath: b.filePath, signature: b.signature, minShellApi: 2, notes: '첫 버전' });
    assert.deepEqual(out, { version: 3, sha256: sha256Hex(b.bytes), sizeBytes: b.bytes.length });

    const [row, ...rest] = await rows(k.db);
    assert.equal(rest.length, 0);
    assert.deepEqual(
      { version: row.version, status: row.status, sha256: row.sha256, sizeBytes: row.sizeBytes, signature: row.signature, minShellApi: row.minShellApi, notes: row.notes, publishedAt: row.publishedAt, failReports: row.failReports, bundlePath: row.bundlePath },
      { version: 3, status: 'uploaded', sha256: out.sha256, sizeBytes: b.bytes.length, signature: b.signature, minShellApi: 2, notes: '첫 버전', publishedAt: null, failReports: 0, bundlePath: 'bundles/app/3.zip' },
    );
    // 내려받기 열쇠는 버전마다 만든 난수다 (32바이트 base64url)
    assert.match(row.downloadKey, /^[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(await readFile(join(k.dataDir, 'bundles', 'app', '3.zip')), b.bytes);
    assert.deepEqual(await bundleFiles(k.dataDir), ['app/3.zip'], '임시 파일이 남지 않는다');
    assert.deepEqual(await state(k.db), { live: null, versions: { 3: 'uploaded' } }, '올리기만 하면 지금 버전은 그대로다');

    // 공개 키를 32바이트 그대로 적어도 된다
    const raw = Buffer.from(k.publicKey, 'base64').subarray(12).toString('base64');
    const b4 = await k.bundle(4);
    await add(k, { version: 4, filePath: b4.filePath, signature: b4.signature, minShellApi: 2 }, { ...k.env, publicKey: raw });
    const all = await rows(k.db);
    assert.deepEqual(all.map((r) => r.version), [3, 4]);
    assert.notEqual(all[0].downloadKey, all[1].downloadKey, '열쇠는 버전마다 다르다');
  } finally {
    await k.close();
  }
});

test('서명한 뒤 파일을 한 바이트 바꾸면 409 bad_signature이고 파일도 행도 남지 않는다', async () => {
  const k = await bundleKit();
  try {
    const b = await k.bundle(3);
    const changed = Buffer.from(b.bytes);
    changed[changed.length - 1] ^= 0x01;
    await writeFile(b.filePath, changed);
    await assert.rejects(add(k, { version: 3, filePath: b.filePath, signature: b.signature, minShellApi: 2 }), rule(409, 'bad_signature'));
    assert.deepEqual(await rows(k.db), []);
    assert.deepEqual(await bundleFiles(k.dataDir), [], '그 자리에 파일이 남지 않는다');

    // 한 바이트 덧붙여도 마찬가지다 (크기도 서명 안에 있다)
    await writeFile(b.filePath, Buffer.concat([b.bytes, Buffer.from([0])]));
    await assert.rejects(add(k, { version: 3, filePath: b.filePath, signature: b.signature, minShellApi: 2 }), rule(409, 'bad_signature'));
    // 원래 파일로 되돌리면 같은 서명으로 들어간다
    await writeFile(b.filePath, b.bytes);
    await add(k, { version: 3, filePath: b.filePath, signature: b.signature, minShellApi: 2 });
    assert.deepEqual(await bundleFiles(k.dataDir), ['app/3.zip']);
  } finally {
    await k.close();
  }
});

test('min_shell_api만 다른 값으로 서명한 묶음은 409 bad_signature (다른 키, 다른 버전, 게임 ID로 서명한 글, 서명 한 글자도)', async () => {
  const k = await bundleKit();
  try {
    const b = await k.bundle(3, { minShellApi: 2 });
    const sha256 = sha256Hex(b.bytes);
    const other = keyPair();
    // 서버 v2의 게임마다 글(둘째 줄이 게임 ID)에 한 서명은 앱 묶음 서명으로 통하지 않는다
    const gameText = `arcade-box-bundle\npinball\n3\n${sha256}\n${b.bytes.length}\n2\n`;
    const { sign } = await import('node:crypto');
    const cases: Array<[string, Parameters<typeof addVersion>[1]]> = [
      ['min_shell_api', { version: 3, filePath: b.filePath, signature: b.signature, minShellApi: 3 }],
      ['다른 키', { version: 3, filePath: b.filePath, signature: signManifest(other.privateKey, { version: 3, sha256, sizeBytes: b.bytes.length, minShellApi: 2 }), minShellApi: 2 }],
      ['버전', { version: 4, filePath: b.filePath, signature: b.signature, minShellApi: 2 }],
      ['게임 ID 글', { version: 3, filePath: b.filePath, signature: sign(null, Buffer.from(gameText), k.privateKey).toString('base64'), minShellApi: 2 }],
      ['서명 한 글자', { version: 3, filePath: b.filePath, signature: (b.signature[0] === 'A' ? 'B' : 'A') + b.signature.slice(1), minShellApi: 2 }],
      ['서명이 아닌 글', { version: 3, filePath: b.filePath, signature: 'not-a-signature', minShellApi: 2 }],
    ];
    for (const [why, input] of cases) await assert.rejects(add(k, input), rule(409, 'bad_signature'), why);
    assert.deepEqual(await rows(k.db), []);
    assert.deepEqual(await bundleFiles(k.dataDir), []);
  } finally {
    await k.close();
  }
});

test('공개 키 설정이 없으면 409 no_public_key', async () => {
  const k = await bundleKit();
  try {
    const b = await k.bundle(1);
    await assert.rejects(add(k, { version: 1, filePath: b.filePath, signature: b.signature, minShellApi: 2 }, { ...k.env, publicKey: null }), rule(409, 'no_public_key'));
    assert.deepEqual(await rows(k.db), []);
    assert.deepEqual(await bundleFiles(k.dataDir), []);
  } finally {
    await k.close();
  }
});

test('지금까지의 가장 큰 버전보다 크지 않으면 409 version_not_increasing (거둔 버전도 센다)', async () => {
  const k = await bundleKit();
  try {
    await setup(k, [1, 5]);
    // 5를 거둬도 5보다 커야 한다
    await pull(k.db, 5);
    const before = await readFile(join(k.dataDir, 'bundles', 'app', '5.zip'));
    for (const v of [5, 4, 1]) {
      const b = await k.bundle(v, { content: `다른 내용 ${v}` });
      await assert.rejects(add(k, { version: v, filePath: b.filePath, signature: b.signature, minShellApi: 2 }), rule(409, 'version_not_increasing'), String(v));
    }
    assert.deepEqual(await readFile(join(k.dataDir, 'bundles', 'app', '5.zip')), before, '이미 있는 묶음 파일을 덮어쓰지 않는다');
    assert.deepEqual((await rows(k.db)).map((r) => r.version), [1, 5]);
    await k.add(6);
  } finally {
    await k.close();
  }
});

test('버전·min_shell_api·메모의 모양이 틀리거나 파일이 없으면 경로를 만들기 전에 거절한다', async () => {
  const k = await bundleKit();
  try {
    const b = await k.bundle(1);
    const base = { version: 1, filePath: b.filePath, signature: b.signature, minShellApi: 2 };
    const cases: Array<[Partial<typeof base> & { notes?: string }, string, number]> = [
      [{ version: 0 }, 'invalid_version', 400],
      [{ version: 1.5 }, 'invalid_version', 400],
      [{ version: -1 }, 'invalid_version', 400],
      [{ version: Number.NaN }, 'invalid_version', 400],
      [{ version: 2 ** 31 }, 'invalid_version', 400],
      [{ minShellApi: 0 }, 'invalid_min_shell_api', 400],
      [{ minShellApi: 1.5 }, 'invalid_min_shell_api', 400],
      [{ signature: '서명' }, 'invalid_signature', 400],
      [{ notes: '탭\t' }, 'invalid_notes', 400],
      [{ notes: 'x'.repeat(1001) }, 'invalid_notes', 400],
      [{ filePath: join(k.src, 'none.zip') }, 'bundle_not_found', 400],
      [{ filePath: k.src }, 'bundle_not_found', 400],
    ];
    for (const [patch, code, status] of cases) await assert.rejects(add(k, { ...base, ...patch }), rule(status, code), JSON.stringify(patch));
    assert.deepEqual(await bundleFiles(k.dataDir), []);
    assert.deepEqual(await readdir(k.dataDir), [], 'bundles 디렉토리조차 만들지 않는다');
    assert.deepEqual(await rows(k.db), []);
  } finally {
    await k.close();
  }
});

// ── 내보내기·거두기·되돌리기 (지금의 game/publish.test.ts에서 옮김) ──────────

test('publish: uploaded → live, 지금 버전이 그 버전이 된다. 이미 지금 버전이면 409 already_live', async () => {
  const k = await bundleKit();
  try {
    await setup(k, [1, 2]);
    assert.deepEqual(await state(k.db), { live: null, versions: { 1: 'uploaded', 2: 'uploaded' } });
    await pub(k.db, 1);
    assert.deepEqual(await state(k.db), { live: 1, versions: { 1: 'live', 2: 'uploaded' } });
    const [v1] = await k.db.select().from(appVersions).where(eq(appVersions.version, 1));
    assert.ok(v1.publishedAt instanceof Date);

    await pub(k.db, 2);
    assert.deepEqual(await state(k.db), { live: 2, versions: { 1: 'live', 2: 'live' } });

    // 없는 버전, 이미 지금 버전, 모양이 틀린 값
    await assert.rejects(pub(k.db, 3), rule(404, 'not_found'));
    await assert.rejects(pub(k.db, 2), rule(409, 'already_live'));
    await assert.rejects(pub(k.db, 1.5), rule(400, 'invalid_version'));
    assert.deepEqual(await state(k.db), { live: 2, versions: { 1: 'live', 2: 'live' } });

    // 앞서 내보낸 버전을 다시 내보내면 지금 버전이 그리로 간다 (상태는 live 그대로, 처음 내보낸 시각도 그대로)
    await k.db.update(appVersions).set({ publishedAt: new Date('2026-11-20T00:00:00Z') }).where(eq(appVersions.version, 1));
    await pub(k.db, 1);
    assert.deepEqual(await state(k.db), { live: 1, versions: { 1: 'live', 2: 'live' } });
    const [again] = await k.db.select().from(appVersions).where(eq(appVersions.version, 1));
    assert.equal(again.publishedAt?.toISOString(), '2026-11-20T00:00:00.000Z');
  } finally {
    await k.close();
  }
});

test('withdraw: uploaded → withdrawn. live 버전은 409 version_live', async () => {
  const k = await bundleKit();
  try {
    await setup(k, [1, 2, 3]);
    await pub(k.db, 1);
    await pub(k.db, 2);
    await pull(k.db, 3);
    assert.deepEqual(await state(k.db), { live: 2, versions: { 1: 'live', 2: 'live', 3: 'withdrawn' } });
    // 지금 버전도, 앞서 내보낸 버전도 거둘 수 없다 (내보낸 것을 거두는 길은 rollback이다)
    await assert.rejects(pull(k.db, 2), rule(409, 'version_live'));
    await assert.rejects(pull(k.db, 1), rule(409, 'version_live'));
    await assert.rejects(pull(k.db, 3), rule(409, 'version_withdrawn'));
    await assert.rejects(pull(k.db, 9), rule(404, 'not_found'));
    await assert.rejects(pull(k.db, 0), rule(400, 'invalid_version'));
    // 거둔 버전은 다시 내보낼 수 없다
    await assert.rejects(pub(k.db, 3), rule(409, 'version_withdrawn'));
    assert.deepEqual(await state(k.db), { live: 2, versions: { 1: 'live', 2: 'live', 3: 'withdrawn' } });
    // 거둬도 파일은 디스크에 그대로 있다 (내려 주지 않을 뿐이다)
    assert.deepEqual(await bundleFiles(k.dataDir), ['app/1.zip', 'app/2.zip', 'app/3.zip']);
  } finally {
    await k.close();
  }
});

test('rollback: 지금 버전은 withdrawn이 되고 직전에 내보낸 버전이 지금 버전이 된다. 갈 곳이 없으면 409 nothing_to_rollback', async () => {
  const k = await bundleKit();
  try {
    await setup(k, [1, 2, 3, 4]);
    await pub(k.db, 1);
    await pub(k.db, 2);
    assert.deepEqual(await back(k.db), { from: 2, to: 1 });
    assert.deepEqual(await state(k.db), { live: 1, versions: { 1: 'live', 2: 'withdrawn', 3: 'uploaded', 4: 'uploaded' } });

    // withdrawn은 다시 내보낼 수 없고 되돌릴 곳도 아니다
    await assert.rejects(pub(k.db, 2), rule(409, 'version_withdrawn'));
    await pub(k.db, 3);
    await pub(k.db, 4);
    // 4 → (3) → (2는 withdrawn이라 건너뛰고) 1
    assert.deepEqual(await back(k.db), { from: 4, to: 3 });
    assert.deepEqual(await back(k.db), { from: 3, to: 1 });
    assert.deepEqual(await state(k.db), { live: 1, versions: { 1: 'live', 2: 'withdrawn', 3: 'withdrawn', 4: 'withdrawn' } });
    await assert.rejects(back(k.db), rule(409, 'nothing_to_rollback'));
    assert.deepEqual(await state(k.db), { live: 1, versions: { 1: 'live', 2: 'withdrawn', 3: 'withdrawn', 4: 'withdrawn' } }, '아무것도 바뀌지 않는다');
  } finally {
    await k.close();
  }
});

test('rollback --to: 내보낸 적 있는 live 버전으로만 간다', async () => {
  const k = await bundleKit();
  try {
    await setup(k, [1, 2, 3, 4]);
    for (const v of [1, 2, 3]) await pub(k.db, v);
    await assert.rejects(back(k.db, 4), rule(409, 'version_not_live'), '올리기만 한 버전');
    await assert.rejects(back(k.db, 3), rule(409, 'nothing_to_rollback'), '지금 버전');
    await assert.rejects(back(k.db, 9), rule(404, 'not_found'));
    await assert.rejects(back(k.db, -1), rule(400, 'invalid_version'));
    assert.deepEqual(await back(k.db, 1), { from: 3, to: 1 });
    assert.deepEqual(await state(k.db), { live: 1, versions: { 1: 'live', 2: 'live', 3: 'withdrawn', 4: 'uploaded' } });
  } finally {
    await k.close();
  }
});

test('버전이 없거나 하나뿐일 때 rollback은 409 nothing_to_rollback', async () => {
  const k = await bundleKit();
  try {
    await assert.rejects(back(k.db), rule(409, 'nothing_to_rollback'), '아무 버전도 없다');
    await setup(k, [1]);
    await assert.rejects(back(k.db), rule(409, 'nothing_to_rollback'), '내보낸 버전이 없다');
    await pub(k.db, 1);
    await assert.rejects(back(k.db), rule(409, 'nothing_to_rollback'));
    assert.deepEqual(await state(k.db), { live: 1, versions: { 1: 'live' } }, '아무것도 바뀌지 않는다');
  } finally {
    await k.close();
  }
});
