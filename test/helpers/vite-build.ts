import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';

/**
 * 실제 vite 빌드를 임시 폴더에 한다 (빌드는 1초 안쪽). VITE_* 셋과 ARCADE_BUNDLE_VERSION은 이 빌드에만 넘기고 되돌린다.
 * 만든 폴더는 cleanup()이 지운다.
 */
const root = new URL('../../', import.meta.url).pathname;
const KEYS = ['VITE_API_BASE', 'VITE_DEV_BUNDLE_PUBLIC_KEY', 'VITE_DEV_LOGIN', 'ARCADE_BUNDLE_VERSION'] as const;
export type BuildEnv = Partial<Record<(typeof KEYS)[number], string>>;

const dirs: string[] = [];

export async function viteBuildTo(mode: 'production' | 'rehearsal', env: BuildEnv = {}): Promise<string> {
  const outDir = mkdtempSync(join(tmpdir(), 'arcade-build-'));
  dirs.push(outDir);
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) process.env[k] = env[k] ?? '';
  try {
    await build({ root, mode, logLevel: 'silent', build: { outDir, emptyOutDir: true } });
  } finally {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
  return outDir;
}

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'arcade-web-'));
  dirs.push(dir);
  return dir;
}

export function cleanupBuilds(): void {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
}
