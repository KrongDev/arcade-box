import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

/**
 * 안드로이드 껍데기 2.0.0 (스펙 5.4, 5.11). 스토어용 결과물(release)에 백업·평문 허용·섞인 콘텐츠 허용·로컬 주소가 남지 않게 지킨다.
 * 확인용 빌드(debug·rehearsal)만 로컬 서버(localhost, 10.0.2.2)에 평문으로 닿는다.
 */

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const APP = 'android/app/';
const MAIN = `${APP}src/main/`;

test('AndroidManifest: allowBackup이 false이고 기기 옮기기에서도 빼며(dataExtractionRules), usesCleartextTraffic을 켜지 않았다', () => {
  const manifest = read(`${MAIN}AndroidManifest.xml`);
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
  assert.doesNotMatch(manifest, /usesCleartextTraffic/);
  assert.doesNotMatch(manifest, /networkSecurityConfig/);
  // 백업과 기기 옮기기 둘 다에서 모든 자료를 뺀다 (Android 12 이상)
  const rules = read(`${MAIN}res/xml/data_extraction_rules.xml`);
  for (const section of ['cloud-backup', 'device-transfer']) {
    const body = new RegExp(`<${section}[^>]*>([\\s\\S]*?)</${section}>`).exec(rules)?.[1] ?? '';
    for (const domain of ['root', 'file', 'database', 'sharedpref', 'external']) assert.match(body, new RegExp(`<exclude domain="${domain}" path="\\." />`), `${section}: ${domain}`);
  }
});

test('main의 리소스에 network_security_config가 없다 (평문 허용은 debug와 rehearsal에만 있다)', () => {
  assert.equal(existsSync(new URL(`${MAIN}res/xml/network_security_config.xml`, root)), false);
  assert.equal(existsSync(new URL(`${APP}src/release`, root)), false);
  for (const flavor of ['debug', 'rehearsal']) {
    const config = read(`${APP}src/${flavor}/res/xml/network_security_config.xml`);
    // 기본은 평문 금지이고, 로컬 서버 둘에만 평문을 연다
    assert.match(config, /<base-config cleartextTrafficPermitted="false"/);
    const domains = [...config.matchAll(/<domain[^>]*>([^<]+)<\/domain>/g)].map((m) => m[1]).sort();
    assert.deepEqual(domains, ['10.0.2.2', 'localhost']);
    const manifest = read(`${APP}src/${flavor}/AndroidManifest.xml`);
    assert.match(manifest, /android:networkSecurityConfig="@xml\/network_security_config"/);
    assert.doesNotMatch(manifest, /usesCleartextTraffic="true"/);
  }
});

