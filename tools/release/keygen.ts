import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';
import { assertOutsideRepo } from './guard.ts';
import { publicKeyBase64 } from './sign.ts';

/**
 * 서명 키 쌍을 만든다 (스펙 5.3 `npm run release:keygen`, 한 번만). 개인 키는 저장소 밖에 600 권한으로 쓰고
 * 공개 키만 돌려준다. 이미 파일이 있으면 덮어쓰지 않고 멈춘다 (있던 키를 잃으면 그 키를 믿는 앱이 묶음을 받지 못한다).
 */
export function generateKey(path: string, repoRoot: string): { publicKey: string } {
  assertOutsideRepo(path, repoRoot);
  if (existsSync(path)) throw new Error(`이미 키 파일이 있어요: ${path}. 덮어쓰지 않아요`);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const pem = generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  // wx: 그 사이에 생긴 파일도 덮지 않는다. umask와 상관없이 600으로 맞춘다
  const fd = openSync(path, 'wx', 0o600);
  try {
    writeSync(fd, pem);
  } finally {
    closeSync(fd);
  }
  chmodSync(path, 0o600);
  return { publicKey: publicKeyBase64(pem) };
}
