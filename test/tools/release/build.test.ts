import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { assertBundleVersion, checkZip, nextVersion, zipDir } from '../../../tools/release/build.ts';

/** 묶음 만들기 (스펙 5.3): 버전 번호는 한국 날짜의 YYMMDD + 그날 순번 두 자리 */

test('nextVersion(2026-11-27 KST, null) → 26112701', () => {
  assert.equal(nextVersion(new Date('2026-11-27T03:00:00+09:00'), null), 26112701);
});

test('nextVersion(2026-11-27 KST, 26112701) → 26112702', () => {
  assert.equal(nextVersion(new Date('2026-11-27T23:59:00+09:00'), 26112701), 26112702);
});

test('nextVersion(2026-11-28 KST, 26112705) → 26112801', () => {
  assert.equal(nextVersion(new Date('2026-11-28T00:00:00+09:00'), 26112705), 26112801);
});

test('nextVersion: 한국 날짜로 센다 (UTC 2026-11-27 15:30은 한국 11-28)', () => {
  assert.equal(nextVersion(new Date('2026-11-27T15:30:00Z'), null), 26112801);
  assert.equal(nextVersion(new Date('2026-11-27T14:59:00Z'), null), 26112701);
});

test('nextVersion: 그날 99번을 넘으면 던진다', () => {
  assert.equal(nextVersion(new Date('2026-11-27T12:00:00+09:00'), 26112798), 26112799);
  assert.throws(() => nextVersion(new Date('2026-11-27T12:00:00+09:00'), 26112799), /99/);
});

test('nextVersion: 서버의 가장 큰 버전이 오늘보다 뒤 날짜면 던진다 (시계가 틀렸거나 번호가 이상하다)', () => {
  assert.throws(() => nextVersion(new Date('2026-11-27T12:00:00+09:00'), 26112801), /오늘/);
});

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'arcade-release-'));
}

test('zipDir: 만든 zip의 맨 위에 index.html이 있고 unzip -t가 통과한다', async () => {
  const root = tempDir();
  try {
    const dist = join(root, 'dist');
    mkdirSync(join(dist, 'assets'), { recursive: true });
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>t</title>');
    writeFileSync(join(dist, 'assets', 'index-abc.js'), 'console.log(1)');
    writeFileSync(join(dist, '.DS_Store'), 'junk');
    const out = join(root, '26112701.zip');
    await zipDir(dist, out);
    execFileSync('unzip', ['-tq', out]);
    const names = execFileSync('unzip', ['-Z1', out], { encoding: 'utf8' }).trim().split('\n').sort();
    // 폴더 이름(dist/) 없이 맨 위에 index.html이 있다. 맥의 군더더기 파일은 넣지 않는다
    assert.deepEqual(names, ['assets/', 'assets/index-abc.js', 'index.html']);
    // 같은 자리에 다시 만들면 옛 내용이 섞이지 않고 새로 만든다
    rmSync(join(dist, 'assets'), { recursive: true });
    await zipDir(dist, out);
    assert.deepEqual(execFileSync('unzip', ['-Z1', out], { encoding: 'utf8' }).trim().split('\n'), ['index.html']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('zipDir: 맨 위에 index.html이 없으면 던진다', async () => {
  const root = tempDir();
  try {
    mkdirSync(join(root, 'dist', 'sub'), { recursive: true });
    writeFileSync(join(root, 'dist', 'sub', 'index.html'), 'x');
    await assert.rejects(zipDir(join(root, 'dist'), join(root, 'a.zip')), /index\.html/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('assertBundleVersion: 빌드한 조각에 넣은 묶음 버전이 그 버전 하나뿐이어야 한다', () => {
  const root = tempDir();
  try {
    mkdirSync(join(root, 'assets'));
    writeFileSync(join(root, 'index.html'), '<!doctype html>');
    writeFileSync(join(root, 'assets', 'index-1.js'), 'const c={apiBase:"https://a",bundleVersion:26112701,devLogin:!1};');
    assertBundleVersion(root, 26112701);
    assert.throws(() => assertBundleVersion(root, 26112702), /26112702/);
    // 다른 값이 함께 있으면 (예전 빌드 조각이 섞임) 던진다
    writeFileSync(join(root, 'assets', 'old-2.js'), 'x={"bundleVersion":0,"devLogin":false}');
    assert.throws(() => assertBundleVersion(root, 26112701), /0/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('assertBundleVersion: 설정 객체 밖의 bundleVersion(게임 자료 등)은 세지 않는다', () => {
  const root = tempDir();
  try {
    writeFileSync(join(root, 'index.html'), '<!doctype html>');
    writeFileSync(join(root, 'a.js'), 'var N=Object.freeze({minShellApi:2,bundleVersion:26112701,devLogin:!0});x={bundleVersion:3,id:1};y={bundleVersion:e.v}');
    assertBundleVersion(root, 26112701);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('zipDir: 숨은 파일(.env 등)이나 심볼릭 링크가 있으면 묶지 않고 던진다 (.DS_Store만 건너뛴다)', async () => {
  const root = tempDir();
  try {
    const dist = join(root, 'dist');
    mkdirSync(join(dist, 'assets'), { recursive: true });
    writeFileSync(join(dist, 'index.html'), 'x');
    writeFileSync(join(root, 'secret.txt'), 'secret');
    writeFileSync(join(dist, '.env'), 'KEY=1');
    await assert.rejects(zipDir(dist, join(root, 'a.zip')), /숨은 파일.*\.env/);
    rmSync(join(dist, '.env'));
    mkdirSync(join(dist, '.well-known'));
    await assert.rejects(zipDir(dist, join(root, 'a.zip')), /숨은 파일.*\.well-known/);
    rmSync(join(dist, '.well-known'), { recursive: true });
    symlinkSync(join(root, 'secret.txt'), join(dist, 'assets', 'link.js'));
    await assert.rejects(zipDir(dist, join(root, 'a.zip')), /심볼릭 링크.*link\.js/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('checkZip: 숨은 파일과 소스맵(.map)이 든 zip은 던진다', async () => {
  const root = tempDir();
  try {
    for (const [name, pattern] of [['.env', /숨은 파일/], ['assets/.secret', /숨은 파일/], ['assets/index.js.map', /소스맵/]] as const) {
      const dir = join(root, 'd');
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(join(dir, 'assets'), { recursive: true });
      writeFileSync(join(dir, 'index.html'), 'x');
      writeFileSync(join(dir, name), 'y');
      const zip = join(root, 'z.zip');
      rmSync(zip, { force: true });
      execFileSync('zip', ['-r', '-q', zip, '.'], { cwd: dir });
      await assert.rejects(checkZip(zip), pattern, name);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
