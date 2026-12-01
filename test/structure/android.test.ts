import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

/**
 * 안드로이드 껍데기 2.1.0 (스펙 5.4, 5.11, 광고·카카오 설계 5.3). 스토어용 결과물(release)에 백업·평문 허용·섞인 콘텐츠 허용·로컬 주소가 남지 않게 지킨다.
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

test('build.gradle: versionName이 2.1.0(껍데기 번호 2 그대로)이고 versionCode는 6(ANDROID_VERSION_CODE로 바꿀 수 있음), release와 rehearsal에 minifyEnabled true', () => {
  const gradle = read(`${APP}build.gradle`);
  assert.match(gradle, /versionName "2\.1\.0"/);
  assert.match(gradle, /versionCode\(\(System\.getenv\('ANDROID_VERSION_CODE'\) \?: '6'\) as int\)/);
  // 묶음이 요구하는 껍데기 번호(minShellApi)는 2 그대로다: 2.0.0도 새 묶음을 받는다 (버튼만 숨긴다)
  assert.equal((JSON.parse(read('app.config.json')) as { minShellApi: number }).minShellApi, 2);
  const buildTypes = gradle.slice(gradle.indexOf('    buildTypes {'));
  const block = (name: string) => new RegExp(`\\n        ${name} \\{([\\s\\S]*?)\\n        \\}`).exec(buildTypes)?.[1] ?? '';
  assert.match(block('release'), /minifyEnabled true/);
  assert.match(block('release'), /shrinkResources true/);
  // rehearsal: release와 같은 설정에 디버그 키로 서명한다 (스토어에 올리지 않는다)
  assert.match(block('rehearsal'), /initWith release/);
  assert.match(block('rehearsal'), /signingConfig signingConfigs\.debug/);
  assert.match(block('rehearsal'), /matchingFallbacks = \['release'\]/);
  assert.doesNotMatch(block('rehearsal'), /minifyEnabled false/);
  // release에는 디버그 서명·디버깅·평문 허용이 없다 (업로드 키가 없으면 서명하지 않을 뿐 디버그 키로 서명하지 않는다)
  for (const bad of ['signingConfigs.debug', 'debuggable true', 'networkSecurityConfig', 'usesCleartextTraffic', 'minifyEnabled false']) {
    assert.ok(!block('release').includes(bad), `release: ${bad}`);
  }
  // release 빌드 앞에서 웹이 스토어용인지(판정은 묶음 도구 store-check --web, node는 저장소 맨 위에서 돈다), 앱 설정이 스토어용인지 본다
  assert.match(gradle, /\ntasks\.matching \{ it\.name == 'preReleaseBuild' \}\.configureEach \{ dependsOn checkStoreWebAssets, checkStoreNativeConfig \}\n/);
  const task = /def checkStoreWebAssets = tasks\.register\('checkStoreWebAssets'\) \{([\s\S]*?)\n\}\n/.exec(gradle)?.[1] ?? '';
  assert.match(task, /new ProcessBuilder\('node', 'tools\/release\/cli\.ts', 'store-check', '--web', 'android\/app\/src\/main\/assets\/public'\)/);
  assert.match(task, /\.directory\(repoRoot\)/);
  assert.match(task, /def repoRoot = rootProject\.projectDir\.parentFile/);
  assert.match(task, /if \(code != 0\) \{\s*throw new GradleException\(.*\$\{output/);
});

test('release 관문(checkStoreNativeConfig): release에 들어갈 애드몹 앱 ID가 비었거나 구글의 테스트 ID이면, 카카오 키가 비면 release를 만들지 않는다', () => {
  const gradle = read(`${APP}build.gradle`);
  const task = /def checkStoreNativeConfig = tasks\.register\('checkStoreNativeConfig'\) \{([\s\S]*?)\n\}\n/.exec(gradle)?.[1] ?? '';
  // 파일이 아니라 release 매니페스트에 실제로 들어갈 값(기본 설정 + release의 자리)을 본다
  assert.match(task, /def placeholders = android\.defaultConfig\.manifestPlaceholders \+ android\.buildTypes\.release\.manifestPlaceholders/);
  assert.match(task, /admobAppId ==~ \/ca-app-pub-\\d\+~\\d\+\//);
  assert.match(task, /admobAppId == TEST_ADMOB_APP_ID/);
  assert.match(task, /kakaoNativeAppKey ==~ \/\[0-9A-Za-z\]\+\//);
  assert.match(task, /throw new GradleException\(/);
  // 앱 설정 관문이 웹 관문보다 먼저 돈다: 웹 관문은 운영 키 파일에서 공개 키를 구하므로, 설정이 틀린 맥에서 그 파일을 읽기 전에 멈춘다
  assert.match(gradle, /\ncheckStoreWebAssets\.configure \{ mustRunAfter checkStoreNativeConfig \}\n/);
});

test('proguard-rules.pro: 카카오 SDK가 코드 줄이기(R8 전체 모드)에서 돌도록 카카오 문서의 규칙을 넣었다 (모델 필드, retrofit 인터페이스)', () => {
  const rules = read(`${APP}proguard-rules.pro`);
  for (const line of [
    '-keep class com.kakao.sdk.**.model.* { <fields>; }',
    '-dontwarn org.bouncycastle.jsse.**',
    '-dontwarn org.conscrypt.*',
    '-dontwarn org.openjsse.**',
    '-if interface * { @retrofit2.http.* <methods>; }',
    '-keep,allowobfuscation interface <1>',
    '-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation',
    '-if interface * { @retrofit2.http.* public *** *(...); }',
    '-keep,allowoptimization,allowshrinking,allowobfuscation class <3>',
    '-keep,allowobfuscation,allowshrinking class retrofit2.Response',
  ]) {
    assert.ok(rules.split('\n').includes(line), line);
  }
  // 우리 부품은 Capacitor의 보호 규칙(@CapacitorPlugin, @PluginMethod)이 이름을 지킨다: 따로 keep을 두지 않는다
  assert.doesNotMatch(rules, /KakaoLoginPlugin/);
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

test('package.json: 애드몹 부품(@capacitor-community/admob)은 8.4.1로 고정하고 네이티브 프로젝트에 들어갔다 (npx cap sync android)', () => {
  const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
  assert.equal(pkg.dependencies['@capacitor-community/admob'], '8.4.1');
  assert.match(read('android/capacitor.settings.gradle'), /include ':capacitor-community-admob'/);
  assert.match(read(`${APP}capacitor.build.gradle`), /implementation project\(':capacitor-community-admob'\)/);
});

test('variables.gradle: 애드몹 부품이 끌어오는 안드로이드 라이브러리를 정확한 버전으로 고정한다 (부품의 기본값은 25.4.+와 [1.0.10,2.0.0) 범위)', () => {
  const vars = read('android/variables.gradle');
  assert.match(vars, /\n\s+playServicesAdsVersion = '25\.4\.0'\n/);
  assert.match(vars, /\n\s+userMessagingPlatformVersion = '4\.0\.0'\n/);
  assert.match(vars, /\n\s+nativeUIEngineVersion = '1\.0\.10'\n/);
  // 범위(+, [ ])로 적은 버전이 없다
  for (const m of vars.matchAll(/= '([^']+)'/g)) assert.doesNotMatch(m[1], /[+[\]()]/, m[1]);
});

test('애드몹 앱 ID: 매니페스트의 메타데이터 자리에 Gradle이 app.config.json의 값을 넣고, debug·rehearsal은 구글의 테스트 앱 ID로 덮는다', async () => {
  const { TEST_ADMOB_APP_ID } = await import(new URL('tools/app-config.ts', root).href);
  const manifest = read(`${MAIN}AndroidManifest.xml`);
  assert.match(manifest, /<meta-data\s+android:name="com\.google\.android\.gms\.ads\.APPLICATION_ID"\s+android:value="\$\{admobAppId\}"\s*\/>/);
  const gradle = read(`${APP}build.gradle`);
  // 정본은 저장소 맨 위의 app.config.json 하나다 (웹과 같은 값)
  assert.match(gradle, /def appConfig = new groovy\.json\.JsonSlurper\(\)\.parse\(rootProject\.file\('\.\.\/app\.config\.json'\)\)/);
  assert.match(gradle, new RegExp(`def TEST_ADMOB_APP_ID = '${TEST_ADMOB_APP_ID}'`));
  const defaults = /\n    defaultConfig \{([\s\S]*?)\n    \}/.exec(gradle)?.[1] ?? '';
  assert.match(defaults, /admobAppId: appConfig\.admobAppId/);
  const buildTypes = gradle.slice(gradle.indexOf('    buildTypes {'));
  const block = (name: string) => new RegExp(`\\n        ${name} \\{([\\s\\S]*?)\\n        \\}`).exec(buildTypes)?.[1] ?? '';
  for (const name of ['debug', 'rehearsal']) assert.match(block(name), /manifestPlaceholders\.admobAppId = TEST_ADMOB_APP_ID/, name);
  assert.doesNotMatch(block('release'), /TEST_ADMOB_APP_ID/);
});

test('카카오 SDK: 사용자 모듈(v2-user)만 2.26.0으로 고정하고, 카카오 저장소에서는 카카오 묶음(com.kakao.*)만 받는다', () => {
  const gradle = read(`${APP}build.gradle`);
  const kakao = [...gradle.matchAll(/implementation "(com\.kakao\.[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(kakao, ['com.kakao.sdk:v2-user:2.26.0']);
  const repo = /maven \{\s*url = 'https:\/\/devrepo\.kakao\.com\/nexus\/content\/groups\/public\/'\s*content \{([\s\S]*?)\}\s*\}/.exec(gradle)?.[1] ?? '';
  assert.match(repo, /includeGroupByRegex 'com\\\\\.kakao\(\\\\\..\*\)\?'/);
  // 우리 부품은 Kotlin이다: Kotlin 플러그인을 저장소 맨 위에서 고정한 버전(애드몹 부품과 같은 값)으로 쓴다
  assert.match(gradle, /\napply plugin: 'kotlin-android'\n/);
  assert.match(read('android/build.gradle'), /ext\.kotlin_version = '2\.2\.20'[\s\S]*classpath "org\.jetbrains\.kotlin:kotlin-gradle-plugin:\$kotlin_version"/);
});

test('카카오 네이티브 앱 키: Gradle이 app.config.json에서 읽어 BuildConfig와 매니페스트의 로그인 돌아오는 자리(kakao{키}://oauth)에 넣고, 키가 비면 그 자리를 끈다', () => {
  const gradle = read(`${APP}build.gradle`);
  const defaults = /\n    defaultConfig \{([\s\S]*?)\n    \}/.exec(gradle)?.[1] ?? '';
  assert.match(defaults, /buildConfigField "String", "KAKAO_NATIVE_APP_KEY", groovy\.json\.JsonOutput\.toJson\(appConfig\.kakaoNativeAppKey\)/);
  assert.match(defaults, /kakaoNativeAppKey: appConfig\.kakaoNativeAppKey/);
  assert.match(defaults, /kakaoEnabled: appConfig\.kakaoNativeAppKey \? 'true' : 'false'/);
  assert.match(gradle, /buildFeatures \{\s*buildConfig true\s*\}/);
  const manifest = read(`${MAIN}AndroidManifest.xml`);
  const activity = /<activity\s+android:name="com\.kakao\.sdk\.auth\.AuthCodeHandlerActivity"([\s\S]*?)<\/activity>/.exec(manifest)?.[1] ?? '';
  assert.match(activity, /android:enabled="\$\{kakaoEnabled\}"/);
  assert.match(activity, /android:exported="true"/);
  assert.match(activity, /<data\s+android:host="oauth"\s+android:scheme="kakao\$\{kakaoNativeAppKey\}"\s*\/>/);
});

test('MainActivity: 카카오 네이티브 앱 키가 있을 때만 우리 부품 KakaoLogin을 등록한다 (없으면 웹의 nativeKakao가 null)', () => {
  const activity = read(`${MAIN}java/com/geonbox/arcadebox/MainActivity.java`);
  assert.match(activity, /if \(!BuildConfig\.KAKAO_NATIVE_APP_KEY\.isEmpty\(\)\) \{?\s*registerPlugin\(KakaoLoginPlugin\.class\);\s*\}?[\s\S]*super\.onCreate/);
});

test('KakaoLoginPlugin: 이름 KakaoLogin, nonce를 카카오톡·카카오 계정 로그인 둘 다에 넣고, 카카오 토큰을 기기에 남기지 않으며 카카오의 글을 넘기지 않는다', () => {
  const plugin = read(`${MAIN}java/com/geonbox/arcadebox/kakao/KakaoLoginPlugin.kt`);
  assert.match(plugin, /@CapacitorPlugin\(name = "KakaoLogin"\)/);
  // SDK의 로그(logcat)를 끈다 (부품의 결과를 logcat에 적지 않는 것과 같은 까닭)
  assert.match(plugin, /KakaoSdk\.init\(context\.applicationContext, BuildConfig\.KAKAO_NATIVE_APP_KEY, loggingEnabled = false\)/);
  assert.match(plugin, /loginWithKakaoTalk\([^)]*nonce = nonce/);
  assert.equal([...plugin.matchAll(/loginWithKakaoAccount\([^)]*nonce = nonce/g)].length, 2, '카카오톡이 없을 때와 카카오톡 로그인이 실패했을 때');
  // 로그인 직후와 로그아웃에서 SDK가 저장한 토큰을 지운다 (로그인 토큰을 기기에 두지 않는다, 설계 4절)
  assert.ok([...plugin.matchAll(/TokenManagerProvider\.instance\.manager\.clear\(\)/g)].length >= 2);
  // 부품의 거절 글은 우리가 정한 낱말뿐이다 (카카오 오류의 글·원인을 싣지 않는다)
  for (const m of plugin.matchAll(/call\.reject\(([^)]*)\)/g)) assert.match(m[1], /^"[a-z_ ]+", "[a-z_]+"$/, m[1]);
  assert.doesNotMatch(plugin, /\.(message|localizedMessage|msg)\b/);
  assert.ok(existsSync(new URL(`${APP}src/test/java/com/geonbox/arcadebox/kakao/KakaoOutcomeTest.kt`, root)), '로그인 결과 가르기는 JUnit이 본다');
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

test('MainActivity: 첫 화면을 웹의 첫 그림이 보일 때까지 두고, 받은 묶음이면 두 번째 읽기의 그림까지 둔다 (SplashGate, JUnit이 본다)', () => {
  const activity = read(`${MAIN}java/com/geonbox/arcadebox/MainActivity.java`);
  assert.match(activity, /SplashScreen\.installSplashScreen\(this\)[\s\S]*setKeepOnScreenCondition[\s\S]*super\.onCreate/);
  assert.match(activity, /bridge\.getServerBasePath\(\)[\s\S]*startsWith\("\/"\) \? 2 : 1/);
  assert.match(activity, /onPageStarted[\s\S]*gate\.onPageStarted[\s\S]*onPageCommitVisible[\s\S]*gate\.onPageCommitVisible/);
  const gate = read(`${MAIN}java/com/geonbox/arcadebox/SplashGate.java`);
  assert.match(gate, /static final long MAX_MS = 3000;/);
  assert.ok(existsSync(new URL(`${APP}src/test/java/com/geonbox/arcadebox/SplashGateTest.java`, root)));
});

test('AndroidManifest: 비밀값 저장 부품이 끌어오는 생체 인증 권한(USE_BIOMETRIC·USE_FINGERPRINT)을 합쳐진 매니페스트에서 뺀다 (앱은 생체 인증을 쓰지 않는다)', () => {
  const manifest = read(`${MAIN}AndroidManifest.xml`);
  assert.match(manifest, /xmlns:tools="http:\/\/schemas\.android\.com\/tools"/);
  for (const permission of ['USE_BIOMETRIC', 'USE_FINGERPRINT']) {
    assert.match(manifest, new RegExp(`<uses-permission android:name="android\\.permission\\.${permission}" tools:node="remove" />`));
  }
});

test('권한: 합쳐진 매니페스트의 권한이 허용 목록과 같아야 모든 빌드(debug·rehearsal·release)가 된다. 허용 목록은 빌드에서 확인한 것이다 (광고·카카오 설계 5.3)', () => {
  // ./gradlew :app:processReleaseMainManifest의 결과 (2026-12-01, 애드몹 부품 8.4.1·광고 SDK 25.4.0·카카오 SDK 2.26.0):
  // - 원래 것: 인터넷, 연결 상태(웹뷰가 연결 변화를 알리게, 사용자가 정함 2026-11-30), 진동
  // - 애드몹이 광고에 쓰는 것 (빼지 않고 받아들인다, 데이터 보안 양식에 적는다): 광고 ID(AD_ID), 안드로이드 광고 서비스(Privacy Sandbox) 셋,
  //   광고 SDK가 쓰는 WorkManager와 측정 라이브러리의 WAKE_LOCK·FOREGROUND_SERVICE (WorkManager의 RECEIVE_BOOT_COMPLETED는 광고 SDK가 스스로 뺀다)
  // - 카카오 SDK는 권한을 더하지 않는다 (카카오톡 앱과 브라우저를 찾는 <queries>만 더한다)
  // 생체 인증 둘은 비밀값 저장 부품이 끌어오고 우리 매니페스트가 tools:node="remove"로 뺀다 (위 테스트).
  // androidx가 만드는 <앱 ID>.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION은 앱 안에서만 쓰는 서명 권한이라 목록에 넣지 않는다 (Gradle 검사도 뺀다)
  const gradle = read(`${APP}build.gradle`);
  const list = /def ALLOWED_PERMISSIONS = \[([\s\S]*?)\]/.exec(gradle)?.[1] ?? '';
  const allowed = [...list.matchAll(/'([A-Za-z0-9_.]+)'/g)].map((m) => m[1]);
  assert.deepEqual(allowed.sort(), [
    'android.permission.ACCESS_ADSERVICES_AD_ID',
    'android.permission.ACCESS_ADSERVICES_ATTRIBUTION',
    'android.permission.ACCESS_ADSERVICES_TOPICS',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.INTERNET',
    'android.permission.VIBRATE',
    'android.permission.WAKE_LOCK',
    'com.google.android.gms.permission.AD_ID',
  ]);
  // 빌드 종류마다 합쳐진 매니페스트를 만든 뒤 본다 (의존성이 권한을 몰래 더하거나 빼면 빌드가 멈춘다)
  assert.match(gradle, /tasks\.matching \{ it\.name ==~ \/process\(Debug\|Rehearsal\|Release\)MainManifest\/ \}\.configureEach \{ task ->\s*task\.doLast \{/);
  assert.match(gradle, /if \(found != ALLOWED_PERMISSIONS\.toSorted\(\)\) \{\s*throw new GradleException/);
});
