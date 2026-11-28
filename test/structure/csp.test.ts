import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { build } from 'vite';

/**
 * 콘텐츠 보안 정책 (스펙 5.11): 빌드한 index.html에만 넣는다 (개발 서버는 그대로). 스크립트는 묶음 안의 것만,
 * 연결은 우리 서버 하나만. 실제로 vite로 임시 폴더에 빌드해서 본다 (빌드는 1초 안쪽이다).
 * 스토어용 빌드에는 개발용 로그인 코드가 들어가지 않는다 (__DEV_LOGIN__이 접힌다).
 */

const root = new URL('../../', import.meta.url).pathname;
const appConfig = JSON.parse(readFileSync(join(root, 'app.config.json'), 'utf8')) as { apiBase: string };
const dirs: string[] = [];
after(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const VITE_KEYS = ['VITE_API_BASE', 'VITE_DEV_BUNDLE_PUBLIC_KEY', 'VITE_DEV_LOGIN', 'ARCADE_BUNDLE_VERSION'] as const;

async function buildTo(mode: 'production' | 'rehearsal', env: Partial<Record<(typeof VITE_KEYS)[number], string>> = {}): Promise<string> {
  const outDir = mkdtempSync(join(tmpdir(), 'arcade-csp-'));
  dirs.push(outDir);
  const saved = Object.fromEntries(VITE_KEYS.map((k) => [k, process.env[k]]));
  for (const k of VITE_KEYS) process.env[k] = env[k] ?? '';
  try {
    await build({ root, mode, logLevel: 'silent', build: { outDir, emptyOutDir: true } });
  } finally {
    for (const k of VITE_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
  return outDir;
}

function csp(html: string): Map<string, string[]> {
  const metas = [...html.matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/g)];
  assert.equal(metas.length, 1, '콘텐츠 보안 정책은 하나다');
  return new Map(
    metas[0][1]
      .split(';')
      .map((d) => d.trim().split(/\s+/))
      .filter((d) => d[0])
      .map(([name, ...values]) => [name, values]),
  );
}

const js = (dir: string) =>
  readdirSync(join(dir, 'assets'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(join(dir, 'assets', f), 'utf8'))
    .join('\n');

const LOCAL = 'http://localhost:58080';
const DEV_KEY = 'A'.repeat(43) + '=';

test('빌드한 dist/index.html의 CSP에 unsafe-eval이 없고 connect-src가 서버 주소 하나다', async () => {
  const dir = await buildTo('production');
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const policy = csp(html);
  assert.deepEqual(Object.fromEntries(policy), {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', appConfig.apiBase],
    'font-src': ["'self'"],
    'connect-src': [appConfig.apiBase],
    'object-src': ["'none'"],
    'base-uri': ["'none'"],
    'frame-src': ["'none'"],
  });
  assert.ok(!html.includes('unsafe-eval'));
  // 인라인 스크립트가 없다 (script-src 'self'에 막힌다)
  assert.deepEqual([...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>/g)].map((m) => m[0]), []);
  // 정책은 head의 맨 앞쪽(문자셋 바로 뒤)에 있어 모든 조각보다 먼저 읽힌다
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<script'));
});

test('스토어용 빌드에는 로컬 주소와 개발용 로그인 코드가 들어가지 않는다 (__DEV_LOGIN__이 접힌다)', async () => {
  const code = js(await buildTo('production', { VITE_API_BASE: LOCAL, VITE_DEV_LOGIN: '1', VITE_DEV_BUNDLE_PUBLIC_KEY: DEV_KEY }));
  assert.ok(code.includes(appConfig.apiBase));
  for (const word of ['localhost', '10.0.2.2', DEV_KEY, '개발용 로그인', '영문·숫자·_·-로 64자까지']) assert.ok(!code.includes(word), word);
  assert.match(code, /devLogin:!1/);
});

test('확인용 빌드(rehearsal)는 connect-src가 로컬 서버 하나이고, 개발용 로그인을 켜고 끌 수 있다', async () => {
  const off = await buildTo('rehearsal', { VITE_API_BASE: LOCAL, VITE_DEV_BUNDLE_PUBLIC_KEY: DEV_KEY, ARCADE_BUNDLE_VERSION: '26112801' });
  const policy = csp(readFileSync(join(off, 'index.html'), 'utf8'));
  assert.deepEqual(policy.get('connect-src'), [LOCAL]);
  assert.deepEqual(policy.get('script-src'), ["'self'"]);
  assert.ok(!js(off).includes('개발용 로그인'));
  assert.match(js(off), /bundleVersion:26112801,devLogin:!1/);
  const on = await buildTo('rehearsal', { VITE_API_BASE: LOCAL, VITE_DEV_BUNDLE_PUBLIC_KEY: DEV_KEY, VITE_DEV_LOGIN: '1' });
  assert.ok(js(on).includes('개발용 로그인'));
});

test('개발 서버가 읽는 index.html 원본에는 정책을 넣지 않는다 (빌드할 때만 넣는다)', () => {
  assert.ok(!readFileSync(join(root, 'index.html'), 'utf8').includes('Content-Security-Policy'));
});
