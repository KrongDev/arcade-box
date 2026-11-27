import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolveAppConfig } from '../../tools/app-config.ts';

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
