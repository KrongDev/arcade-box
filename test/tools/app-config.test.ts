import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { allowsDevOverrides, resolveAppConfig } from '../../tools/app-config.ts';

const FILE = { apiBase: 'https://arcade-api.geonbox.com', bundlePublicKey: '', googleWebClientId: '', minShellApi: 2 };

test('app.config.json: 공개해도 되는 값 넷만 있고, 운영 주소는 https다', () => {
  const file = JSON.parse(readFileSync(new URL('../../app.config.json', import.meta.url), 'utf8')) as Record<string, unknown>;
  assert.deepEqual(Object.keys(file).sort(), ['apiBase', 'bundlePublicKey', 'googleWebClientId', 'minShellApi']);
  assert.equal(file.apiBase, 'https://arcade-api.geonbox.com');
  assert.equal(file.minShellApi, 2);
});

test('resolveAppConfig: 출시 빌드는 파일 값 그대로이고 개발용 덮어쓰기를 보지 않는다. bundleVersion은 0, devLogin은 거짓', () => {
  const env = { VITE_API_BASE: 'http://localhost:8080', VITE_DEV_BUNDLE_PUBLIC_KEY: 'dev-key', VITE_DEV_LOGIN: '1' };
  assert.deepEqual(resolveAppConfig(FILE, env, { dev: false }), { ...FILE, bundleVersion: 0, devLogin: false });
});

test('resolveAppConfig: 개발할 때는 VITE_API_BASE, VITE_DEV_BUNDLE_PUBLIC_KEY, VITE_DEV_LOGIN이 덮는다', () => {
  const env = { VITE_API_BASE: 'http://localhost:8080/', VITE_DEV_BUNDLE_PUBLIC_KEY: 'dev-key', VITE_DEV_LOGIN: '1' };
  assert.deepEqual(resolveAppConfig(FILE, env, { dev: true }), {
    ...FILE,
    apiBase: 'http://localhost:8080',
    bundlePublicKey: 'dev-key',
    bundleVersion: 0,
    devLogin: true,
  });
  // 비어 있는 값은 덮지 않는다
  assert.deepEqual(resolveAppConfig(FILE, { VITE_API_BASE: '', VITE_DEV_LOGIN: '' }, { dev: true }), { ...FILE, bundleVersion: 0, devLogin: false });
});

test('resolveAppConfig: 출시 빌드의 서버 주소가 https가 아니거나 모양이 틀리면 멈춘다', () => {
  assert.throws(() => resolveAppConfig({ ...FILE, apiBase: 'http://arcade-api.geonbox.com' }, {}, { dev: false }), /https/);
  assert.throws(() => resolveAppConfig({ ...FILE, minShellApi: 'two' }, {}, { dev: false }), /minShellApi/);
  assert.throws(() => resolveAppConfig({ ...FILE, secret: 'x' }, {}, { dev: false }), /secret/);
});

test('resolveAppConfig: 묶음 도구가 넘긴 묶음 버전을 넣는다. 정수가 아니거나 범위를 벗어나면 멈춘다', () => {
  assert.equal(resolveAppConfig(FILE, {}, { dev: false, bundleVersion: 26112801 }).bundleVersion, 26112801);
  assert.equal(resolveAppConfig(FILE, {}, { dev: true, bundleVersion: 1 }).bundleVersion, 1);
  for (const bad of [0, -1, 1.5, 2147483648, Number.NaN]) {
    assert.throws(() => resolveAppConfig(FILE, {}, { dev: false, bundleVersion: bad }), /bundleVersion/);
  }
});

test('resolveAppConfig: 확인용 빌드(rehearsal)는 로컬 서버 주소와 개발용 공개 키가 꼭 있어야 하고 운영 주소를 쓰지 않는다', () => {
  const env = { VITE_API_BASE: 'http://localhost:58080', VITE_DEV_BUNDLE_PUBLIC_KEY: 'dev-key', VITE_DEV_LOGIN: '' };
  assert.deepEqual(resolveAppConfig(FILE, env, { dev: true, rehearsal: true, bundleVersion: 26112801 }), {
    ...FILE,
    apiBase: 'http://localhost:58080',
    bundlePublicKey: 'dev-key',
    bundleVersion: 26112801,
    devLogin: false,
  });
  // 개발용 로그인을 켠 것과 끈 것을 둘 다 만들 수 있다
  assert.equal(resolveAppConfig(FILE, { ...env, VITE_DEV_LOGIN: '1' }, { dev: true, rehearsal: true }).devLogin, true);
  assert.throws(() => resolveAppConfig(FILE, { ...env, VITE_API_BASE: '' }, { dev: true, rehearsal: true }), /VITE_API_BASE/);
  assert.throws(() => resolveAppConfig(FILE, { ...env, VITE_API_BASE: FILE.apiBase }, { dev: true, rehearsal: true }), /운영/);
  assert.throws(() => resolveAppConfig(FILE, { ...env, VITE_DEV_BUNDLE_PUBLIC_KEY: '' }, { dev: true, rehearsal: true }), /VITE_DEV_BUNDLE_PUBLIC_KEY/);
});

test('allowsDevOverrides: 개발 서버와 development·rehearsal 빌드만 VITE_* 값을 읽는다. 출시 빌드는 읽지 않는다', () => {
  assert.equal(allowsDevOverrides('serve', 'development'), true);
  assert.equal(allowsDevOverrides('serve', 'production'), true);
  assert.equal(allowsDevOverrides('build', 'development'), true);
  assert.equal(allowsDevOverrides('build', 'rehearsal'), true);
  assert.equal(allowsDevOverrides('build', 'production'), false);
  assert.equal(allowsDevOverrides('build', 'android'), false);
});
