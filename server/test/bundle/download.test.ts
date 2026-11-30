import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { findDownload, publish, rollback, withdraw } from '../../src/bundle/index.ts';
import { appVersions } from '../../src/bundle/schema.ts';
import type { Db } from '../../src/shared/db/index.ts';
import { call } from '../helpers/http.ts';
import { bundleKit, codeOf, sha256Hex, type BundleKit } from './helpers.ts';

const keyOf = async (db: Db, version: number) => (await db.select().from(appVersions).where(eq(appVersions.version, version)))[0].downloadKey;
const url = (file: string, key?: string) => `/v2/app/bundles/${file}${key === undefined ? '' : `?key=${encodeURIComponent(key)}`}`;

async function closing(k: BundleKit, run: () => Promise<void>) {
  try {
    await run();
  } finally {
    await k.close();
  }
}

test('내보낸 버전은 누구나 받고 cache-control이 public, max-age=31536000, immutable이며 content-length가 파일 크기와 같다', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    const v1 = await k.add(1, { live: true });
    const v2 = await k.add(2, { live: true });
    for (const [file, bytes] of [['2.zip', v2], ['1.zip', v1]] as const) {
      // 지금 버전이 아니어도 내보낸 적 있는(live) 버전은 받는다 (앱이 낮은 버전으로 돌아갈 수 있게)
      const r = await call(k.handler, 'GET', url(file));
      assert.equal(r.status, 200, file);
      assert.ok(r.raw.equals(bytes), file);
      assert.equal(r.headers['content-type'], 'application/zip');
      assert.equal(r.headers['content-length'], String(bytes.length));
      assert.equal(r.headers['cache-control'], 'public, max-age=31536000, immutable');
      assert.equal(r.headers['x-content-type-options'], 'nosniff');
    }
    // 서명한 sha256과 같은 내용이다
    const [row] = await k.db.select().from(appVersions).where(eq(appVersions.version, 2));
    assert.equal(sha256Hex((await call(k.handler, 'GET', url('2.zip'))).raw), row.sha256);
    // 열쇠를 붙여 와도(틀려도) 내보낸 버전은 준다
    assert.equal((await call(k.handler, 'GET', url('2.zip', 'wrong'))).status, 200);

    // HEAD는 본문 없이 같은 머리글이다
    const head = await call(k.handler, 'HEAD', url('2.zip'));
    assert.equal(head.status, 200);
    assert.equal(head.raw.length, 0);
    assert.equal(head.headers['content-length'], String(v2.length));
    assert.equal((await call(k.handler, 'POST', url('2.zip'))).status, 405);
  });
});

test('올리기만 한 버전은 열쇠가 없거나 틀리면 404, 맞으면 200이고 private, no-store', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    await k.add(1, { live: true });
    const bytes = await k.add(2);
    const key = await keyOf(k.db, 2);
    const key1 = await keyOf(k.db, 1);
    for (const bad of [undefined, '', 'wrong', key.slice(0, -1), `${key}x`, key.toUpperCase() === key ? key.toLowerCase() : key.toUpperCase(), key1]) {
      const r = await call(k.handler, 'GET', url('2.zip', bad));
      assert.equal(r.status, 404, JSON.stringify(bad));
      assert.equal(codeOf(r.body), 'not_found');
      assert.equal(r.raw.includes('PK-bundle'), false, '묶음 내용이 나가지 않는다');
    }
    const r = await call(k.handler, 'GET', url('2.zip', key));
    assert.equal(r.status, 200);
    assert.ok(r.raw.equals(bytes));
    assert.equal(r.headers['content-length'], String(bytes.length));
    assert.equal(r.headers['cache-control'], 'private, no-store');

    // 내보내면 열쇠 없이 받고 오래 캐시한다
    await k.db.transaction((tx) => publish(tx, 2));
    const pub = await call(k.handler, 'GET', url('2.zip'));
    assert.equal(pub.status, 200);
    assert.equal(pub.headers['cache-control'], 'public, max-age=31536000, immutable');
  });
});

