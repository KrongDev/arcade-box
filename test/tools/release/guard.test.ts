import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { assertKeyFileSafe, assertStoreBuildKey } from '../../../tools/release/guard.ts';

/** 묶음 도구가 멈춰야 할 때 (스펙 2절 "개인 키가 저장소나 로그에 나오면 실패", 5.3) */

const REPO = new URL('../../../', import.meta.url).pathname;

function rawPublicKey(): string {
  const { publicKey } = generateKeyPairSync('ed25519');
  return publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('base64');
}

test('assertKeyFileSafe: 저장소 안의 경로면 던진다', () => {
  // 파일이 있든 없든 저장소 안이면 그 자리에서 멈춘다 (파일을 열기 전에)
  assert.throws(() => assertKeyFileSafe(join(REPO, 'release', 'private.pem'), REPO), /저장소 안/);
  assert.throws(() => assertKeyFileSafe(join(REPO, 'package.json'), REPO), /저장소 안/);
});

test('assertKeyFileSafe: 저장소 밖 링크가 저장소 안을 가리켜도 던진다', () => {
  const root = mkdtempSync(join(tmpdir(), 'arcade-key-'));
  try {
    const link = join(root, 'key.pem');
    symlinkSync(join(REPO, 'package.json'), link);
    assert.throws(() => assertKeyFileSafe(link, REPO), /저장소 안/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('assertKeyFileSafe: 권한이 0644면 던지고 0600이면 통과한다', () => {
  const root = mkdtempSync(join(tmpdir(), 'arcade-key-'));
  try {
    const file = join(root, 'private.pem');
    writeFileSync(file, 'not-a-real-key', { mode: 0o644 });
    chmodSync(file, 0o644);
    assert.throws(() => assertKeyFileSafe(file, REPO), /권한/);
    chmodSync(file, 0o640);
    assert.throws(() => assertKeyFileSafe(file, REPO), /권한/);
    chmodSync(file, 0o600);
    assertKeyFileSafe(file, REPO);
    // 오류 글에 파일 내용이 없다
    chmodSync(file, 0o604);
    assert.throws(() => assertKeyFileSafe(file, REPO), (err: Error) => !err.message.includes('not-a-real-key'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('assertKeyFileSafe: 파일이 없거나 폴더면 던진다', () => {
  const root = mkdtempSync(join(tmpdir(), 'arcade-key-'));
  try {
    assert.throws(() => assertKeyFileSafe(join(root, 'none.pem'), REPO), /없어요/);
    mkdirSync(join(root, 'dir.pem'), { mode: 0o700 });
    assert.throws(() => assertKeyFileSafe(join(root, 'dir.pem'), REPO), /파일이 아니/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('assertStoreBuildKey: 빈 값과 개발용 키는 던진다', () => {
  const store = rawPublicKey();
  const dev = rawPublicKey();
  assert.throws(() => assertStoreBuildKey('', dev), /비어/);
  assert.throws(() => assertStoreBuildKey('   ', null), /비어/);
  assert.throws(() => assertStoreBuildKey(dev, dev), /개발용/);
  // 같은 키를 SPKI로 적어도 개발용 키로 알아본다
  const spki = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(dev, 'base64')]).toString('base64');
  assert.throws(() => assertStoreBuildKey(spki, dev), /개발용/);
  assert.throws(() => assertStoreBuildKey(dev, spki), /개발용/);
  // 공개 키 모양이 아니면 던진다
  assert.throws(() => assertStoreBuildKey('abc', dev), /공개 키/);
  assertStoreBuildKey(store, dev);
  assertStoreBuildKey(store, null);
});
