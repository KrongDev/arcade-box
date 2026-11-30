import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { test } from 'node:test';
import { manifestText } from '../../src/update/manifest.ts';
import { readRelease, verifyOffer, type Offer } from '../../src/update/verify.ts';

/**
 * 서버 답 읽기와 서명 확인 (스펙 5.2 "확인", 5.3, 5.11). 키는 테스트 안에서 node:crypto로 만든다.
 * 서명은 묶음 도구처럼 서명하는 글(manifestText)에 Ed25519로 하고 base64로 적는다.
 */

const serverCrypto: string = new URL('../../server/src/shared/crypto.ts', import.meta.url).href;

function keys(): { spki: string; raw: string; privateKey: KeyObject } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const der = publicKey.export({ format: 'der', type: 'spki' });
  return { spki: der.toString('base64'), raw: der.subarray(12).toString('base64'), privateKey };
}

function signed(privateKey: KeyObject, over: Partial<Offer> = {}): Offer {
  const base = { version: 26112701, sizeBytes: 1234, sha256: 'ab'.repeat(32), minShellApi: 2, url: '/v2/app/bundles/26112701.zip', channel: 'live' as const, ...over };
  const signature = sign(null, Buffer.from(manifestText(base), 'utf8'), privateKey).toString('base64');
  return { ...base, signature, ...(over.signature !== undefined ? { signature: over.signature } : {}) };
}

test('verifyOffer: 맞는 서명은 참 (32바이트 키, SPKI 키 둘 다)', async () => {
  const k = keys();
  const o = signed(k.privateKey);
  assert.equal(await verifyOffer(o, k.spki), true);
  assert.equal(await verifyOffer(o, k.raw), true);
  // base64url로 적은 키와 서명도 받는다 (서버와 같다)
  const url = (b64: string) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(await verifyOffer({ ...o, signature: url(o.signature) }, url(k.spki)), true);
});

for (const field of ['version', 'sizeBytes', 'sha256', 'minShellApi'] as const) {
  test(`verifyOffer: ${field}를 바꾸면 거짓`, async () => {
    const k = keys();
    const o = signed(k.privateKey);
    const changed: Offer = { ...o };
    if (field === 'sha256') changed.sha256 = 'ac' + o.sha256.slice(2);
    else changed[field] = o[field] + 1;
    assert.equal(await verifyOffer(o, k.spki), true);
    assert.equal(await verifyOffer(changed, k.spki), false);
  });
}

test('verifyOffer: 주소와 채널은 서명하는 글에 없어서 바꿔도 서명은 그대로 맞다 (주소는 readRelease가 모양을 본다)', async () => {
  const k = keys();
  const o = signed(k.privateKey);
  assert.equal(await verifyOffer({ ...o, channel: 'test', url: '/v2/app/bundles/26112701.zip?key=abc' }, k.spki), true);
});

test('verifyOffer: 다른 키로 서명한 것은 거짓. 서명이나 키가 말이 안 되면 던지지 않고 거짓', async () => {
  const k = keys();
  const other = keys();
  const o = signed(k.privateKey);
  assert.equal(await verifyOffer(o, other.spki), false);
  // 키가 비었거나(지금 app.config.json) 말이 안 됨
  for (const key of ['', '   ', 'not base64!', 'AAAA', k.spki.slice(0, -4), k.spki + 'AAAA', Buffer.alloc(44).toString('base64')]) {
    assert.equal(await verifyOffer(o, key), false, `키 ${JSON.stringify(key)}`);
  }
  // 서명이 비었거나, 길이가 틀리거나, base64가 아님
  const sig = Buffer.from(o.signature, 'base64');
  for (const signature of ['', 'x', '!!!!', sig.subarray(0, 63).toString('base64'), Buffer.concat([sig, Buffer.alloc(1)]).toString('base64'), o.signature + 'A']) {
    assert.equal(await verifyOffer({ ...o, signature }, k.spki), false, `서명 ${JSON.stringify(signature)}`);
  }
  // 서명의 한 바이트를 바꾸면 거짓
  const flipped = Buffer.from(sig);
  flipped[10] ^= 1;
  assert.equal(await verifyOffer({ ...o, signature: flipped.toString('base64') }, k.spki), false);
});