test('build.gradle: versionName이 2.0.0이고 versionCode는 ANDROID_VERSION_CODE, release와 rehearsal에 minifyEnabled true', () => {
  const gradle = read(`${APP}build.gradle`);
  assert.match(gradle, /versionName "2\.0\.0"/);
  assert.match(gradle, /versionCode\(\(System\.getenv\('ANDROID_VERSION_CODE'\)/);
  const buildTypes = gradle.slice(gradle.indexOf('    buildTypes {'));
  const block = (name: string) => new RegExp(`\\n        ${name} \\{([\\s\\S]*?)\\n        \\}`).exec(buildTypes)?.[1] ?? '';
  assert.match(block('release'), /minifyEnabled true/);
  assert.match(block('release'), /shrinkResources true/);
  // rehearsal: release와 같은 설정에 디버그 키로 서명한다 (스토어에 올리지 않는다)
  assert.match(block('rehearsal'), /initWith release/);
  assert.match(block('rehearsal'), /signingConfig signingConfigs\.debug/);
  assert.match(block('rehearsal'), /matchingFallbacks = \['release'\]/);
  assert.doesNotMatch(block('rehearsal'), /minifyEnabled false/);
  // release는 확인용 웹(로컬 주소, http 연결)이 들어 있으면 멈춘다
  assert.match(gradle, /checkStoreWebAssets/);
  assert.match(gradle, /preReleaseBuild/);
});

test('첫 화면과 웹뷰 바탕이 #101433이고 가운데에 앱 아이콘이 있다', () => {
  const colors = read(`${MAIN}res/values/colors.xml`);
  assert.match(colors, /<color name="splash_background">#101433<\/color>/);
  const styles = read(`${MAIN}res/values/styles.xml`);
  assert.match(styles, /<item name="windowSplashScreenBackground">@color\/splash_background<\/item>/);
  assert.match(styles, /<item name="windowSplashScreenAnimatedIcon">@drawable\/splash_icon<\/item>/);
  assert.match(styles, /<item name="android:windowBackground">@color\/splash_background<\/item>/);
  assert.match(styles, /<item name="android:background">@drawable\/splash<\/item>/);
  // Android 12 아래의 첫 화면 그림도 남색 바탕 가운데 아이콘이다 (옛 노란 그림 대신)
  assert.match(read(`${MAIN}res/drawable/splash.xml`), /@color\/splash_background[\s\S]*@drawable\/splash_icon/);
});

test('capacitor.config: webDir이 dist, LiveUpdate.readyTimeout이 10000, appId·serverDomain·publicKey가 없고 평문·섞인 콘텐츠를 열지 않는다', async () => {
  const { default: config } = (await import(new URL('capacitor.config.ts', root).href)) as { default: Record<string, any> };
  assert.equal(config.webDir, 'dist');
  assert.equal(config.android.backgroundColor, '#101433');
  assert.deepEqual(config.plugins.LiveUpdate, { readyTimeout: 10000, autoDeleteBundles: false });
  assert.equal(config.server?.cleartext, undefined);
  assert.equal(config.server?.url, undefined);
  assert.equal(config.android.allowMixedContent, undefined);
  const text = read('capacitor.config.ts');
  for (const word of ['serverDomain', 'publicKey', 'allowMixedContent', 'cleartext']) assert.ok(!text.includes(`${word}:`), word);
});

test('package.json: 부품 셋과 @noble/ed25519의 버전이 ^나 ~ 없이 고정돼 있다', () => {
  const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
  assert.deepEqual(
    {
      live: pkg.dependencies['@capawesome/capacitor-live-update'],
      google: pkg.dependencies['@capawesome/capacitor-google-sign-in'],
      secure: pkg.dependencies['@aparajita/capacitor-secure-storage'],
      noble: pkg.dependencies['@noble/ed25519'],
    },
    { live: '8.10.0', google: '0.1.4', secure: '8.0.1', noble: '3.2.0' },
  );
});

test('부품 셋이 네이티브 프로젝트에 들어갔다 (npx cap sync android)', () => {
  const settings = read('android/capacitor.settings.gradle');
  const build = read(`${APP}capacitor.build.gradle`);
  for (const p of ['capawesome-capacitor-live-update', 'capawesome-capacitor-google-sign-in', 'aparajita-capacitor-secure-storage']) {
    assert.match(settings, new RegExp(`include ':${p}'`));
    assert.match(build, new RegExp(`implementation project\\(':${p}'\\)`));
  }
});

test('첫 화면의 아이콘은 웹의 첫 그림(index.html의 boot-splash)과 같은 그림이고 160dp로 가운데에 있다', () => {
  const web = [...read('index.html').matchAll(/<path fill="(#[0-9a-fA-F]{6})" d="([^"]+)" \/>/g)].map((m) => `${m[1].toUpperCase()} ${m[2]}`);
  const icon = read(`${MAIN}res/drawable/splash_icon.xml`);
  const native = [...icon.matchAll(/android:fillColor="(#[0-9A-F]{6})" android:pathData="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);
  assert.ok(web.length >= 10);
  assert.deepEqual(native, web);
  // 288dp 칸 가운데에 16칸 그림을 한 칸 10dp로: (288 - 160) / 2 = 64
  assert.match(icon, /android:width="288dp"/);
  assert.match(icon, /android:translateX="64"[\s\S]*android:translateY="64"[\s\S]*android:scaleX="10"[\s\S]*android:scaleY="10"/);
});

test('capacitor.config: 부품의 결과를 logcat에 적지 않는다 (디버그 빌드에서도 세션 토큰이 로그에 나오지 않게)', async () => {
  const { default: config } = (await import(new URL('capacitor.config.ts', root).href)) as { default: Record<string, any> };
  assert.equal(config.loggingBehavior, 'none');
});

test('MainActivity: 첫 화면을 웹의 첫 그림이 보일 때까지 두고(onPageCommitVisible), 3초보다 오래 붙잡지 않는다', () => {
  const activity = read(`${MAIN}java/com/geonbox/arcadebox/MainActivity.java`);
  assert.match(activity, /SplashScreen\.installSplashScreen\(this\)[\s\S]*setKeepOnScreenCondition[\s\S]*super\.onCreate/);
  assert.match(activity, /onPageCommitVisible[\s\S]*webVisible = true/);
  assert.match(activity, /SPLASH_MAX_MS = 3000/);
});
