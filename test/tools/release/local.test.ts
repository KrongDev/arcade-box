import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localSettings, rehearsalEnv } from '../../../tools/release/local.ts';
import { DEV_KEY_PATH, keyPath, STORE_KEY_PATH } from '../../../tools/release/paths.ts';

/**
 * 확인용 빌드(앱에 넣는 것)와 `release --local`로 올리는 묶음이 같은 설정(로컬 주소, 같은 공개 키, 같은 로그인 설정)으로 빌드된다.
 * 마지막 확인용 빌드의 설정을 release/local.json에 적어 두고, 환경 변수가 없으면 그것을 따른다.
 */

const KEY = 'A'.repeat(43) + '=';

test('localSettings: 환경 변수가 없으면 마지막 확인용 빌드의 설정을, 그것도 없으면 기본값(개발 compose의 8080, 개발용 로그인 끔)을 쓴다', () => {
  assert.deepEqual(localSettings({}, null), { apiBase: 'http://localhost:8080', devLogin: false });
  assert.deepEqual(localSettings({}, { apiBase: 'http://localhost:58080', devLogin: true, publicKey: KEY }), { apiBase: 'http://localhost:58080', devLogin: true });
});

test('localSettings: ARCADE_LOCAL_API_BASE와 ARCADE_DEV_LOGIN(1·0)이 덮는다', () => {
  const saved = { apiBase: 'http://localhost:58080', devLogin: true, publicKey: KEY };
  assert.deepEqual(localSettings({ ARCADE_LOCAL_API_BASE: 'http://10.0.2.2:58080/', ARCADE_DEV_LOGIN: '0' }, saved), { apiBase: 'http://10.0.2.2:58080', devLogin: false });
  assert.deepEqual(localSettings({ ARCADE_DEV_LOGIN: '1' }, null), { apiBase: 'http://localhost:8080', devLogin: true });
  assert.throws(() => localSettings({ ARCADE_DEV_LOGIN: 'yes' }, null), /ARCADE_DEV_LOGIN/);
  assert.throws(() => localSettings({ ARCADE_LOCAL_API_BASE: 'https://arcade-api.geonbox.com' }, null), /운영/);
  assert.throws(() => localSettings({ ARCADE_LOCAL_API_BASE: 'localhost:8080' }, null), /http/);
});

test('rehearsalEnv: vite에 넘기는 값 셋을 모두 적는다 (파일의 값이 끼어들지 못하게 끈 것도 빈 글로)', () => {
  assert.deepEqual(rehearsalEnv({ apiBase: 'http://localhost:58080', devLogin: false }, KEY, 26112801), {
    VITE_API_BASE: 'http://localhost:58080',
    VITE_DEV_BUNDLE_PUBLIC_KEY: KEY,
    VITE_DEV_LOGIN: '',
    ARCADE_BUNDLE_VERSION: '26112801',
  });
  assert.equal(rehearsalEnv({ apiBase: 'http://localhost:58080', devLogin: true }, KEY, null).VITE_DEV_LOGIN, '1');
  assert.equal(rehearsalEnv({ apiBase: 'http://localhost:58080', devLogin: true }, KEY, null).ARCADE_BUNDLE_VERSION, '');
});

test('keyPath: ARCADE_BUNDLE_KEY는 로컬(개발용) 쪽만 바꾸고, 운영 쪽 키 자리는 하나다', () => {
  assert.equal(keyPath({ ARCADE_BUNDLE_KEY: '/tmp/x.pem' }, true), '/tmp/x.pem');
  assert.equal(keyPath({}, true), DEV_KEY_PATH);
  assert.equal(keyPath({ ARCADE_BUNDLE_KEY: '/tmp/x.pem' }, false), STORE_KEY_PATH);
  assert.equal(keyPath({}, false), STORE_KEY_PATH);
});
