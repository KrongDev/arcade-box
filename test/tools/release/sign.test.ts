import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { manifestText } from '../../../src/update/manifest.ts';
import { publicKeyBase64, signManifest } from '../../../tools/release/sign.ts';

/** 서명과 키 만들기. 키는 테스트 안에서 만들고 임시 폴더에만 둔다 */

const CLI = new URL('../../../tools/release/cli.ts', import.meta.url).pathname;
const M = { version: 26112701, sha256: 'ab'.repeat(32), sizeBytes: 1234, minShellApi: 2 };

function pem(): string {
  return generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
}

test('signManifest: 서명하는 글에 Ed25519로 서명해 base64로 준다', () => {
  const key = pem();
  const signature = signManifest(key, M);
  assert.equal(Buffer.from(signature, 'base64').length, 64);
  const pub = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(publicKeyBase64(key), 'base64')]), format: 'der', type: 'spki' });
  assert.equal(verify(null, Buffer.from(manifestText(M), 'utf8'), pub, Buffer.from(signature, 'base64')), true);
});

test('publicKeyBase64: 32바이트 공개 키의 base64', () => {
  assert.equal(Buffer.from(publicKeyBase64(pem()), 'base64').length, 32);
});

test('signManifest·publicKeyBase64: 키가 말이 안 되면 던지고, 오류 글에 받은 글이 없다', () => {
  const junk = '-----BEGIN PRIVATE KEY-----\nSECRETSECRETSECRET\n-----END PRIVATE KEY-----\n';
  assert.throws(() => signManifest(junk, M), (err: Error) => !err.message.includes('SECRET'));
  assert.throws(() => publicKeyBase64(junk), (err: Error) => !err.message.includes('SECRET'));
  // Ed25519가 아닌 키는 받지 않는다
  const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 }).privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  assert.throws(() => signManifest(rsa, M), /Ed25519/);
});

function keygen(path: string) {
  return spawnSync(process.execPath, [CLI, 'keygen', '--dev'], { encoding: 'utf8', env: { ...process.env, ARCADE_BUNDLE_KEY: path } });
}

test('keygen: 600 권한으로 키를 쓰고 공개 키만 보여 준다. 출력에 개인 키가 없다', () => {
  const root = mkdtempSync(join(tmpdir(), 'arcade-keygen-'));
  try {
    const path = join(root, 'nested', 'private.pem');
    const r = keygen(path);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.equal(statSync(join(root, 'nested')).mode & 0o077, 0);
    const key = readFileSync(path, 'utf8');
    const body = key.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
    const out = r.stdout + r.stderr;
    assert.ok(out.includes(publicKeyBase64(key)), '공개 키를 보여 준다');
    assert.ok(!out.includes('PRIVATE KEY'));
    assert.ok(!out.includes(body));
    assert.ok(!out.includes(body.slice(-30)));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('keygen: 이미 키 파일이 있으면 덮어쓰지 않고 던진다. 출력에 개인 키가 없다', () => {
  const root = mkdtempSync(join(tmpdir(), 'arcade-keygen-'));
  try {
    const path = join(root, 'private.pem');
    const before = pem();
    writeFileSync(path, before, { mode: 0o600 });
    const r = keygen(path);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /이미/);
    assert.equal(readFileSync(path, 'utf8'), before);
    assert.ok(!(r.stdout + r.stderr).includes('PRIVATE KEY'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('keygen: 저장소 안에는 만들지 않는다', () => {
  const inside = new URL('../../../release/keygen-test.pem', import.meta.url).pathname;
  const r = keygen(inside);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /저장소 안/);
  assert.throws(() => statSync(inside));
});
