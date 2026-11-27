import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import { manifestText as appManifestText } from '../../src/update/manifest.ts';
import { verifyOffer, type Offer } from '../../src/update/verify.ts';
import { publicKeyBase64, signManifest, signedText } from '../../tools/release/sign.ts';

/**
 * 도구·서버·앱 세 곳의 서명이 같은 글과 같은 키로 맞는다 (스펙 5.3). 세 곳의 진짜 코드를 가져온다:
 * 도구(tools/release/sign.ts), 서버(server/src/bundle/rules.ts의 manifestText + server/src/shared/crypto.ts의 verifyEd25519, 경로로),
 * 앱(src/update/verify.ts의 verifyOffer). 키는 테스트 안에서 만든다.
 */

type Manifest = { version: number; sha256: string; sizeBytes: number; minShellApi: number };
const serverRules = (await import(new URL('../../server/src/bundle/rules.ts', import.meta.url).href)) as { manifestText(m: Manifest): string };
const serverCrypto = (await import(new URL('../../server/src/shared/crypto.ts', import.meta.url).href)) as {
  verifyEd25519(publicKeyBase64: string, message: string, signatureBase64: string): boolean;
};

const M: Manifest = { version: 26112801, sha256: '0123456789abcdef'.repeat(4), sizeBytes: 2_345_678, minShellApi: 2 };
const offer = (m: Manifest, signature: string): Offer => ({ ...m, signature, url: `/v2/app/bundles/${m.version}.zip`, channel: 'test' });

function keys() {
  const privateKeyPem = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  return { privateKeyPem, publicKey: publicKeyBase64(privateKeyPem) };
}

test('도구가 서명한 것을 서버의 manifestText + verifyEd25519가 받아들인다', () => {
  const k = keys();
  const signature = signManifest(k.privateKeyPem, M);
  assert.equal(serverCrypto.verifyEd25519(k.publicKey, serverRules.manifestText(M), signature), true);
});

test('도구가 서명한 것을 앱의 verifyOffer가 받아들인다', async () => {
  const k = keys();
  assert.equal(await verifyOffer(offer(M, signManifest(k.privateKeyPem, M)), k.publicKey), true);
});

test('서버의 manifestText와 앱의 manifestText와 도구가 서명한 글이 한 글자도 다르지 않다', () => {
  for (const m of [M, { version: 1, sha256: '0'.repeat(64), sizeBytes: 0, minShellApi: 1 }, { version: 2147483647, sha256: 'f'.repeat(64), sizeBytes: 31457280, minShellApi: 10 }]) {
    const text = signedText(m);
    assert.equal(text, serverRules.manifestText(m));
    assert.equal(text, appManifestText(m));
    assert.equal(text, `arcade-box-bundle\napp\n${m.version}\n${m.sha256}\n${m.sizeBytes}\n${m.minShellApi}\n`);
  }
});

const changes: Record<keyof Manifest, (m: Manifest) => Manifest> = {
  version: (m) => ({ ...m, version: m.version + 1 }),
  sizeBytes: (m) => ({ ...m, sizeBytes: m.sizeBytes + 1 }),
  sha256: (m) => ({ ...m, sha256: 'f' + m.sha256.slice(1) }),
  minShellApi: (m) => ({ ...m, minShellApi: m.minShellApi + 1 }),
};

for (const [field, change] of Object.entries(changes)) {
  test(`${field}를 바꾸면 서버와 앱 둘 다 거절한다`, async () => {
    const k = keys();
    const signature = signManifest(k.privateKeyPem, M);
    const changed = change(M);
    assert.equal(serverCrypto.verifyEd25519(k.publicKey, serverRules.manifestText(changed), signature), false);
    assert.equal(await verifyOffer(offer(changed, signature), k.publicKey), false);
  });
}

test('다른 키로 서명한 것은 서버와 앱 둘 다 거절한다', async () => {
  const signer = keys();
  const other = keys();
  const signature = signManifest(signer.privateKeyPem, M);
  assert.equal(serverCrypto.verifyEd25519(other.publicKey, serverRules.manifestText(M), signature), false);
  assert.equal(await verifyOffer(offer(M, signature), other.publicKey), false);
});