test('서명: 도구처럼 만든 서명을 서버와 앱의 확인 함수가 모두 받아들이고, 값 하나가 다르면 둘 다 거절한다', async () => {
  const server = (await import(serverCrypto)) as { verifyEd25519(key: string, message: string, signature: string): boolean };
  const k = keys();
  const o = signed(k.privateKey);
  assert.equal(server.verifyEd25519(k.spki, manifestText(o), o.signature), true);
  assert.equal(await verifyOffer(o, k.spki), true);
  const changed = { ...o, sizeBytes: o.sizeBytes + 1 };
  assert.equal(server.verifyEd25519(k.spki, manifestText(changed), o.signature), false);
  assert.equal(await verifyOffer(changed, k.spki), false);
});

// ── 서버 답 읽기 ───────────────────────────────────────────────

const answer = (over: Record<string, unknown> = {}) => ({
  version: 26112701,
  sizeBytes: 1234,
  sha256: 'ab'.repeat(32),
  signature: 'c2lnbmF0dXJl',
  minShellApi: 2,
  url: '/v2/app/bundles/26112701.zip',
  channel: 'live',
  minSupportedShellApi: 2,
  ...over,
});

test('readRelease: 서버의 답을 Offer로 읽는다. 내보낸 버전이 없으면 offer는 null', () => {
  assert.deepEqual(readRelease(answer()), {
    offer: { version: 26112701, sizeBytes: 1234, sha256: 'ab'.repeat(32), signature: 'c2lnbmF0dXJl', minShellApi: 2, url: '/v2/app/bundles/26112701.zip', channel: 'live' },
    minSupportedShellApi: 2,
  });
  assert.deepEqual(readRelease({ version: null, minSupportedShellApi: 2 }), { offer: null, minSupportedShellApi: 2 });
  // 테스터에게 먼저 주는 묶음: 열쇠가 붙은 주소와 test 채널
  const test1 = readRelease(answer({ channel: 'test', url: '/v2/app/bundles/26112701.zip?key=Ab_-9' }));
  assert.equal(test1?.offer?.channel, 'test');
  assert.equal(test1?.offer?.url, '/v2/app/bundles/26112701.zip?key=Ab_-9');
});

test('readRelease: 버전이 1.5, "12", -1, 2147483648이면 null. 모르는 필드는 무시한다', () => {
  for (const version of [1.5, '12', -1, 0, 2147483648, NaN, Infinity, true, {}]) {
    assert.equal(readRelease(answer({ version })), null, `version ${String(version)}`);
  }
  const extra = readRelease(answer({ notes: '모르는 필드', future: { a: 1 } }));
  assert.ok(extra?.offer);
  assert.equal('notes' in (extra.offer as object), false);
});

test('readRelease: 다른 값이 모양을 벗어나면 null (그 답은 없는 것으로 본다)', () => {
  const bad: Array<Record<string, unknown>> = [
    { sizeBytes: -1 },
    { sizeBytes: 1.5 },
    { sizeBytes: '1234' },
    { sha256: 'AB'.repeat(32) },
    { sha256: 'ab'.repeat(31) },
    { signature: 42 },
    { signature: '' },
    { minShellApi: 0 },
    { minShellApi: '2' },
    { channel: 'beta' },
    { minSupportedShellApi: -1 },
    { minSupportedShellApi: 2.5 },
    // 주소는 우리 서버의 묶음 경로뿐: 다른 곳으로 가게 하는 주소를 받지 않는다
    { url: 'https://evil.example/26112701.zip' },
    { url: '@evil.example/v2/app/bundles/26112701.zip' },
    { url: '//evil.example/v2/app/bundles/26112701.zip' },
    { url: '/v2/app/bundles/../../x.zip' },
    { url: '/v2/app/bundles/26112702.zip' },
    { url: '/v2/app/bundles/26112701.zip?key=a b' },
    { url: '/v2/app/bundles/26112701.zip#x' },
  ];
  for (const over of bad) assert.equal(readRelease(answer(over)), null, JSON.stringify(over));
  for (const raw of [null, undefined, 'x', 42, [], {}, { version: null }, { version: null, minSupportedShellApi: '2' }]) {
    assert.equal(readRelease(raw), null, JSON.stringify(raw));
  }
});
