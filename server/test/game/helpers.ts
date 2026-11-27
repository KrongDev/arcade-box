import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Db } from '../../src/shared/db/index.ts';
import { RuleError } from '../../src/shared/errors.ts';
import { testDb } from '../helpers/db.ts';

export const rule = (status: number, code: string) => (err: unknown) => err instanceof RuleError && err.status === status && err.code === code;

export interface GameKit {
  db: Db;
  /** 올릴 파일(아이콘)을 두는 곳 */
  src: string;
  /** 서버의 dataDir */
  dataDir: string;
  env: { dataDir: string };
  close(): Promise<void>;
}

/** 빈 DB와 임시 디렉토리 둘(올릴 곳, dataDir). 저장소 안에는 아무것도 만들지 않는다 */
export async function gameKit(): Promise<GameKit> {
  const { db, close } = await testDb();
  const root = await mkdtemp(join(tmpdir(), 'arcade-game-'));
  const src = join(root, 'src');
  const dataDir = join(root, 'data');
  await mkdir(src);
  await mkdir(dataDir);
  return {
    db,
    src,
    dataDir,
    env: { dataDir },
    async close() {
      await close();
      await rm(root, { recursive: true, force: true });
    },
  };
}
