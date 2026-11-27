import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findSession } from '../../src/account/index.ts';
import { addVersion, manifestText, publish, routes } from '../../src/bundle/index.ts';
import type { Config } from '../../src/shared/config.ts';
import type { Db } from '../../src/shared/db/index.ts';
import { RuleError } from '../../src/shared/errors.ts';
import { createHandler } from '../../src/shared/http/index.ts';
import type { Clock } from '../../src/shared/time.ts';
import { testConfig } from '../account/helpers.ts';
import { fakeClock } from '../helpers/clock.ts';
import { testDb } from '../helpers/db.ts';
import type { Handler } from '../helpers/http.ts';

export const NOW = new Date('2026-11-27T03:00:00Z');

export const rule = (status: number, code: string) => (err: unknown) => err instanceof RuleError && err.status === status && err.code === code;

/** 테스트 안에서 만든 Ed25519 키 한 쌍. 공개 키는 서버 설정처럼 base64(SPKI DER)로 준다 */
export function keyPair(): { publicKey: string; privateKey: KeyObject } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), privateKey };
}

/** 운영자 맥의 묶음 도구가 하는 일: 서명하는 글(manifestText)에 서명해 base64로 준다 */
export function signManifest(privateKey: KeyObject, m: Parameters<typeof manifestText>[0]): string {
  return sign(null, Buffer.from(manifestText(m), 'utf8'), privateKey).toString('base64');
}

export const sha256Hex = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export interface BundleKit {
  db: Db;
  /** 올릴 묶음을 두는 곳 */
  src: string;
  /** 서버의 dataDir */
  dataDir: string;
  publicKey: string;
  privateKey: KeyObject;
  env: { dataDir: string; publicKey: string | null };
  config: Config;
  clock: ReturnType<typeof fakeClock>;
  handler: Handler;
  /** 작은 묶음 파일을 만들고, 그 파일에 맞는 서명을 함께 준다 */
  bundle(version: number, opts?: { minShellApi?: number; content?: string }): Promise<{ filePath: string; signature: string; bytes: Buffer }>;
  /** 묶음을 만들어 올린다 (`live`면 내보내기까지) */
  add(version: number, opts?: { minShellApi?: number; live?: boolean }): Promise<Buffer>;
  close(): Promise<void>;
}

/** bundle의 경로만 붙인 HTTP 처리기. 세션은 진짜 `findSession`으로 찾는다 */
export function bundleHandler(db: Db, clock: Clock, config: Config): Handler {
  return createHandler(routes({ db, config }), {
    allowedOrigins: config.allowedOrigins,
    now: clock,
    findSession: (tokenHash, now) => findSession(db, tokenHash, now),
  });
}

/** 빈 DB, 임시 디렉토리 둘(올릴 곳, dataDir), 키 한 쌍. 저장소 안에는 아무것도 만들지 않는다 */
export async function bundleKit(): Promise<BundleKit> {
  const { db, close } = await testDb();
  const root = await mkdtemp(join(tmpdir(), 'arcade-bundle-'));
  const src = join(root, 'src');
  const dataDir = join(root, 'data');
  await mkdir(src);
  await mkdir(dataDir);
  const keys = keyPair();
  const env = { dataDir, publicKey: keys.publicKey };
  const config: Config = { ...testConfig, dataDir, bundlePublicKey: keys.publicKey };
  const clock = fakeClock(NOW.toISOString());
  let n = 0;
  const kit: BundleKit = {
    db,
    src,
    dataDir,
    ...keys,
    env,
    config,
    clock,
    handler: bundleHandler(db, clock, config),
    async bundle(version, opts = {}) {
      const bytes = Buffer.from(opts.content ?? `PK-bundle v${version} ${'z'.repeat(50 + version % 97)}`);
      const filePath = join(src, `upload-${++n}.zip`);
      await writeFile(filePath, bytes);
      const signature = signManifest(keys.privateKey, { version, sha256: sha256Hex(bytes), sizeBytes: bytes.length, minShellApi: opts.minShellApi ?? 2 });
      return { filePath, signature, bytes };
    },
    async add(version, opts = {}) {
      const minShellApi = opts.minShellApi ?? 2;
      const b = await kit.bundle(version, { minShellApi });
      await db.transaction((tx) => addVersion(tx, { version, filePath: b.filePath, signature: b.signature, minShellApi }, env));
      if (opts.live) await db.transaction((tx) => publish(tx, version));
      return b.bytes;
    },
    async close() {
      await close();
      await rm(root, { recursive: true, force: true });
    },
  };
  return kit;
}

/** dataDir/bundles 아래에 있는 파일 (디렉토리/파일 이름). 디렉토리가 없으면 빈 배열 */
export async function bundleFiles(dataDir: string): Promise<string[]> {
  const out: string[] = [];
  let dirs: string[];
  try {
    dirs = await readdir(join(dataDir, 'bundles'));
  } catch {
    return [];
  }
  for (const d of dirs) for (const f of await readdir(join(dataDir, 'bundles', d))) out.push(`${d}/${f}`);
  return out.sort();
}

export const codeOf = (body: unknown) => (body as { error?: { code?: string } } | null)?.error?.code;
