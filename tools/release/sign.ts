import { createPrivateKey, createPublicKey, sign, type KeyObject } from 'node:crypto';
import { manifestText } from '../../src/update/manifest.ts';

/**
 * 묶음 서명 (스펙 5.3). 서명하는 글은 앱의 `manifestText`(서버의 것과 한 글자도 같다)를 그대로 쓴다.
 * 키를 다룰 때 나는 오류는 글을 바꿔 던진다: 받은 키의 내용이 오류 글에 실리지 않게.
 */

type Manifest = { version: number; sha256: string; sizeBytes: number; minShellApi: number };

/** 도구가 서명하는 글 */
export function signedText(m: Manifest): string {
  return manifestText(m);
}

function privateKey(privateKeyPem: string): KeyObject {
  let key: KeyObject;
  try {
    key = createPrivateKey(privateKeyPem);
  } catch {
    throw new Error('개인 키를 읽을 수 없어요 (PEM 형식의 Ed25519 개인 키여야 해요)');
  }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('개인 키가 Ed25519 키가 아니에요');
  return key;
}

/** 서명하는 글에 Ed25519로 서명해 base64로 준다 */
export function signManifest(privateKeyPem: string, m: Manifest): string {
  return sign(null, Buffer.from(signedText(m), 'utf8'), privateKey(privateKeyPem)).toString('base64');
}

/** 개인 키의 공개 키: 32바이트의 base64 (서버 BUNDLE_PUBLIC_KEY와 app.config.json의 bundlePublicKey에 넣는 값) */
export function publicKeyBase64(privateKeyPem: string): string {
  const der = createPublicKey(privateKey(privateKeyPem)).export({ format: 'der', type: 'spki' });
  return der.subarray(der.length - 32).toString('base64');
}
