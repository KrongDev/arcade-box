import { readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMAINS, NATIVE_SCOPES } from './layers.ts';

/**
 * 구조 테스트의 검사기. 소스를 글자로 읽어 import를 뽑고 layers.ts의 약속과 견준다.
 * 검사기는 경로(src 기준)와 내용의 목록만 받으므로, 가짜 목록을 넣어 검사기 자체를 시험할 수 있다.
 */

export const SRC_DIR = fileURLToPath(new URL('../../src', import.meta.url));

/** src 바로 아래 파일(main.tsx 등)이 속한 곳. 맨 위 단이라 무엇이든 가져온다 */
const ROOT = '(src)';

/** 이름(src 기준 경로) → 내용. .ts, .tsx, .css만 읽는다 */
export function readSources(dir: string, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(out, readSources(`${dir}/${entry.name}`, path));
    else if (/\.(ts|tsx|css)$/.test(entry.name)) out[path] = readFileSync(`${dir}/${entry.name}`, 'utf8');
  }
  return out;
}

export interface ImportRef {
  spec: string;
  /** `import type …` / `export type …` */
  typeOnly: boolean;
}

/**
 * 주석을 지운다 (글자열은 그대로 둔다). 주석 속 따옴표가 import를 가리거나 주석 속 import가 세어지지 않게 한다.
 * CSS에는 // 주석이 없다 (url(https://…)을 주석으로 보면 안 된다).
 * 정규식 글자(/['"]/ 같은)는 글자열로 잘못 볼 수 있지만, import는 파일 맨 위에 있어서 영향이 없다.
 */
export function stripComments(source: string, css = false): string {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
      out += ' ';
    } else if (!css && c === '/' && next === '/') {
      const end = source.indexOf('\n', i);
      i = end === -1 ? source.length : end;
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < source.length && source[j] !== c) j += source[j] === '\\' ? 2 : 1;
      out += source.slice(i, j + 1);
      i = j + 1;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** `import type { … }`, 또는 이름마다 type을 붙인 `import { type A, type B }` */
function isTypeOnly(clause: string): boolean {
  if (/^\s*type\b/.test(clause)) return true;
  const braces = /^\s*\{([^}]*)\}\s*$/.exec(clause);
  if (!braces) return false;
  const names = braces[1].split(',').map((n) => n.trim()).filter(Boolean);
  return names.length > 0 && names.every((n) => /^type\s/.test(n));
}

