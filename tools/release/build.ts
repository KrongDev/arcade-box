import { execFile } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** 앱의 MAX_BUNDLE_BYTES와 같다 (스펙 5.2의 7번 줄: 30MB를 넘는 묶음은 받지 않는다) */
export const MAX_BUNDLE_BYTES = 30 * 1024 * 1024;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 한국 날짜의 YYMMDD */
function kstDay(today: Date): number {
  const d = new Date(today.getTime() + KST_OFFSET_MS);
  return (d.getUTCFullYear() % 100) * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
}

/**
 * 다음 묶음 버전 (스펙 5.3): 한국 날짜의 YYMMDD + 그날 순번 2자리. `latest`는 지금까지의 가장 큰 버전(거둔 것 포함).
 * 그날 99번을 넘거나, 가장 큰 버전이 오늘보다 뒤 날짜면 던진다.
 */
export function nextVersion(today: Date, latest: number | null): number {
  const day = kstDay(today);
  const first = day * 100 + 1;
  if (latest === null || latest < first) return first;
  if (Math.floor(latest / 100) > day) throw new Error(`가장 큰 버전 ${latest}이 오늘(${day})보다 뒤 날짜예요. 이 컴퓨터의 시계나 서버의 버전을 확인해 주세요`);
  if (latest % 100 >= 99) throw new Error(`오늘(${day}) 올릴 수 있는 묶음 99개를 다 썼어요`);
  return latest + 1;
}

/**
 * 묶음은 누구나 받을 수 있다: 숨은 파일(.env, .well-known …)과 심볼릭 링크(zip이 따라가 대상의 내용을 넣는다)가 있으면 묶지 않는다.
 * 맥의 군더더기 .DS_Store만 건너뛴다 (zipDir가 넣지 않는다)
 */
function assertPlainTree(dir: string, base = dir): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const shownName = relative(base, path);
    if (entry.name === '.DS_Store') continue;
    if (entry.name.startsWith('.')) throw new Error(`묶을 폴더에 숨은 파일이 있어요: ${shownName}. 묶음은 누구나 받을 수 있어서 넣지 않아요`);
    if (lstatSync(path).isSymbolicLink()) throw new Error(`묶을 폴더에 심볼릭 링크가 있어요: ${shownName}. zip이 링크를 따라가 다른 파일을 넣을 수 있어요`);
    if (entry.isDirectory()) assertPlainTree(path, base);
  }
}

/**
 * 폴더를 zip으로 묶는다 (시스템 zip). 폴더 이름 없이 맨 위에 index.html이 오고, 맥의 군더더기 파일은 넣지 않는다.
 * 같은 자리에 이미 있던 zip은 지우고 새로 만든다 (zip은 있던 파일에 더하므로).
 */
export async function zipDir(dir: string, out: string): Promise<void> {
  const src = resolve(dir);
  const target = resolve(out);
  if (!existsSync(join(src, 'index.html'))) throw new Error(`묶을 폴더의 맨 위에 index.html이 없어요: ${src}`);
  assertPlainTree(src);
  const rel = relative(src, target);
  if (!rel.startsWith('..') && !isAbsolute(rel)) throw new Error('zip을 묶을 폴더 안에 만들 수 없어요');
  rmSync(target, { force: true });
  await run('zip', ['-r', '-X', '-q', target, '.', '-x', '.DS_Store', '*/.DS_Store', '__MACOSX/*'], { cwd: src });
}

/**
 * 올리기 전에 묶음을 확인한다 (앞 노드가 넘긴 약속): `unzip -t`가 통과하고, 맨 위에 index.html이 있고, 숨은 파일·소스맵이 없고, 30MB 이하.
 * 해시는 맞는데 풀 수 없는 묶음을 앱이 받으면 기기마다 실패로 세지 못하고 계속 받는다 (src/platform/updater.ts).
 */
export async function checkZip(zip: string): Promise<void> {
  try {
    await run('unzip', ['-tq', zip]);
  } catch {
    throw new Error(`zip을 풀어 볼 수 없어요 (unzip -t 실패): ${zip}`);
  }
  const { stdout } = await run('unzip', ['-Z1', zip], { maxBuffer: 16 * 1024 * 1024 });
  const names = stdout.split('\n').filter((n) => n !== '');
  if (!names.includes('index.html')) throw new Error('묶음의 맨 위에 index.html이 없어요');
  const hidden = names.find((n) => n.split('/').some((part) => part.startsWith('.')));
  if (hidden) throw new Error(`묶음에 숨은 파일이 있어요: ${hidden}`);
  const map = names.find((n) => n.endsWith('.map'));
  if (map) throw new Error(`묶음에 소스맵이 있어요: ${map}. 묶음은 누구나 받을 수 있어서 넣지 않아요`);
  const size = statSync(zip).size;
  if (size > MAX_BUNDLE_BYTES) throw new Error(`묶음이 30MB를 넘어요 (${size}바이트). 앱이 받지 않아요`);
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.js'))
    .map((e) => join(e.parentPath, e.name));
}

/** 설정 객체(tools/app-config.ts의 결과를 vite가 넣은 것) 안의 bundleVersion: 바로 뒤에 devLogin이 온다 */
const CONFIG_VERSION = /["']?bundleVersion["']?\s*:\s*(\d+)\s*,\s*["']?devLogin["']?\s*:/g;

/**
 * 빌드한 조각에 들어간 묶음 버전(`config.bundleVersion`)이 그 버전 하나뿐인지 본다.
 * 묶음 안의 버전과 zip 이름·서명하는 글·서버에 등록하는 값이 같아야 앱이 켜진 뒤 "지금 버전"을 바르게 안다.
 */
export function assertBundleVersion(distDir: string, version: number): void {
  const found = new Set<string>();
  for (const file of filesUnder(distDir)) {
    for (const m of readFileSync(file, 'utf8').matchAll(CONFIG_VERSION)) found.add(m[1]);
  }
  if (found.size !== 1 || !found.has(String(version))) {
    throw new Error(`빌드한 묶음 안의 bundleVersion이 ${version}이 아니에요 (찾은 값: ${[...found].join(', ') || '없음'})`);
  }
}
