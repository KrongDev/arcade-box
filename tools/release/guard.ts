import { lstatSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';

/**
 * 묶음 도구가 멈춰야 할 때 (스펙 2절, 5.3). 오류 글에 키의 내용을 넣지 않는다 (파일을 열기 전에 본다).
 */

/** 있으면 진짜 경로(링크를 따라감), 없으면 있는 가장 가까운 부모의 진짜 경로 + 나머지 */
function realPath(path: string): string {
  const abs = resolve(path);
  try {
    return realpathSync(abs);
  } catch {
    const parent = dirname(abs);
    return parent === abs ? abs : resolve(realPath(parent), basename(abs));
  }
}

/** 저장소 폴더 안이면 던진다. 링크가 저장소 안을 가리켜도 같다 */
export function assertOutsideRepo(path: string, repoRoot: string): void {
  const rel = relative(realPath(repoRoot), realPath(path));
  if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) {
    throw new Error(`키 파일이 저장소 안에 있어요 (${path}). 개인 키는 저장소 밖(~/dev/secrit/arcade-box-bundle/)에 둬요`);
  }
}

/** 서명에 쓸 개인 키 파일: 저장소 안이거나, 그룹·다른 사람이 읽거나 쓸 수 있으면 던진다 */
export function assertKeyFileSafe(path: string, repoRoot: string): void {
  assertOutsideRepo(path, repoRoot);
  let st;
  try {
    lstatSync(path);
    st = statSync(path);
  } catch {
    throw new Error(`키 파일이 없어요: ${path} (처음이면 npm run release:keygen으로 만들어요)`);
  }
  if (!st.isFile()) throw new Error(`키 파일이 아니에요: ${path}`);
  if ((st.mode & 0o077) !== 0) {
    throw new Error(`키 파일의 권한이 느슨해요 (${(st.mode & 0o777).toString(8)}): ${path}. chmod 600으로 나만 읽게 해 주세요`);
  }
}

const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

/** 공개 키 글(32바이트 또는 SPKI DER의 base64)을 32바이트로. 모양이 틀리면 null */
export function rawPublicKey(text: string): Buffer | null {
  const plain = text.trim().replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (!/^[A-Za-z0-9+/]+$/.test(plain)) return null;
  const bytes = Buffer.from(plain, 'base64');
  if (bytes.toString('base64').replace(/=+$/, '') !== plain) return null;
  if (bytes.length === 32) return bytes;
  if (bytes.length === 44 && bytes.subarray(0, 12).equals(SPKI_PREFIX)) return bytes.subarray(12);
  return null;
}

/**
 * 스토어에 올릴 앱에 넣는 공개 키: 비었거나 개발용 키와 같으면 던진다.
 * 개발용 키를 믿는 앱이 스토어에 나가면 묶음으로는 고칠 수 없다 (스펙 5.3).
 */
export function assertStoreBuildKey(publicKey: string, devPublicKey: string | null): void {
  if (publicKey.trim() === '') {
    throw new Error('app.config.json의 bundlePublicKey가 비어 있어요. 운영 키를 만들고(npm run release:keygen) 공개 키를 넣은 뒤에 스토어용 앱을 만들어요');
  }
  const key = rawPublicKey(publicKey);
  if (!key) throw new Error('app.config.json의 bundlePublicKey가 Ed25519 공개 키(32바이트 또는 SPKI의 base64) 모양이 아니에요');
  const dev = devPublicKey === null ? null : rawPublicKey(devPublicKey);
  if (dev && dev.equals(key)) {
    throw new Error('app.config.json의 bundlePublicKey가 개발용 키예요. 운영 키의 공개 키를 넣어야 스토어용 앱을 만들 수 있어요');
  }
}