test('거둔 버전은 열쇠가 맞아도 404', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    await k.add(1, { live: true });
    await k.add(2, { live: true });
    await k.add(3);
    const key2 = await keyOf(k.db, 2);
    const key3 = await keyOf(k.db, 3);
    await k.db.transaction((tx) => withdraw(tx, 3));
    await k.db.transaction((tx) => rollback(tx)); // 2 → withdrawn
    for (const [file, key] of [['3.zip', key3], ['2.zip', key2], ['2.zip', undefined]] as const) {
      const r = await call(k.handler, 'GET', url(file, key));
      assert.equal(r.status, 404, `${file} ${key}`);
      assert.equal(r.raw.includes('PK-bundle'), false);
    }
    assert.equal((await call(k.handler, 'GET', url('1.zip'))).status, 200);
    // 없는 버전도 404
    assert.equal((await call(k.handler, 'GET', url('9.zip'))).status, 404);
    assert.equal(await findDownload(k.db, 9, null), null);
    assert.equal(await findDownload(k.db, 3, key3), null);
    assert.deepEqual(await findDownload(k.db, 1, null), { path: 'bundles/app/1.zip', shared: true });
    // 모양이 틀린 버전은 DB에 묻지 않고 null이다
    for (const bad of [0, -1, 1.5, Number.NaN, 2 ** 31, Number.MAX_SAFE_INTEGER + 2]) assert.equal(await findDownload(k.db, bad, null), null, String(bad));
  });
});

for (const name of ['../1.zip', '01.zip', '1.zip.zip', 'abc.zip', '1', '1.tar', '0.zip', '-1.zip', '2147483648.zip', '%2e%2e%2f1.zip', '1.zip%00', '1e0.zip', '0x1.zip', '+1.zip', '1 .zip', ' 1.zip', '1/../1.zip', '%EF%BC%91.zip', '.zip', '99999999999999999999.zip']) {
  test(`${name}: 404이고 파일을 내주지 않는다`, async () => {
    const k = await bundleKit();
    await closing(k, async () => {
      await k.add(1, { live: true });
      // 경로가 풀리면 닿을 자리에 미끼 파일을 둔다
      await mkdir(join(k.dataDir, 'bundles', 'app'), { recursive: true });
      for (const bait of ['01.zip', '1.zip.zip', 'abc.zip', '1', '1.tar', '0.zip', '-1.zip']) await writeFile(join(k.dataDir, 'bundles', 'app', bait), 'PK-bundle BAIT');
      await writeFile(join(k.dataDir, 'bundles', '1.zip'), 'PK-bundle BAIT');
      const r = await call(k.handler, 'GET', `/v2/app/bundles/${name.includes('%') ? name : encodeURIComponent(name)}`);
      assert.equal(r.status, 404);
      assert.equal(r.raw.includes('PK-bundle'), false, '파일 내용이 나가지 않는다');
    });
  });
}

test('모양이 틀린 파일 이름은 DB도 보지 않는다 (DB가 닫혀 있어도 404)', async () => {
  const k = await bundleKit();
  await k.close();
  const r = await call(k.handler, 'GET', url('abc.zip'));
  assert.equal(r.status, 404);
  assert.equal(codeOf(r.body), 'not_found');
});

test('묶음 내려받기는 IP마다 분당 30번이다', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    await k.add(1, { live: true });
    for (let i = 0; i < 30; i++) assert.equal((await call(k.handler, 'HEAD', url('1.zip'), { ip: '10.0.0.1' })).status, 200, `${i + 1}번째`);
    const over = await call(k.handler, 'GET', url('1.zip'), { ip: '10.0.0.1' });
    assert.equal(over.status, 429);
    assert.equal(codeOf(over.body), 'rate_limited');
    assert.equal((await call(k.handler, 'HEAD', url('1.zip'), { ip: '10.0.0.2' })).status, 200);
    k.clock.advance(60_000);
    assert.equal((await call(k.handler, 'HEAD', url('1.zip'), { ip: '10.0.0.1' })).status, 200);
  });
});
