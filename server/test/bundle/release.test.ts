import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import { setTester } from '../../src/account/index.ts';
import { setNumber } from '../../src/admin/index.ts';
import { publish, release, reportFailure, rollback, withdraw } from '../../src/bundle/index.ts';
import { appVersions } from '../../src/bundle/schema.ts';
import type { Db } from '../../src/shared/db/index.ts';
import { loginGuest } from '../account/helpers.ts';
import { call } from '../helpers/http.ts';
import { bundleKit, NOW, sha256Hex, type BundleKit } from './helpers.ts';

const failsOf = async (db: Db) => Object.fromEntries((await db.select().from(appVersions)).map((r) => [r.version, r.failReports]));
const keyOf = async (db: Db, version: number) => (await db.select().from(appVersions).where(eq(appVersions.version, version)))[0].downloadKey;

async function closing(k: BundleKit, run: () => Promise<void>) {
  try {
    await run();
  } finally {
    await k.close();
  }
}

async function tester(k: BundleKit) {
  const me = await loginGuest(k.db, NOW);
  assert.equal(await k.db.transaction((tx) => setTester(tx, me.userId, true)), true);
  return me;
}

test('내보낸 버전이 없으면 { version: null, minSupportedShellApi: 2 }', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    await k.add(1); // 올리기만 함
    const r = await call(k.handler, 'GET', '/v2/app/release');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { version: null, minSupportedShellApi: 2 });
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.deepEqual(await release(k.db, { tester: false }), { version: null, minSupportedShellApi: 2 });
  });
});

test('지금 버전이 있으면 channel live와 /v2/app/bundles/<버전>.zip을 준다', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    await k.add(26112701, { live: true, minShellApi: 2 });
    const bytes = await k.add(26112702, { live: true, minShellApi: 3 });
    await k.add(26112703); // 올리기만 함
    const [row] = await k.db.select().from(appVersions).where(eq(appVersions.version, 26112702));
    const want = {
      version: 26112702,
      sizeBytes: bytes.length,
      sha256: sha256Hex(bytes),
      signature: row.signature,
      minShellApi: 3,
      url: '/v2/app/bundles/26112702.zip',
      channel: 'live',
      minSupportedShellApi: 2,
    };
    const anon = await call(k.handler, 'GET', '/v2/app/release');
    assert.equal(anon.status, 200);
    assert.deepEqual(anon.body, want);
    assert.equal(anon.headers['cache-control'], 'no-store', '테스터에 따라 답이 달라서 캐시하지 않는다');
    // 테스터가 아닌 세션, 틀린 토큰도 같은 답이다 (로그인은 선택)
    const me = await loginGuest(k.db, NOW);
    assert.deepEqual((await call(k.handler, 'GET', '/v2/app/release', { token: me.token })).body, want);
    assert.deepEqual((await call(k.handler, 'GET', '/v2/app/release', { token: 'x'.repeat(43) })).body, want);

    // 되돌리면 직전 버전을 알려 준다
    await k.db.transaction((tx) => rollback(tx));
    const back = (await call(k.handler, 'GET', '/v2/app/release')).body as { version: number; url: string };
    assert.equal(back.version, 26112701);
    assert.equal(back.url, '/v2/app/bundles/26112701.zip');
  });
});

test('테스터에게는 지금 버전보다 높은 uploaded 가운데 가장 높은 것을 channel test와 ?key=가 붙은 주소로 준다', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    await k.add(1, { live: true });
    await k.add(2);
    const bytes = await k.add(3, { minShellApi: 4 });
    const me = await tester(k);
    const [row] = await k.db.select().from(appVersions).where(eq(appVersions.version, 3));
    const r = await call(k.handler, 'GET', '/v2/app/release', { token: me.token });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, {
      version: 3,
      sizeBytes: bytes.length,
      sha256: sha256Hex(bytes),
      signature: row.signature,
      minShellApi: 4,
      url: `/v2/app/bundles/3.zip?key=${row.downloadKey}`,
      channel: 'test',
      minSupportedShellApi: 2,
    });
    assert.equal(r.headers['cache-control'], 'no-store');

    // 3을 내보내면 테스터도 live를 받는다 (열쇠 없는 주소)
    await k.db.transaction((tx) => publish(tx, 3));
    const after = (await call(k.handler, 'GET', '/v2/app/release', { token: me.token })).body as { version: number; channel: string; url: string };
    assert.deepEqual([after.version, after.channel, after.url], [3, 'live', '/v2/app/bundles/3.zip']);

    // 내보낸 버전이 없어도 테스터는 올리기만 한 가장 높은 버전을 받는다
    const k2 = await bundleKit();
    await closing(k2, async () => {
      await k2.add(5);
      await k2.add(6);
      const t2 = await tester(k2);
      const got = (await call(k2.handler, 'GET', '/v2/app/release', { token: t2.token })).body as { version: number; channel: string };
      assert.deepEqual([got.version, got.channel], [6, 'test']);
      assert.deepEqual((await call(k2.handler, 'GET', '/v2/app/release')).body, { version: null, minSupportedShellApi: 2 });
    });
  });
});

