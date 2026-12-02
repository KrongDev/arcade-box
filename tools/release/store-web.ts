import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TEST_ADMOB_APP_ID, TEST_ADMOB_REWARDED_UNIT_ID } from '../app-config.ts';
import { assertStoreBuildKey, rawPublicKey } from './guard.ts';

/**
 * 스토어용 결과물의 판정 (스펙 5.3: 스토어에 올릴 앱은 공개 키가 비어 있거나 개발용 키이면 만들어지지 않게 막는다).
 * "개발용 키가 아님"을 부정으로만 보면 근거(개발용 키 파일, release/local.json)가 없는 맥에서 조용히 통과한다.
 * 그래서 운영 키(~/dev/secrit/arcade-box-bundle/private.pem, 자리는 하나이고 환경 변수로 바꾸지 않는다)의 공개 키와 같아야 통과한다 (긍정 확인).
 * 운영 키가 없는 맥에서는 만들지 않는다.
 *
 * - assertStoreConfigKey: 빌드 전, app.config.json의 bundlePublicKey (npm run build:android의 store-check, 운영 release)
 * - assertStoreAppValues: 빌드 전, app.config.json의 광고·카카오 값 (store-check가 운영 키를 읽기 전에 본다)
 * - assertStoreWeb: 빌드한 웹 자체 (Gradle release 빌드가 android에 들어간 웹으로 부른다: 마지막 관문)
 */

export interface WebConfig {
  apiBase: string;
  bundlePublicKey: string;
  googleWebClientId: string;
  minShellApi: number;
  bundleVersion: number;
  devLogin: boolean;
  admobAppId: string;
  admobRewardedUnitId: string;
  kakaoNativeAppKey: string;
}


/** 스토어용 앱의 광고·카카오 값 (광고·카카오 설계 5.1·5.2). 모두 앱에 들어가는 공개 값이다 */
export interface StoreAppValues {
  admobAppId: string;
  admobRewardedUnitId: string;
  kakaoNativeAppKey: string;
}

/**
 * 스토어용 앱의 광고·카카오 값인지 (where는 글에 붙일 출처: 'app.config.json', '웹'). 아니면 까닭을 담아 던진다.
 * 구글의 테스트 ID는 개발·확인용 빌드만 쓴다: 스토어용 앱에 들어가면 광고 수익이 없고, 진짜 ID가 비면 광고 카드가 없다 (설계 2절 실패 조건).
 * 카카오 네이티브 앱 키가 비면 카카오 로그인 버튼이 없다. 키는 로그인이 돌아오는 주소(kakao{키}://)에 들어가서 영문·숫자만 받는다
 */
export function assertStoreAppValues(v: StoreAppValues, where: string): void {
  if (!/^ca-app-pub-\d+~\d+$/.test(v.admobAppId)) throw new Error(`${where}의 애드몹 앱 ID(admobAppId)가 비었거나 모양이 틀렸어요`);
  if (v.admobAppId === TEST_ADMOB_APP_ID) throw new Error(`${where}의 애드몹 앱 ID가 구글의 테스트 앱 ID예요`);
  if (!/^ca-app-pub-\d+\/\d+$/.test(v.admobRewardedUnitId)) throw new Error(`${where}의 보상형 광고 단위(admobRewardedUnitId)가 비었거나 모양이 틀렸어요`);
  if (v.admobRewardedUnitId === TEST_ADMOB_REWARDED_UNIT_ID) throw new Error(`${where}의 보상형 광고 단위가 구글의 테스트 광고 단위예요`);
  if (!/^[0-9A-Za-z]+$/.test(v.kakaoNativeAppKey)) throw new Error(`${where}의 카카오 네이티브 앱 키(kakaoNativeAppKey)가 비었거나 모양이 틀렸어요`);
}

function sameKey(a: string, b: string): boolean {
  const x = rawPublicKey(a);
  const y = rawPublicKey(b);
  return x !== null && y !== null && x.equals(y);
}

/**
 * 빌드 전: app.config.json의 공개 키가 운영 키의 공개 키인지. 개발용 키인지는 알아보지 않는다 (운영 키와 같은지만 본다).
 * 그래서 확인용 앱을 운영 키로 만들어(release/local.json에 운영 공개 키가 적혀도) 스토어 쪽이 멈추지 않는다.
 * storePublicKey는 부르는 쪽이 운영 키 자리 하나에서 구해 넘긴다 (테스트는 임시 키를 넘긴다). 운영 키가 없는 맥이면 null
 */
