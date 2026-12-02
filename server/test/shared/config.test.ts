import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DB_TIMEOUT_DEFAULTS, loadConfig } from '../../src/shared/config.ts';

const BASE = { DATABASE_URL: 'postgres://u:p@db:5432/arcade' };

test('환경 변수가 DATABASE_URL뿐이면 기본값으로 채운다', () => {
  assert.deepEqual(loadConfig(BASE), {
    host: '0.0.0.0',
    port: 8080,
    production: false,
    databaseUrl: BASE.DATABASE_URL,
    allowedOrigins: ['https://localhost', 'capacitor://localhost'],
    sessionTtlDays: 30,
    googleClientIds: [],
    kakaoAppKeys: [],
    kakaoAdminKey: null,
    bundlePublicKey: null,
    dataDir: './data',
    devAuth: false,
    clientIpHeader: null,
    dbTimeouts: { connectMs: 5000, statementMs: 10000, idleInTxMs: 10000 },
  });
});

test('DB 시간 제한을 환경 변수로 바꿀 수 있고, 0이나 숫자가 아닌 값은 던진다 (끄는 길은 없다)', () => {
  const config = loadConfig({ ...BASE, DB_CONNECT_TIMEOUT_MS: '2000', DB_STATEMENT_TIMEOUT_MS: '3000', DB_IDLE_IN_TX_TIMEOUT_MS: '4000' });
  assert.deepEqual(config.dbTimeouts, { connectMs: 2000, statementMs: 3000, idleInTxMs: 4000 });
  assert.deepEqual(loadConfig({ ...BASE, DB_CONNECT_TIMEOUT_MS: '', DB_STATEMENT_TIMEOUT_MS: '', DB_IDLE_IN_TX_TIMEOUT_MS: '' }).dbTimeouts, DB_TIMEOUT_DEFAULTS);
  for (const name of ['DB_CONNECT_TIMEOUT_MS', 'DB_STATEMENT_TIMEOUT_MS', 'DB_IDLE_IN_TX_TIMEOUT_MS']) {
    for (const bad of ['0', '-1', 'abc', '1.5', '10s', '600001']) assert.throws(() => loadConfig({ ...BASE, [name]: bad }), new RegExp(name), `${name}=${bad}`);
  }
});

test('환경 변수로 준 값을 읽는다', () => {
  const config = loadConfig({
    ...BASE,
    HOST: '127.0.0.1',
    PORT: '9000',
    NODE_ENV: 'production',
    ALLOWED_ORIGINS: ' https://localhost , http://localhost:5173,',
    SESSION_TTL_DAYS: '7',
    GOOGLE_CLIENT_IDS: 'a.apps.googleusercontent.com, b.apps.googleusercontent.com',
    BUNDLE_PUBLIC_KEY: 'AAAA',
    DATA_DIR: '/data',
    CLIENT_IP_HEADER: 'CF-Connecting-IP',
  });
  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.port, 9000);
  assert.equal(config.production, true);
  assert.deepEqual(config.allowedOrigins, ['https://localhost', 'http://localhost:5173']);
  assert.equal(config.sessionTtlDays, 7);
  assert.deepEqual(config.googleClientIds, ['a.apps.googleusercontent.com', 'b.apps.googleusercontent.com']);
  assert.equal(config.bundlePublicKey, 'AAAA');
  assert.equal(config.dataDir, '/data');
  assert.equal(config.devAuth, false);
  assert.equal(config.clientIpHeader, 'cf-connecting-ip');
});

test('빈 글자열로 온 환경 변수는 정하지 않은 것으로 본다', () => {
  // compose에서 `ALLOWED_ORIGINS: ${ALLOWED_ORIGINS}`처럼 넘기고 값을 안 정하면 빈 글자열이 온다
  const config = loadConfig({
    ...BASE,
    HOST: '',
    PORT: '',
    ALLOWED_ORIGINS: '',
    SESSION_TTL_DAYS: '',
    GOOGLE_CLIENT_IDS: '',
    KAKAO_APP_KEYS: '',
    KAKAO_ADMIN_KEY: '',
    BUNDLE_PUBLIC_KEY: '',
    DATA_DIR: '',
    AUTH_DEV: '',
    CLIENT_IP_HEADER: '',
  });
  assert.deepEqual(config, loadConfig(BASE));
  assert.deepEqual(loadConfig({ ...BASE, ALLOWED_ORIGINS: ' , ,' }).allowedOrigins, ['https://localhost', 'capacitor://localhost']);
  assert.throws(() => loadConfig({ DATABASE_URL: '' }), /DATABASE_URL/);
});

test('DATABASE_URL이 없으면 던진다', () => {
  assert.throws(() => loadConfig({}), /DATABASE_URL/);
});

test('개발용 로그인은 AUTH_DEV=1일 때만 켜지고, 운영에서 켜면 던진다', () => {
  assert.equal(loadConfig({ ...BASE, AUTH_DEV: '1' }).devAuth, true);
  assert.equal(loadConfig({ ...BASE, AUTH_DEV: 'true' }).devAuth, false);
  assert.equal(loadConfig({ ...BASE, AUTH_DEV: '0' }).devAuth, false);
  assert.throws(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'x', AUTH_DEV: '1' }));
});

test('숫자가 아닌 포트·세션 기간, 헤더 이름이 아닌 CLIENT_IP_HEADER는 던진다', () => {
  for (const PORT of ['abc', '0', '70000', '80.5']) assert.throws(() => loadConfig({ ...BASE, PORT }), /PORT/, PORT);
  for (const SESSION_TTL_DAYS of ['abc', '0', '-1', '1.5']) assert.throws(() => loadConfig({ ...BASE, SESSION_TTL_DAYS }), /SESSION_TTL_DAYS/, SESSION_TTL_DAYS);
  for (const CLIENT_IP_HEADER of ['x forwarded', 'a:b', '한글']) assert.throws(() => loadConfig({ ...BASE, CLIENT_IP_HEADER }), /CLIENT_IP_HEADER/, CLIENT_IP_HEADER);
});

test('오류 메시지에 DATABASE_URL의 값이 들어가지 않는다', () => {
  const secret = 'postgres://u:very-secret@db:5432/arcade';
  for (const env of [
    { DATABASE_URL: secret, PORT: 'abc' },
    { DATABASE_URL: secret, NODE_ENV: 'production', AUTH_DEV: '1' },
  ]) {
    assert.throws(
      () => loadConfig(env),
      (err: Error) => !err.message.includes('very-secret'),
    );
  }
});

test('카카오 앱 키(KAKAO_APP_KEYS, 쉼표)와 어드민 키(KAKAO_ADMIN_KEY)를 읽고, 모양이 틀린 어드민 키는 값을 적지 않고 던진다', () => {
  const config = loadConfig({ ...BASE, KAKAO_APP_KEYS: ' 0123456789abcdef0123456789abcdef, fedcba9876543210fedcba9876543210 ,', KAKAO_ADMIN_KEY: 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6' });
  assert.deepEqual(config.kakaoAppKeys, ['0123456789abcdef0123456789abcdef', 'fedcba9876543210fedcba9876543210']);
  assert.equal(config.kakaoAdminKey, 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6');
  for (const bad of ['has space in it', 'line\nbreak-0123456789', 'short', 'a'.repeat(129), 'KakaoAK abcdef0123456789']) {
    assert.throws(
      () => loadConfig({ ...BASE, KAKAO_ADMIN_KEY: bad }),
      (err: unknown) => err instanceof Error && /KAKAO_ADMIN_KEY/.test(err.message) && !err.message.includes(bad),
      JSON.stringify(bad),
    );
  }
});