test('테스터가 아니면 uploaded 버전을 주지 않는다. 지금 버전보다 낮은 uploaded와 거둔 버전은 테스터에게도 주지 않는다', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    await k.add(1);
    await k.add(2, { live: true });
    await k.add(3);
    const me = await tester(k);
    const other = await loginGuest(k.db, NOW);
    const ask = async (token?: string) => {
      const body = (await call(k.handler, 'GET', '/v2/app/release', token ? { token } : {})).body as { version: number; channel: string };
      return [body.version, body.channel];
    };
    assert.deepEqual(await ask(other.token), [2, 'live'], '테스터가 아닌 세션');
    assert.deepEqual(await ask(), [2, 'live'], '세션 없음');
    assert.deepEqual(await ask(me.token), [3, 'test']);

    // 3을 거두면 테스터도 live(2)를 받는다. 1은 지금 버전보다 낮은 uploaded라 주지 않는다
    await k.db.transaction((tx) => withdraw(tx, 3));
    assert.deepEqual(await ask(me.token), [2, 'live']);

    // 테스터 표시를 끄면 더는 받지 않는다
    await k.add(4);
    assert.deepEqual(await ask(me.token), [4, 'test']);
    await k.db.transaction((tx) => setTester(tx, me.userId, false));
    assert.deepEqual(await ask(me.token), [2, 'live']);
    assert.deepEqual(await release(k.db, { tester: true }).then((r) => [r.version, 'channel' in r ? r.channel : null]), [4, 'test']);
  });
});

test('?failed=<있는 버전>은 그 버전의 fail_reports를 1 올린다', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    await k.add(1, { live: true });
    await k.add(2, { live: true });
    const r = await call(k.handler, 'GET', '/v2/app/release?failed=2');
    assert.equal(r.status, 200);
    assert.equal((r.body as { version: number }).version, 2, '답은 그대로다');
    await call(k.handler, 'GET', '/v2/app/release?failed=2');
    await call(k.handler, 'GET', '/v2/app/release?failed=1');
    assert.deepEqual(await failsOf(k.db), { 1: 1, 2: 2 });
    // 없는 버전은 조용히 넘어간다
    const none = await call(k.handler, 'GET', '/v2/app/release?failed=99');
    assert.equal(none.status, 200);
    await reportFailure(k.db, 12345);
    assert.deepEqual(await failsOf(k.db), { 1: 1, 2: 2 });
    // 누가 보냈는지는 남기지 않는다: 세션이 있어도 같은 수만 오른다
    const me = await loginGuest(k.db, NOW);
    await call(k.handler, 'GET', '/v2/app/release?failed=1', { token: me.token });
    assert.deepEqual(await failsOf(k.db), { 1: 2, 2: 2 });
  });
});

test('실패 보고를 세다가 DB 오류가 나도 지금 버전은 답한다', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    await k.add(1, { live: true });
    // app_versions의 UPDATE를 모두 실패하게 한다 (문장 시간 제한 같은 오류 대신)
    await k.db.execute(sql`create function app.no_update() returns trigger language plpgsql as $$ begin raise exception 'update blocked'; end $$`);
    await k.db.execute(sql`create trigger no_update before update on app.app_versions for each row execute function app.no_update()`);
    const r = await call(k.handler, 'GET', '/v2/app/release?failed=1');
    assert.equal(r.status, 200);
    assert.equal((r.body as { version: number }).version, 1);
    assert.deepEqual(await failsOf(k.db), { 1: 0 });
  });
});

for (const bad of ['0', '-1', '1.5', 'abc', '99999999999', '9999999999', '2147483648', '01', '']) {
  test(`?failed=${bad}는 무시하고 200을 준다`, async () => {
    const k = await bundleKit();
    await closing(k, async () => {
      await k.add(1, { live: true });
      const r = await call(k.handler, 'GET', `/v2/app/release?failed=${encodeURIComponent(bad)}`);
      assert.equal(r.status, 200);
      assert.equal((r.body as { version: number }).version, 1);
      assert.deepEqual(await failsOf(k.db), { 1: 0 });
    });
  });
}

test('min_supported_shell_api 설정값을 바꾸면 답의 minSupportedShellApi가 바뀐다', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    await k.db.transaction((tx) => setNumber(tx, 'min_supported_shell_api', 5));
    assert.deepEqual((await call(k.handler, 'GET', '/v2/app/release')).body, { version: null, minSupportedShellApi: 5 });
    await k.add(1, { live: true });
    assert.equal(((await call(k.handler, 'GET', '/v2/app/release')).body as { minSupportedShellApi: number }).minSupportedShellApi, 5);
  });
});

test('지금 버전 묻기는 IP마다 분당 60번이다', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    for (let i = 0; i < 60; i++) assert.equal((await call(k.handler, 'GET', '/v2/app/release', { ip: '10.0.0.1' })).status, 200, `${i + 1}번째`);
    assert.equal((await call(k.handler, 'GET', '/v2/app/release', { ip: '10.0.0.1' })).status, 429);
    assert.equal((await call(k.handler, 'GET', '/v2/app/release', { ip: '10.0.0.2' })).status, 200, '다른 IP는 따로 센다');
    k.clock.advance(60_000);
    assert.equal((await call(k.handler, 'GET', '/v2/app/release', { ip: '10.0.0.1' })).status, 200);
    assert.equal((await call(k.handler, 'POST', '/v2/app/release')).status, 405);
  });
});

test('지금 버전 열쇠는 테스터 답에만 나온다', async () => {
  const k = await bundleKit();
  await closing(k, async () => {
    await k.add(1, { live: true });
    await k.add(2);
    const key = await keyOf(k.db, 2);
    const anon = await call(k.handler, 'GET', '/v2/app/release');
    assert.equal(anon.raw.toString('utf8').includes(key), false);
  });
});