/** 소스에서 import를 뽑는다: import … from, export … from, import '…'(CSS의 @import 포함), import('…'), CSS의 @import url(…) */
export function importsOf(source: string, css = false): ImportRef[] {
  const code = stripComments(source, css);
  const found: ImportRef[] = [];
  for (const m of code.matchAll(/\b(?:import|export)\b([^'"`;]*?)\bfrom\s*['"`]([^'"`]+)['"`]/g))
    found.push({ spec: m[2], typeOnly: isTypeOnly(m[1]) });
  for (const m of code.matchAll(/\bimport\s*['"`]([^'"`]+)['"`]/g)) found.push({ spec: m[1], typeOnly: false });
  for (const m of code.matchAll(/\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g)) found.push({ spec: m[1], typeOnly: false });
  for (const m of code.matchAll(/@import\s+url\(\s*['"]?([^'")\s]+)['"]?\s*\)/g)) found.push({ spec: m[1], typeOnly: false });
  return found;
}

function areaOf(path: string): string {
  const cut = path.indexOf('/');
  return cut === -1 ? ROOT : path.slice(0, cut);
}

/** 확장자(.ts, .tsx)를 뗀 경로 */
const stem = (path: string) => path.replace(/\.(ts|tsx)$/, '');

export type Rule = 'direction' | 'internal' | 'game' | 'contract' | 'registry' | 'unknown';

export interface Violation {
  rule: Rule;
  from: string;
  to: string;
}

/**
 * 다른 폴더에 index.ts로만 보이는 폴더: 도메인과 sync, api, platform.
 * platform은 폰 구현(native/)을 바로 가져오면 브라우저에서도 폰 구현이 돌게 되므로 index로만 쓴다.
 */
const INDEX_ONLY = new Set([...DOMAINS, 'sync', 'api', 'platform']);
/** games/contract.ts를 가져오면 안 되는 아래 단. game-kit은 타입으로 가져온다 (useRunOnce(host)와 결과 창) */
const BELOW_GAMES = new Set(['platform', 'ui']);

/** 경로와 내용의 목록을 받아 기대는 방향을 어긴 import를 모두 돌려준다 */
export function findViolations(sources: Record<string, string>, layers: Record<string, string[]>, legacy: string[]): Violation[] {
  const known = (area: string) => area in layers || legacy.includes(area);
  const isFolder = (name: string) => known(name) || Object.keys(sources).some((p) => p.startsWith(`${name}/`));
  const out: Violation[] = [];

  for (const [from, source] of Object.entries(sources)) {
    const a = areaOf(from);
    if (a === ROOT || legacy.includes(a)) continue;
    if (!(a in layers)) {
      out.push({ rule: 'unknown', from, to: a });
      continue;
    }
    for (const { spec, typeOnly } of importsOf(source, from.endsWith('.css'))) {
      if (!spec.startsWith('.')) continue; // 패키지
      let to = posix.normalize(posix.join(posix.dirname(from), spec));
      if (to.startsWith('..')) continue; // src 밖
      // 폴더를 가져오면 그 폴더의 index다 ('../platform' → platform/index)
      if (!to.includes('/') && isFolder(to)) to = `${to}/index`;
      const b = areaOf(to);
      // src 바로 아래 파일(main.tsx 등)은 맨 위 단이라 아래 단이 가져오지 않는다
      if (b === ROOT) {
        out.push({ rule: 'direction', from, to });
        continue;
      }
      if (legacy.includes(b)) {
        // 옮기지 않은 폴더는 방향 검사에서 빼지만, 게임은 가져오지 않는다 (필요한 것은 host로 받는다)
        if (a === 'games') out.push({ rule: 'direction', from, to });
        continue;
      }
      if (!(b in layers)) continue; // 모르는 폴더 (그 파일에서 잡는다)
      const target = stem(to);

      if (b === 'games') {
        if (target === 'games/contract') {
          if (a !== 'games' && (BELOW_GAMES.has(a) || !typeOnly)) out.push({ rule: 'contract', from, to });
          continue;
        }
        if (target === 'games/index') {
          if (a !== 'app') out.push({ rule: 'registry', from, to });
          continue;
        }
        if (a === 'games') {
          // 게임 폴더(games/<id>/)는 자기 폴더만. 등록 목록(games/index.ts)은 게임 폴더를 가져온다
          const fromGame = from.split('/').length > 2 ? from.split('/')[1] : null;
          const toGame = to.split('/').length > 2 ? to.split('/')[1] : null;
          if (fromGame !== null && toGame !== fromGame) out.push({ rule: 'game', from, to });
          continue;
        }
      }
      if (a === b) continue;
      // platform/types.ts는 타입뿐이라 타입으로는 바로 가져와도 된다: 폰 구현이 딸려 오지 않고,
      // node --test로 확인하는 규칙·저장소가 platform/index.ts(DOM·Capacitor)를 타입 검사에 끌어들이지 않는다
      const typesOnly = target === 'platform/types' && typeOnly;
      // 도메인의 화면(폴더 바로 아래, 대문자로 시작하는 .tsx)은 바로 가져온다: index.ts는 node --test가 읽어 React·CSS를 실을 수 없다.
      // 가져오는 쪽은 화면을 놓는 곳(app, home, 다른 도메인의 화면)뿐이다 (규칙·저장소가 화면 파일을 거쳐 속을 가져가지 않게)
      const isScreen = (path: string) => /^[^/]+\/[A-Z][A-Za-z0-9]*(\.tsx)?$/.test(path);
      const screenHost = a === 'app' || a === 'home' || (DOMAINS.includes(a) && from.endsWith('.tsx') && isScreen(from));
      const screen = screenHost && DOMAINS.includes(b) && isScreen(target) && `${target}.tsx` in sources;
      if (INDEX_ONLY.has(b) && target !== `${b}/index` && !typesOnly && !screen) out.push({ rule: 'internal', from, to });
      if (!layers[a].includes(b)) out.push({ rule: 'direction', from, to });
    }
  }
  return out;
}

function lineCount(source: string): number {
  const n = source.split('\n').length;
  return source.endsWith('\n') ? n - 1 : n;
}

/** 줄 수 상한을 넘는 파일 ("경로: N줄"). 예외 목록과 옮기지 않은 폴더는 뺀다 */
export function oversizedFiles(
  sources: Record<string, string>,
  opts: { max: number; allowed: Record<string, string>; legacy: string[] },
): string[] {
  const out: string[] = [];
  for (const [path, source] of Object.entries(sources)) {
    if (path in opts.allowed || opts.legacy.includes(areaOf(path))) continue;
    const n = lineCount(source);
    if (n > opts.max) out.push(`${path}: ${n}줄`);
  }
  return out;
}

/** 범위 이름은 글자·@·-뿐이라 그대로 잇는다 */
const NATIVE_PACKAGE = new RegExp(`^(${NATIVE_SCOPES.join('|')})/`);

/** platform/native/ 밖에서 폰 부품(NATIVE_SCOPES: @capacitor/*, @capacitor-community/*, @capawesome/*, @aparajita/*)을 가져오는 곳 ("경로 → 패키지") */
export function nativeImporters(sources: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [path, source] of Object.entries(sources)) {
    if (path.startsWith('platform/native/')) continue;
    for (const { spec } of importsOf(source, path.endsWith('.css'))) if (NATIVE_PACKAGE.test(spec)) out.push(`${path} → ${spec}`);
  }
  return out;
}

/** 묶음을 갈아 끼우는 부품. 가져오는 곳은 이 파일 하나다 (스펙 5.11) */
export const LIVE_UPDATE_PACKAGE = '@capawesome/capacitor-live-update';
export const LIVE_UPDATE_FILE = 'platform/native/updater.ts';
/** 부르는 부품 함수 (계획 Task 16). 클라우드 기능(sync, fetchLatestBundle, fetchChannels, setChannel, setConfig)은 없다 */
export const LIVE_UPDATE_ALLOWED = ['getCurrentBundle', 'getBundles', 'downloadBundle', 'setNextBundle', 'reset', 'reload', 'ready', 'deleteBundle', 'addListener'];

/**
 * 부품을 쓰는 곳의 문제 ("경로: 무엇"). 주석은 보지 않는다.
 * - 부품을 가져오는 파일은 LIVE_UPDATE_FILE 하나이고, `import { LiveUpdate } from '…'` 모양으로만 가져온다 (다른 이름·통째로 가져오기 금지)
 * - 그 파일에서 LiveUpdate는 `LiveUpdate.<허용한 함수>`로만 쓴다 (객체를 통째로 넘기면 무엇이든 부를 수 있다)
 * - addListener는 'downloadBundleProgress'만 듣는다
 * - 어디서도 클라우드 기능의 이름을 쓰지 않고, 부품을 다른 길(registerPlugin('LiveUpdate'), Capacitor.Plugins.LiveUpdate)로 얻지 않는다
 */
export function liveUpdateProblems(sources: Record<string, string>): string[] {
  const out: string[] = [];
  const exactImport = /import\s*\{\s*LiveUpdate\s*\}\s*from\s*['"]@capawesome\/capacitor-live-update['"]\s*;?/g;
  for (const [path, source] of Object.entries(sources)) {
    const css = path.endsWith('.css');
    const code = stripComments(source, css);
    for (const m of code.matchAll(/\b(fetchLatestBundle|fetchChannels|setChannel|getChannel|setConfig|resetConfig|isSyncing)\b/g)) out.push(`${path}: ${m[1]}`);
    if (/registerPlugin\s*(<[^>]*>)?\s*\(\s*['"`]LiveUpdate['"`]/.test(code) || /Plugins\s*(\.\s*LiveUpdate\b|\[\s*['"`]LiveUpdate['"`])/.test(code)) out.push(`${path}: 다른 길로 부품을 얻는다`);
    const imports = importsOf(source, css).filter((i) => i.spec === LIVE_UPDATE_PACKAGE);
    if (imports.length === 0) continue;
    if (path !== LIVE_UPDATE_FILE) {
      out.push(`${path}: 부품을 가져온다`);
      continue;
    }
    const exact = [...code.matchAll(exactImport)].length;
    if (exact !== 1 || imports.length !== 1) out.push(`${path}: 가져오는 모양이 import { LiveUpdate }가 아니다`);
    const body = code.replace(exactImport, '');
    for (const m of body.matchAll(/\bLiveUpdate\b(\s*\.\s*([A-Za-z_$][\w$]*))?/g)) {
      const name = m[2];
      if (name === undefined || !LIVE_UPDATE_ALLOWED.includes(name)) out.push(`${path}: LiveUpdate${name === undefined ? ' (함수를 부르지 않고 씀)' : `.${name}`}`);
    }
    for (const m of body.matchAll(/\baddListener\s*\(\s*([^,)]*)/g)) {
      if (!/^['"`]downloadBundleProgress['"`]$/.test(m[1].trim())) out.push(`${path}: addListener(${m[1].trim()})`);
    }
  }
  return out;
}
