import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { TEST_ADMOB_APP_ID, TEST_ADMOB_REWARDED_UNIT_ID } from '../../../tools/app-config.ts';
import { assertStoreAppValues, assertStoreConfigKey, assertStoreWeb, readWebConfig } from '../../../tools/release/store-web.ts';
import { cleanupBuilds, tempDir, viteBuildTo } from '../../helpers/vite-build.ts';

/**
 * 스토어용 결과물의 마지막 관문 (스펙 5.3: 공개 키가 비었거나 개발용 키이면 스토어용 앱이 만들어지지 않는다).
 * Gradle의 release 빌드가 android에 들어간 웹으로 이 판정을 부른다. 운영 키의 공개 키와 같아야 통과한다 (긍정 확인).
 * 실제 vite 빌드로 본다.
 */

after(cleanupBuilds);
const root = new URL('../../../', import.meta.url).pathname;
const appConfig = JSON.parse(readFileSync(join(root, 'app.config.json'), 'utf8')) as {
  apiBase: string;
  googleWebClientId: string;
  admobAppId: string;
  admobRewardedUnitId: string;
  kakaoNativeAppKey: string;
};
function pair(): { pem: string; pub: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { pem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(), pub: publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64') };
}
const { pem: STORE_PEM, pub: STORE } = pair();
const { pem: DEV_PEM, pub: DEV } = pair();
/**
 * 스토어용 광고·카카오 값 (지어낸 값, 모양만 진짜와 같다). 저장소의 app.config.json은 운영자가 애드몹·카카오 앱을 만들기 전까지 비어 있어서
 * (광고·카카오 설계 7절), 스토어용 웹은 빌드한 조각의 그 자리를 이 값으로 채워 만든다
 */
const STORE_ADS = {
  admobAppId: 'ca-app-pub-1234567890123456~1234567890',
  admobRewardedUnitId: 'ca-app-pub-1234567890123456/1234567890',
  kakaoNativeAppKey: '0123456789abcdef0123456789abcdef',
};
const OK = { apiBase: appConfig.apiBase, storePublicKey: STORE, ...STORE_ADS };

/** 빌드한 조각 안의 글을 바꾼 사본 (설정 객체의 한 값만 바꿔 본다) */
function patched(dir: string, from: string | RegExp, to: string): string {
  const copy = tempDir();
  cpSync(dir, copy, { recursive: true });
  let hit = 0;
  for (const f of readdirSync(join(copy, 'assets')).filter((n) => n.endsWith('.js'))) {
    const path = join(copy, 'assets', f);
    const code = readFileSync(path, 'utf8');
    // 바꿀 곳을 찾은 수를 센다 (바꾼 뒤의 글이 같아도: 빈 키를 빈 키로)
    if (typeof from === 'string' ? !code.includes(from) : !new RegExp(from.source, from.flags).test(code)) continue;
    hit++;
    writeFileSync(path, code.replace(from, to));
  }
  assert.equal(hit, 1, `바꿀 곳이 하나여야 한다: ${from}`);
  return copy;
}

let store: Promise<{ empty: string; good: string }> | null = null;
/** 빌드한 조각의 공개 키 자리 (app.config.json에 든 값이 무엇이든: 비었거나 운영 키) */
const KEY_SLOT = /bundlePublicKey:([`"'])[A-Za-z0-9+/=]*\1/;
/** 빌드한 조각의 광고·카카오 자리 (app.config.json에 든 값이 무엇이든) */
const ADS_SLOT = /admobAppId:([`"'])[^`"']*\1,admobRewardedUnitId:([`"'])[^`"']*\2,kakaoNativeAppKey:([`"'])[^`"']*\3/;
const ads = (v: { admobAppId: string; admobRewardedUnitId: string; kakaoNativeAppKey: string }) =>
  `admobAppId:\`${v.admobAppId}\`,admobRewardedUnitId:\`${v.admobRewardedUnitId}\`,kakaoNativeAppKey:\`${v.kakaoNativeAppKey}\``;
/**
 * 운영 빌드 하나에서 공개 키만 바꾼 둘: 빈 키, 이 테스트의 운영 키. 저장소의 app.config.json에 운영 공개 키가 들어가도
 * (스펙 9절 1) 테스트가 그 값에 기대지 않게, 빌드한 조각의 키 자리를 직접 채운다
 */
function storeBuilds() {
  store ??= viteBuildTo('production', { ARCADE_BUNDLE_VERSION: '26112801' }).then((built) => {
    const withAds = patched(built, ADS_SLOT, ads(STORE_ADS));
    return {
      empty: patched(withAds, KEY_SLOT, 'bundlePublicKey:``'),
      good: patched(withAds, KEY_SLOT, `bundlePublicKey:\`${STORE}\``),
    };
  });
  return store;
}

test('readWebConfig: 빌드한 조각에서 설정 객체 하나를 읽는다', async () => {
  const { good } = await storeBuilds();
  assert.deepEqual(readWebConfig(good), {
    apiBase: appConfig.apiBase,
    bundlePublicKey: STORE,
    googleWebClientId: appConfig.googleWebClientId,
    minShellApi: 2,
    bundleVersion: 26112801,
    devLogin: false,
    ...STORE_ADS,
  });
});

test('readWebConfig: 새 키(애드몹·카카오)가 더해진 설정 객체도 하나만 찾고, 키 차례가 바뀌면 0개로 실패한다', async () => {
  const { good } = await storeBuilds();
  assert.equal(readWebConfig(good).kakaoNativeAppKey, STORE_ADS.kakaoNativeAppKey);
  // 개발용 로그인 다음 자리가 애드몹 앱 ID다: 둘의 차례를 바꾸면 설정 객체로 알아보지 않는다 (조용히 다른 값을 읽지 않게)
  const swapped = patched(good, /devLogin:(!0|!1),admobAppId:([`"'])(.*?)\2/, 'admobAppId:$2$3$2,devLogin:$1');
  assert.throws(() => readWebConfig(swapped), /설정.*0개/);
});

test('readWebConfig: 설정 객체가 없거나 둘 이상이면 던진다', async () => {
  const { good } = await storeBuilds();
  const none = tempDir();
  writeFileSync(join(none, 'index.html'), '<!doctype html>');
  assert.throws(() => readWebConfig(none), /설정.*0개/);
  const two = tempDir();
  cpSync(good, two, { recursive: true });
  const main = readdirSync(join(two, 'assets')).find((n) => /^index-.*\.js$/.test(n)) as string;
  cpSync(join(two, 'assets', main), join(two, 'assets', `copy-${main}`));
  assert.throws(() => readWebConfig(two), /설정.*2개/);
});

test('assertStoreWeb: 운영 키의 공개 키를 넣은 스토어용 웹은 통과한다', async () => {
  const { good } = await storeBuilds();
  assertStoreWeb(good, OK);
});

test('assertStoreWeb: 공개 키가 빈 운영 빌드는 멈춘다', async () => {
  const { empty } = await storeBuilds();
  assert.throws(() => assertStoreWeb(empty, OK), /비어/);
});

test('assertStoreWeb: 운영 키와 다른 키(개발용 키 등)는 멈춘다. 개발용 키인지 알아보지 않고 운영 키와 같은지로만 본다', async () => {
  const { good } = await storeBuilds();
  assert.throws(() => assertStoreWeb(patched(good, STORE, DEV), OK), /운영 키의 공개 키가 아니/);
  // 운영 키가 없는 맥에서는 스토어용을 만들지 않는다
  assert.throws(() => assertStoreWeb(good, { ...OK, storePublicKey: null }), /운영 키가 없/);
});

test('assertStoreWeb: 서버 주소가 app.config.json과 다르거나, 개발용 로그인이 켜져 있으면 멈춘다', async () => {
  const { good } = await storeBuilds();
  assert.throws(() => assertStoreWeb(good, { ...OK, apiBase: 'https://other.example' }), /서버 주소/);
  assert.throws(() => assertStoreWeb(patched(good, /devLogin:!1/, 'devLogin:!0'), OK), /개발용 로그인/);
});

test('assertStoreWeb: 확인용 빌드(rehearsal)는 로컬 주소든 https 터널 주소든 멈춘다', async () => {
  for (const apiBase of ['http://localhost:58080', 'https://tunnel.example']) {
    const dir = await viteBuildTo('rehearsal', { VITE_API_BASE: apiBase, VITE_DEV_BUNDLE_PUBLIC_KEY: DEV, VITE_DEV_LOGIN: '1' });
    assert.throws(() => assertStoreWeb(dir, OK), /서버 주소|개발용/, apiBase);
  }
  // 확인용 빌드는 운영 주소를 쓰지 않는다 (그래서 운영 주소에 개발용 로그인이 든 웹은 만들어지지 않는다)
  await assert.rejects(viteBuildTo('rehearsal', { VITE_API_BASE: appConfig.apiBase + '/', VITE_DEV_BUNDLE_PUBLIC_KEY: STORE, VITE_DEV_LOGIN: '1' }), /운영/);
});

test('assertStoreWeb: 조각에 로컬 서버 주소가 있거나 connect-src가 서버 주소 하나가 아니면 멈춘다', async () => {
  const { good } = await storeBuilds();
  const local = tempDir();
  cpSync(good, local, { recursive: true });
  writeFileSync(join(local, 'assets', 'extra-1.js'), 'export const u = "http://10.0.2.2:58080";');
  assert.throws(() => assertStoreWeb(local, OK), /로컬 서버 주소/);
  const csp = tempDir();
  cpSync(good, csp, { recursive: true });
  const html = readFileSync(join(csp, 'index.html'), 'utf8').replace(`connect-src ${appConfig.apiBase}`, `connect-src ${appConfig.apiBase} https://evil.example`);
  writeFileSync(join(csp, 'index.html'), html);
  assert.throws(() => assertStoreWeb(csp, OK), /connect-src/);
});

test('assertStoreWeb: 보상형 단위가 테스트 ID거나 app.config.json과 다르면 멈춘다', async () => {
  const { good } = await storeBuilds();
  const testUnit = patched(good, ADS_SLOT, ads({ ...STORE_ADS, admobRewardedUnitId: TEST_ADMOB_REWARDED_UNIT_ID }));
  assert.throws(() => assertStoreWeb(testUnit, OK), /테스트 광고 단위/);
  // app.config.json도 테스트 단위여도 멈춘다 (같기만 하면 통과하지 않는다)
  assert.throws(() => assertStoreWeb(testUnit, { ...OK, admobRewardedUnitId: TEST_ADMOB_REWARDED_UNIT_ID }), /테스트 광고 단위/);
  assert.throws(() => assertStoreWeb(good, { ...OK, admobRewardedUnitId: 'ca-app-pub-1234567890123456/9999999999' }), /admobRewardedUnitId.*app\.config\.json/);
  // 애드몹 앱 ID도 같다 (매니페스트 쪽은 Gradle의 checkStoreNativeConfig가 본다)
  const testApp = patched(good, ADS_SLOT, ads({ ...STORE_ADS, admobAppId: TEST_ADMOB_APP_ID }));
  assert.throws(() => assertStoreWeb(testApp, { ...OK, admobAppId: TEST_ADMOB_APP_ID }), /테스트 앱 ID/);
  const emptyUnit = patched(good, ADS_SLOT, ads({ ...STORE_ADS, admobRewardedUnitId: '' }));
  assert.throws(() => assertStoreWeb(emptyUnit, { ...OK, admobRewardedUnitId: '' }), /보상형 광고 단위.*비었/);
});

test('assertStoreWeb: kakaoNativeAppKey가 비면 멈춘다 (app.config.json과 다른 키도)', async () => {
  const { good } = await storeBuilds();
  const empty = patched(good, ADS_SLOT, ads({ ...STORE_ADS, kakaoNativeAppKey: '' }));
  assert.throws(() => assertStoreWeb(empty, { ...OK, kakaoNativeAppKey: '' }), /카카오 네이티브 앱 키.*비었/);
  assert.throws(() => assertStoreWeb(good, { ...OK, kakaoNativeAppKey: 'fedcba9876543210fedcba9876543210' }), /kakaoNativeAppKey.*app\.config\.json/);
});

test('assertStoreAppValues (빌드 전, app.config.json의 광고·카카오 값): 비었거나 구글의 테스트 ID면 멈추고, 스토어 모양 값이면 통과', () => {
  assertStoreAppValues(STORE_ADS, 'app.config.json');
  for (const [bad, message] of [
    [{ admobAppId: '' }, /애드몹 앱 ID/],
    [{ admobAppId: TEST_ADMOB_APP_ID }, /테스트 앱 ID/],
    [{ admobRewardedUnitId: '' }, /보상형 광고 단위/],
    [{ admobRewardedUnitId: TEST_ADMOB_REWARDED_UNIT_ID }, /테스트 광고 단위/],
    [{ admobRewardedUnitId: STORE_ADS.admobAppId }, /보상형 광고 단위/],
    [{ kakaoNativeAppKey: '' }, /카카오 네이티브 앱 키/],
    [{ kakaoNativeAppKey: 'kakao key' }, /카카오 네이티브 앱 키/],
  ] as const) {
    assert.throws(() => assertStoreAppValues({ ...STORE_ADS, ...bad }, 'app.config.json'), message, JSON.stringify(bad));
  }
});

test('assertStoreConfigKey (빌드 전, app.config.json의 값): 빈 값·운영 키 없음·다른 키는 멈추고 운영 키면 통과', () => {
  assert.throws(() => assertStoreConfigKey('', STORE), /비어/);
  assert.throws(() => assertStoreConfigKey(DEV, STORE), /운영 키의 공개 키가 아니/);
  assert.throws(() => assertStoreConfigKey(STORE, null), /운영 키가 없/);
  assertStoreConfigKey(STORE, STORE);
});

/**
 * 운영 키 자리(~/dev/secrit/arcade-box-bundle/private.pem)에 임시 키를 둔 HOME으로 묶음 도구를 부른다.
 * keyMode를 느슨하게(0o644) 주면 도구가 키를 읽으려는 순간 "권한이 느슨해요"로 멈춘다: 키를 읽기 전에 멈췄는지 가르는 데 쓴다
 */
function cliWithHome(args: string[], extraEnv: Record<string, string> = {}, keyMode = 0o600) {
  const home = tempDir();
  const keyDir = join(home, 'dev', 'secrit', 'arcade-box-bundle');
  mkdirSync(keyDir, { recursive: true, mode: 0o700 });
  writeFileSync(join(keyDir, 'private.pem'), STORE_PEM, { mode: keyMode });
  chmodSync(join(keyDir, 'private.pem'), keyMode);
  return spawnSync(process.execPath, [join(root, 'tools/release/cli.ts'), ...args], { encoding: 'utf8', env: { ...process.env, HOME: home, ...extraEnv } });
}

/**
 * 저장소의 app.config.json에 스토어용 광고·카카오 값이 들어갔는지. 운영자가 애드몹·카카오 앱을 만들어 값을 넣기 전까지는 아니다 (광고·카카오 설계 7절):
 * 그동안 스토어용 앱(npm run build:android, Gradle release)은 만들어지지 않는 것이 맞다
 */
const storeAppReady = (() => {
  try {
    assertStoreAppValues(appConfig, 'app.config.json');
    return true;
  } catch {
    return false;
  }
})();

test('store-check: app.config.json의 광고·카카오 값이 스토어용이 아니면 운영 키 파일을 읽기 전에 멈춘다 (npm run build:android의 첫 단계, Gradle release의 웹 관문)', { skip: storeAppReady && 'app.config.json에 스토어용 값이 들어가 있다' }, async () => {
  const { good } = await storeBuilds();
  for (const args of [['store-check'], ['store-check', '--web', good]]) {
    const r = cliWithHome(args, {}, 0o644);
    assert.notEqual(r.status, 0, args.join(' '));
    assert.match(r.stderr, /app\.config\.json.*(애드몹|보상형|카카오)/, args.join(' '));
    assert.doesNotMatch(r.stderr, /권한/, '키를 읽기 전에 멈춘다');
  }
});

test('store-check --web: 운영 키 자리의 키와 같으면 통과하고, ARCADE_BUNDLE_KEY가 다른 키를 가리켜도 판정이 바뀌지 않는다', { skip: !storeAppReady && 'app.config.json에 아직 스토어용 광고·카카오 값이 없다 (위 테스트가 멈추는 것을 본다)' }, async () => {
  const built = await viteBuildTo('production', { ARCADE_BUNDLE_VERSION: '26112801' });
  const good = patched(built, KEY_SLOT, `bundlePublicKey:\`${STORE}\``);
  const ok = cliWithHome(['store-check', '--web', good]);
  assert.equal(ok.status, 0, ok.stderr);
  // 시험용 키를 가리키는 ARCADE_BUNDLE_KEY는 운영 쪽 판정에 쓰이지 않는다
  const devKeyFile = join(tempDir(), 'dev.pem');
  writeFileSync(devKeyFile, DEV_PEM, { mode: 0o600 });
  const sneaky = cliWithHome(['store-check', '--web', patched(good, STORE, DEV)], { ARCADE_BUNDLE_KEY: devKeyFile });
  assert.notEqual(sneaky.status, 0);
  assert.match(sneaky.stderr, /운영 키의 공개 키가 아니/);
});

test('확인용 앱을 운영 키로 만든 뒤(release/local.json에 운영 공개 키)에도 스토어 쪽 판정은 멈추지 않는다: 판정에 local.json을 쓰지 않는다', async () => {
  const { good } = await storeBuilds();
  // 판정 함수는 운영 키 하나만 받는다 (개발용 키 목록을 받지 않는다)
  assert.equal(assertStoreWeb.length, 2);
  assert.equal(assertStoreConfigKey.length, 2);
  const source = readFileSync(join(root, 'tools/release/store-web.ts'), 'utf8');
  assert.ok(!/readSavedLocal|local\.json|DEV_KEY/.test(source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
  // 운영 키로 만든 확인용 웹(로컬 주소)은 스토어용이 아니라 멈추지만, 같은 키의 스토어용 웹은 통과한다
  const rehearsal = await viteBuildTo('rehearsal', { VITE_API_BASE: 'http://localhost:58080', VITE_DEV_BUNDLE_PUBLIC_KEY: STORE });
  assert.throws(() => assertStoreWeb(rehearsal, OK), /서버 주소/);
  assertStoreWeb(good, OK);
});
