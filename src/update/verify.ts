import { verifyAsync } from '@noble/ed25519';
import { manifestText } from './manifest.ts';

/**
 * 서버의 "지금 버전" 답 읽기와 서명 확인 (스펙 5.2 "확인", 5.11).
 * 돌고 있는 묶음이 서명하는 글(manifestText)의 서명을 앱에 들어 있는 공개 키로 확인한다. 맞을 때만 받는다.
 * 받은 파일이 약속한 것(sha256)과 같은지는 부품이 본다.
 */

/** 받을 수 있는 묶음 하나 (`GET /v2/app/release`의 답, 서버 `Release`) */
export interface Offer {
  version: number;
  sizeBytes: number;
  sha256: string;
  signature: string;
  minShellApi: number;
  /** 서버 주소 뒤에 붙이는 경로 (`/v2/app/bundles/<버전>.zip`, 테스터는 `?key=…`) */
  url: string;
  channel: 'live' | 'test';
}

/** PostgreSQL integer에 들어가는 양의 정수 (서버의 isVersion과 같다) */
const INT_MAX = 2_147_483_647;
const isPositiveInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= INT_MAX;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= INT_MAX;
const SHA256 = /^[0-9a-f]{64}$/;
const SIGNATURE = /^[A-Za-z0-9+/_=-]{1,200}$/;
/** 우리 서버의 묶음 경로만 받는다. 다른 곳으로 가게 하는 주소(`//…`, `@…`, `..`)를 막는다 */
const BUNDLE_URL = /^\/v2\/app\/bundles\/([1-9][0-9]{0,9})\.zip(\?key=[A-Za-z0-9_.~%-]{1,200})?$/;

/**
 * 서버 답을 읽는다. 모양이 틀리면 null이다 (그 답은 없는 것으로 본다, Review Focus 4). 모르는 필드는 무시한다.
 * 버전이 정수가 아니거나 범위(1~2,147,483,647)를 벗어나면, 주소가 그 버전의 묶음 경로가 아니면 null.
 */
export function readRelease(raw: unknown): { offer: Offer | null; minSupportedShellApi: number } | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const minSupportedShellApi = r.minSupportedShellApi;
  if (!isCount(minSupportedShellApi)) return null;
  if (r.version === null) return { offer: null, minSupportedShellApi };
  const { version, sizeBytes, sha256, signature, minShellApi, url, channel } = r;
  if (!isPositiveInt(version) || !isCount(sizeBytes) || !isPositiveInt(minShellApi)) return null;
  if (typeof sha256 !== 'string' || !SHA256.test(sha256)) return null;
  if (typeof signature !== 'string' || !SIGNATURE.test(signature)) return null;
  if (channel !== 'live' && channel !== 'test') return null;
  const path = typeof url === 'string' ? BUNDLE_URL.exec(url) : null;
  if (!path || Number(path[1]) !== version) return null;
  return { offer: { version, sizeBytes, sha256, signature, minShellApi, url: url as string, channel }, minSupportedShellApi };
}

/** base64(또는 base64url)를 푼다. 다른 글자가 섞였거나 뒤에 군더더기가 붙었으면 null (서버의 decodeBase64와 같은 규칙) */
function decodeBase64(text: string): Uint8Array | null {
  const plain = text.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (!/^[A-Za-z0-9+/]+$/.test(plain) || plain.length % 4 === 1) return null;
  const binary = atob(plain + '='.repeat((4 - (plain.length % 4)) % 4));
  // 남는 비트가 0이 아닌 글(같은 바이트의 다른 적기)은 받지 않는다
  if (btoa(binary).replace(/=+$/, '') !== plain) return null;
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Ed25519 공개 키를 SPKI DER로 적을 때 32바이트 키 앞에 붙는 고정 머리 (302a300506032b6570032100) */
const SPKI_PREFIX = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00];

/** 공개 키: 32바이트 그대로이거나 SPKI DER(44바이트)의 base64. 아니면 null */
function publicKeyBytes(base64: string): Uint8Array | null {
  const der = decodeBase64(base64.trim());
  if (der?.length === 32) return der;
  if (der?.length !== 44 || SPKI_PREFIX.some((b, i) => der[i] !== b)) return null;
  return der.subarray(12);
}

/**
 * 받은 묶음의 서명이 맞는지. 공개 키가 비었거나(설정 전) 말이 안 되면, 서명이 말이 안 되면 거짓이다 (던지지 않는다).
 * 그래서 공개 키가 없는 빌드는 어떤 묶음도 받지 않고 지금 묶음으로 열린다 (스펙 2절: 서명 없는 코드는 돌지 않는다).
 * RFC 8032의 엄격한 확인(zip215: false)을 쓴다: 서버(OpenSSL)가 거절할 서명을 앱이 받아들이지 않게.
 */
export async function verifyOffer(offer: Offer, publicKeyBase64: string): Promise<boolean> {
  try {
    const key = publicKeyBytes(publicKeyBase64);
    const signature = decodeBase64(offer.signature);
    if (!key || signature?.length !== 64) return false;
    const message = new TextEncoder().encode(manifestText(offer));
    return await verifyAsync(signature, message, key, { zip215: false });
  } catch {
    return false;
  }
}