export function assertStoreConfigKey(publicKey: string, storePublicKey: string | null): void {
  assertStoreBuildKey(publicKey, null);
  if (storePublicKey === null) {
    throw new Error('운영 키가 없는 맥에서는 스토어용 앱을 만들지 않아요 (~/dev/secrit/arcade-box-bundle/private.pem). 공개 키가 운영 키의 것인지 확인할 수 없어서예요');
  }
  if (!sameKey(publicKey, storePublicKey)) {
    throw new Error('bundlePublicKey가 운영 키의 공개 키가 아니에요 (개발용 키이거나 다른 키). 운영 키의 공개 키를 넣어야 스토어용 앱을 만들 수 있어요');
  }
}

const q = (name: string) => `["']?${name}["']?\\s*:\\s*`;
const str = (n: number) => `([\`"'])(.*?)\\${n}`;
/** tools/app-config.ts의 결과를 vite가 넣은 설정 객체 (키 차례가 그대로다) */
const CONFIG = new RegExp(
  `\\{\\s*${q('apiBase')}${str(1)}\\s*,\\s*${q('bundlePublicKey')}${str(3)}\\s*,\\s*${q('googleWebClientId')}${str(5)}\\s*,\\s*` +
    `${q('minShellApi')}(\\d+)\\s*,\\s*${q('bundleVersion')}(\\d+)\\s*,\\s*${q('devLogin')}(!0|!1|true|false)\\s*,\\s*` +
    `${q('admobAppId')}${str(10)}\\s*,\\s*${q('admobRewardedUnitId')}${str(12)}\\s*,\\s*${q('kakaoNativeAppKey')}${str(14)}\\s*\\}`,
  'g',
);

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && ext.test(e.name))
    .map((e) => join(e.parentPath, e.name));
}

/** 빌드한 웹에서 설정 객체를 읽는다. 정확히 하나가 아니면 던진다 */
export function readWebConfig(dir: string): WebConfig {
  const found: WebConfig[] = [];
  for (const file of files(dir, /\.js$/)) {
    for (const m of readFileSync(file, 'utf8').matchAll(CONFIG)) {
      found.push({
        apiBase: m[2],
        bundlePublicKey: m[4],
        googleWebClientId: m[6],
        minShellApi: Number(m[7]),
        bundleVersion: Number(m[8]),
        devLogin: m[9] === '!0' || m[9] === 'true',
        admobAppId: m[11],
        admobRewardedUnitId: m[13],
        kakaoNativeAppKey: m[15],
      });
    }
  }
  if (found.length !== 1) throw new Error(`빌드한 웹에서 설정 객체를 ${found.length}개 찾았어요 (하나여야 해요): ${dir}`);
  return found[0];
}

const LOCAL = /http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)\b/;

/**
 * 빌드한 웹(android/app/src/main/assets/public 등)이 스토어용인지. 아니면 까닭을 담아 던진다.
 * opts의 광고·카카오 값은 app.config.json의 것이다 (웹에 든 값이 그것과 같아야 한다)
 */
export function assertStoreWeb(dir: string, opts: { apiBase: string; storePublicKey: string | null } & StoreAppValues): void {
  const cfg = readWebConfig(dir);
  if (cfg.apiBase !== opts.apiBase || !cfg.apiBase.startsWith('https://')) {
    throw new Error(`웹의 서버 주소(${cfg.apiBase})가 app.config.json의 주소(${opts.apiBase})가 아니에요. 확인용 웹이 들어 있어요`);
  }
  if (cfg.devLogin) throw new Error('웹에 개발용 로그인이 켜져 있어요. 확인용 웹이 들어 있어요');
  // 광고·카카오: 테스트 ID나 빈 값이면 멈추고 (확인용 웹은 테스트 ID다), app.config.json과 다르면 멈춘다
  assertStoreAppValues(cfg, '웹');
  for (const key of ['admobAppId', 'admobRewardedUnitId', 'kakaoNativeAppKey'] as const) {
    if (cfg[key] !== opts[key]) throw new Error(`웹의 ${key}가 app.config.json의 값이 아니에요. 다시 빌드해 주세요 (npm run build:android)`);
  }
  assertStoreConfigKey(cfg.bundlePublicKey, opts.storePublicKey);
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const connect = /connect-src ([^;"]+)/.exec(html)?.[1].trim().split(/\s+/);
  if (!connect || connect.length !== 1 || connect[0] !== opts.apiBase) {
    throw new Error(`index.html의 connect-src가 서버 주소 하나(${opts.apiBase})가 아니에요: ${connect?.join(' ') ?? '없음'}`);
  }
  for (const file of files(dir, /\.(js|html)$/)) {
    if (LOCAL.test(readFileSync(file, 'utf8'))) throw new Error(`웹에 로컬 서버 주소가 들어 있어요 (${file.slice(dir.length + 1)}). 확인용 웹이 들어 있어요`);
  }
}
