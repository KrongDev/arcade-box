/**
 * 묶음 도구 (스펙 5.3). 운영자가 자기 맥에서 돌린다. `package.json`의 scripts가 부른다:
 *
 *   npm run release:keygen [-- --dev]                  서명 키 쌍을 만든다 (한 번만). 공개 키만 보여 준다
 *   npm run release -- --notes "<메모>" [--local] [--dry-run] [--yes]
 *                                                       테스트 → 빌드 → zip → SHA-256 → 서명 → 올림 (테스터만 받는다)
 *   npm run release:publish -- <버전> [--reason …]      모두에게 내보낸다
 *   npm run release:withdraw -- <버전> [--reason …]     올리기만 한 버전을 거둔다
 *   npm run release:rollback [-- --to <버전>]           지금 버전을 거두고 직전에 내보낸 버전으로 되돌린다
 *   npm run release:status                              서버의 버전 목록과 실패 보고 수
 *   npm run build:android                               (store-check) 스토어용 앱의 공개 키가 운영 키인지 먼저 본다
 *   npm run build:android:rehearsal                     (rehearsal-build) 로컬 서버·개발용 키로 확인용 앱의 웹을 만든다
 *
 * 서버에 닿는 명령은 `server/scripts/admin.sh`(SSH)를 부른다. `--local`이면 로컬 개발 서버
 * (`server`의 docker compose, 프로젝트 이름은 COMPOSE_PROJECT_NAME)에서 `node src/cli.ts`를 부른다.
 * `--dry-run`이면 서버에 닿지 않고 무엇을 할지만 보여 준다. 바꾸는 명령은 서버의 명령줄 도구가 무엇을 할지 보여 주고
 * 확인(y/N)을 받는다 (터미널이 아니면 --yes가 있어야 한다).
 *
 * 개인 키의 내용은 화면·로그·오류 글에 내지 않는다. 키 파일이 저장소 안이거나 권한이 느슨하면 멈춘다.
 */
import { spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { assertBundleVersion, checkZip, nextVersion, zipDir } from './build.ts';
import { assertKeyFileSafe, assertStoreBuildKey, rawPublicKey } from './guard.ts';
import { generateKey } from './keygen.ts';
import { localSettings, readSavedLocal, rehearsalEnv, saveLocal, type LocalSettings } from './local.ts';
import { ADMIN_SH, DEV_KEY_PATH, keyPath, RELEASE_DIR, REPO_ROOT, SERVER_DIR } from './paths.ts';
import { publicKeyBase64, signManifest } from './sign.ts';

const env = process.env;

function out(line: string): void {
  console.log(line);
}

class UsageError extends Error {}

function appConfig(): { bundlePublicKey: string; minShellApi: number } {
  const file = JSON.parse(readFileSync(join(REPO_ROOT, 'app.config.json'), 'utf8')) as { bundlePublicKey?: unknown; minShellApi?: unknown };
  if (typeof file.bundlePublicKey !== 'string' || typeof file.minShellApi !== 'number') throw new Error('app.config.json의 모양이 틀렸어요');
  return { bundlePublicKey: file.bundlePublicKey, minShellApi: file.minShellApi };
}

/** 서명에 쓸 개인 키를 읽는다 (안전한지 먼저 본다). 내용은 돌려주기만 하고 어디에도 쓰지 않는다 */
function readKey(local: boolean): { pem: string; publicKey: string; path: string } {
  const path = keyPath(env, local);
  assertKeyFileSafe(path, REPO_ROOT);
  const pem = readFileSync(path, 'utf8');
  return { pem, publicKey: publicKeyBase64(pem), path };
}

/**
 * 개발용으로 알려진 공개 키들: 마지막 확인용 빌드에 넣은 키(release/local.json)와 개발용 키 파일의 공개 키.
 * 개발용 키 파일은 ARCADE_DEV_BUNDLE_KEY(없으면 기본 자리)이고, 없으면 건너뛴다.
 */
function knownDevKeys(): string[] {
  const keys: string[] = [];
  const saved = readSavedLocal();
  if (saved) keys.push(saved.publicKey);
  const devPath = env.ARCADE_DEV_BUNDLE_KEY || DEV_KEY_PATH;
  if (existsSync(devPath)) {
    assertKeyFileSafe(devPath, REPO_ROOT);
    keys.push(publicKeyBase64(readFileSync(devPath, 'utf8')));
  }
  return keys;
}

function assertStoreKey(publicKey: string): void {
  const devKeys = knownDevKeys();
  if (devKeys.length === 0) assertStoreBuildKey(publicKey, null);
  for (const dev of devKeys) assertStoreBuildKey(publicKey, dev);
}

function sameKey(a: string, b: string): boolean {
  const x = rawPublicKey(a);
  const y = rawPublicKey(b);
  return x !== null && y !== null && x.equals(y);
}

function run(cmd: string, args: string[], opts: SpawnSyncOptions = {}): void {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.error) throw new Error(`${cmd}을 실행하지 못했어요: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} ${args[0] ?? ''}이(가) 실패했어요 (종료 코드 ${r.status})`);
}

function capture(cmd: string, args: string[], opts: SpawnSyncOptions = {}): string {
  const r = spawnSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
  if (r.error) throw new Error(`${cmd}을 실행하지 못했어요: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}이(가) 실패했어요: ${String(r.stderr).trim().split('\n').pop() ?? ''}`);
  return String(r.stdout);
}

/** 출력은 실패했을 때만 (끝 40줄) 보여 준다. 테스트 출력이 길어서 */
function quiet(cmd: string, args: string[]): void {
  const r = spawnSync(cmd, args, { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  if (r.status === 0) {
    const summary = /ℹ pass (\d+)[\s\S]*?ℹ fail (\d+)/.exec(String(r.stdout));
    if (summary) out(`  통과 ${summary[1]} · 실패 ${summary[2]}`);
    return;
  }
  console.error(`${String(r.stdout)}\n${String(r.stderr)}`.trim().split('\n').slice(-40).join('\n'));
  throw new Error(`${cmd} ${args.join(' ')}이(가) 실패했어요. 고친 뒤 다시 올려요`);
}

/** 보여 주기용: 빈칸이나 특수 문자가 든 인자는 작은따옴표로 감싼다 */
function shown(args: string[]): string {
  return args.map((a) => (/^[A-Za-z0-9_./:=@%+-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)).join(' ');
}

// ── 서버에 닿는 길 ────────────────────────────────────────────────

interface Target {
  /** 서버의 `node src/cli.ts <args>`를 부른다. 확인 질문에 답할 수 있게 터미널이면 tty를 붙인다 */
  cli(args: string[]): void;
  /** 읽기만 하는 명령의 출력 */
  read(args: string[]): string;
  /** 묶음 파일을 서버 컨테이너의 /tmp/upload/<이름>으로 올리고 그 경로를 준다 */
  upload(file: string): string;
  label: string;
}

const interactive = () => Boolean(process.stdin.isTTY && process.stdout.isTTY);
/**
 * 확인 질문(y/N)에 쓰는 표준 입력: 터미널이면 그대로 넘기고, 아니면 닫는다.
 * 닫힌 입력에는 서버의 명령줄 도구가 "아니오"로 답한다 (그래서 터미널이 아니면 --yes가 있어야 바뀐다). 열린 파이프를 넘기면 답을 기다리며 멈춘다.
 */
const confirmStdio = (): SpawnSyncOptions['stdio'] => [interactive() ? 'inherit' : 'ignore', 'inherit', 'inherit'];
const actor = () => env.ADMIN_ACTOR || userInfo().username;

/** 로컬 개발 서버: server 폴더의 docker compose (프로젝트 이름은 COMPOSE_PROJECT_NAME을 따른다) */
function localTarget(): Target {
  const compose = ['compose', '-f', 'docker-compose.dev.yml'];
  const project = env.COMPOSE_PROJECT_NAME ? ` (프로젝트 ${env.COMPOSE_PROJECT_NAME})` : '';
  return {
    label: `로컬 서버${project}`,
    cli(args) {
      const tty = interactive() ? [] : ['-T'];
      run('docker', [...compose, 'exec', ...tty, '-e', `ADMIN_ACTOR=${actor()}`, 'server', 'node', 'src/cli.ts', ...args], { cwd: SERVER_DIR, stdio: confirmStdio() });
    },
    read(args) {
      return capture('docker', [...compose, 'exec', '-T', 'server', 'node', 'src/cli.ts', ...args], { cwd: SERVER_DIR });
    },
    upload(file) {
      const name = file.split('/').pop() as string;
      const stdinFd = openSync(file, 'r');
      const r = spawnSync('docker', [...compose, 'exec', '-T', 'server', 'sh', '-c', `umask 077; mkdir -p /tmp/upload && cat > /tmp/upload/${name}`], {
        cwd: SERVER_DIR,
        stdio: [stdinFd, 'inherit', 'inherit'],
      });
      closeSync(stdinFd);
      if (r.status !== 0) throw new Error('로컬 서버에 묶음을 올리지 못했어요');
      return `/tmp/upload/${name}`;
    },
  };
}


/** 운영 서버: server/scripts/admin.sh (SSH. 접속 정보는 그 파일이 읽는 환경 변수) */
function remoteTarget(): Target {
  return {
    label: '운영 서버 (admin.sh)',
    cli(args) {
      run(ADMIN_SH, args, { stdio: confirmStdio() });
    },
    read(args) {
      return capture(ADMIN_SH, args);
    },
    upload(file) {
      run(ADMIN_SH, ['upload', file]);
      return `/tmp/upload/${file.split('/').pop() as string}`;
    },
  };
}

/** --dry-run: 서버에 닿지 않고 무엇을 할지만 보여 준다 */
function dryTarget(real: 'local' | 'remote'): Target {
  const prefix = real === 'local' ? `(cd server && docker compose -f docker-compose.dev.yml exec server node src/cli.ts` : `server/scripts/admin.sh`;
  const close = real === 'local' ? ')' : '';
  return {
    label: `${real === 'local' ? '로컬 서버' : '운영 서버'} — 실행하지 않고 보여 주기만 해요 (--dry-run)`,
    cli(args) {
      out(`  할 일: ${prefix} ${shown(args)}${close}`);
    },
    read() {
      return '';
    },
    upload(file) {
      const name = file.split('/').pop() as string;
      out(real === 'local' ? `  할 일: 로컬 서버 컨테이너의 /tmp/upload/${name}로 복사` : `  할 일: server/scripts/admin.sh upload ${relative(REPO_ROOT, file)}`);
      return `/tmp/upload/${name}`;
    },
  };
}

// ── 명령 ──────────────────────────────────────────────────────────

const { values: flags, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    local: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    yes: { type: 'boolean', default: false },
    dev: { type: 'boolean', default: false },
    notes: { type: 'string' },
    reason: { type: 'string' },
    to: { type: 'string' },
  },
});
const [command, ...rest] = positionals;
const local = flags.local;
const dryRun = flags['dry-run'];

function target(): Target {
  if (dryRun) return dryTarget(local ? 'local' : 'remote');
  return local ? localTarget() : remoteTarget();
}

const yes = (): string[] => (flags.yes ? ['--yes'] : []);
const reason = (fallback: string) => ['--reason', flags.reason || fallback];

function versionArg(): string {
  if (rest.length !== 1 || !/^[1-9][0-9]{7}$/.test(rest[0])) throw new UsageError('버전(8자리 숫자, 예: 26112801)을 하나 적어 주세요');
  return rest[0];
}

/** 서버 `app list`의 버전 줄(`26112801  live  …`)에서 가장 큰 버전 */
function latestOnServer(t: Target): number | null {
  const versions = t
    .read(['app', 'list'])
    .split('\n')
    .map((line) => /^([1-9][0-9]{0,9})\s/.exec(line)?.[1])
    .filter((v): v is string => v !== undefined)
    .map(Number);
  return versions.length ? Math.max(...versions) : null;
}

/** 이 컴퓨터에서 만든 묶음(release/<버전>.json) 가운데 가장 큰 버전 */
function latestHere(): number | null {
  if (!existsSync(RELEASE_DIR)) return null;
  const versions = readdirSync(RELEASE_DIR)
    .map((name) => /^([1-9][0-9]{7})\.json$/.exec(name)?.[1])
    .filter((v): v is string => v !== undefined)
    .map(Number);
  return versions.length ? Math.max(...versions) : null;
}

function keygen(): void {
  const path = keyPath(env, flags.dev);
  const { publicKey } = generateKey(path, REPO_ROOT);
  out(`${flags.dev ? '개발용' : '운영'} 서명 키를 만들었어요: ${path} (권한 600, 내용은 보여 주지 않아요)`);
  out(`공개 키: ${publicKey}`);
  out(
    flags.dev
      ? '로컬 서버의 BUNDLE_PUBLIC_KEY에 이 공개 키를 넣어요. 확인용 앱은 npm run build:android:rehearsal로 만들어요'
      : 'app.config.json의 bundlePublicKey와 운영 서버의 BUNDLE_PUBLIC_KEY에 이 공개 키를 넣어요',
  );
}

/** vite build를 그 묶음 버전·설정으로 돌린다 */
function viteBuild(outDir: string, buildEnv: Record<string, string>, mode: 'production' | 'rehearsal'): void {
  run('npx', ['vite', 'build', '--mode', mode, '--outDir', outDir, '--emptyOutDir', '--logLevel', 'warn'], { cwd: REPO_ROOT, env: { ...env, ...buildEnv } });
}

async function release(): Promise<void> {
  if (rest.length > 0) throw new UsageError('release는 버전을 받지 않아요 (버전은 오늘 날짜로 정해요)');
  const cfg = appConfig();
  const key = readKey(local);
  out(`서명 키: ${key.path} (${local ? '개발용' : '운영'})`);

  // 묶음에 넣을 설정. 묶음 안의 공개 키가 다음 묶음을 확인하므로, 서명하는 키의 공개 키와 같아야 한다
  const problems: string[] = [];
  let settings: LocalSettings | null = null;
  if (local) {
    const saved = readSavedLocal();
    settings = localSettings(env, saved);
    if (saved && !sameKey(saved.publicKey, key.publicKey)) {
      problems.push('확인용 앱(release/local.json)에 넣은 공개 키와 지금 서명 키가 달라요. 앱이 이 묶음을 받지 않아요 (ARCADE_BUNDLE_KEY를 확인해 주세요)');
    }
    out(`설정: 서버 ${settings.apiBase} · 개발용 로그인 ${settings.devLogin ? '켬' : '끔'} · 공개 키 ${key.publicKey}`);
  } else {
    try {
      assertStoreKey(cfg.bundlePublicKey);
      if (!sameKey(cfg.bundlePublicKey, key.publicKey)) {
        problems.push('app.config.json의 bundlePublicKey가 서명 키의 공개 키와 달라요. 이 묶음을 받은 앱은 다음 묶음을 확인하지 못해요');
      }
    } catch (err) {
      problems.push((err as Error).message);
    }
  }
  if (problems.length > 0) {
    if (!dryRun) throw new Error(problems.join('\n'));
    for (const p of problems) out(`멈출 까닭 (--dry-run이라 계속 보여 줘요): ${p}`);
  }

  const t = target();
  out(`올릴 곳: ${t.label}`);
  const latestServer = dryRun ? null : latestOnServer(t);
  const latest = Math.max(latestServer ?? 0, latestHere() ?? 0) || null;
  const version = nextVersion(new Date(), latest);
  out(`버전: ${version} (서버의 가장 큰 버전 ${dryRun ? '— 묻지 않음' : (latestServer ?? '없음')}, 이 컴퓨터의 가장 큰 버전 ${latestHere() ?? '없음'})`);

  out('1/5 테스트와 타입 검사');
  quiet('npm', ['test', '--silent']);
  quiet('npx', ['tsc', '-b']);

  out('2/5 빌드');
  mkdirSync(RELEASE_DIR, { recursive: true });
  const buildDir = join(RELEASE_DIR, `build-${version}`);
  const zip = join(RELEASE_DIR, `${version}.zip`);
  try {
    if (settings) viteBuild(buildDir, rehearsalEnv(settings, key.publicKey, version), 'rehearsal');
    else viteBuild(buildDir, { ARCADE_BUNDLE_VERSION: String(version) }, 'production');
    assertBundleVersion(buildDir, version);

    out('3/5 zip과 확인 (unzip -t, 맨 위 index.html, 30MB 이하)');
    await zipDir(buildDir, zip);
    await checkZip(zip);
  } finally {
    // 빌드 폴더는 zip으로 묶은 뒤 지운다 (zip이 남는다)
    rmSync(buildDir, { recursive: true, force: true });
  }
  const bytes = readFileSync(zip);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const sizeBytes = bytes.length;

  out('4/5 서명');
  const manifest = { version, sha256, sizeBytes, minShellApi: cfg.minShellApi };
  const signature = signManifest(key.pem, manifest);
  const info = {
    ...manifest,
    signature,
    notes: flags.notes ?? null,
    target: settings ? 'local' : 'store',
    ...(settings ? { apiBase: settings.apiBase, devLogin: settings.devLogin } : {}),
    publicKey: key.publicKey,
    builtAt: new Date().toISOString(),
    // --dry-run으로 만든 것은 서버에 올리지 않았다 (버전 번호는 그래도 쓴 것으로 본다)
    uploaded: !dryRun,
  };
  writeFileSync(join(RELEASE_DIR, `${version}.json`), JSON.stringify(info, null, 2) + '\n');
  out(`  ${relative(REPO_ROOT, zip)} · ${sizeBytes}바이트 · sha256 ${sha256}`);
  out(`  ${relative(REPO_ROOT, join(RELEASE_DIR, `${version}.json`))}`);

  out(`5/5 올리기 (${t.label})`);
  const remotePath = t.upload(zip);
  const notes = flags.notes ? ['--notes', flags.notes] : [];
  t.cli(['app', 'add-version', String(version), '--file', remotePath, '--signature', signature, '--min-shell-api', String(cfg.minShellApi), ...notes, ...reason(flags.notes || `묶음 ${version}`), ...yes()]);
  if (dryRun) out(`올리지 않았어요 (--dry-run). 만든 파일: ${relative(REPO_ROOT, zip)}`);
  else out(`올렸어요: ${version} (테스터만 받아요). 확인한 뒤 npm run release:publish -- ${version}${local ? ' --local' : ''}`);
}

/** 확인용 앱(debug·rehearsal)의 웹: 로컬 서버 주소와 개발용 공개 키로 dist를 만들고 android에 넣는다 */
function rehearsalBuild(): void {
  const key = readKey(true);
  const saved = readSavedLocal();
  const settings = localSettings(env, saved);
  const version = env.ARCADE_BUNDLE_VERSION ? Number(env.ARCADE_BUNDLE_VERSION) : null;
  out(`확인용 웹 빌드: 서버 ${settings.apiBase} · 개발용 로그인 ${settings.devLogin ? '켬' : '끔'} · 공개 키 ${key.publicKey} · 묶음 버전 ${version ?? 0}`);
  viteBuild(join(REPO_ROOT, 'dist'), rehearsalEnv(settings, key.publicKey, version), 'rehearsal');
  saveLocal({ ...settings, publicKey: key.publicKey });
  out('release/local.json에 설정을 적었어요 (npm run release -- --local이 같은 설정으로 빌드해요)');
  run('npx', ['cap', 'sync', 'android'], { cwd: REPO_ROOT });
}

/** 스토어용 앱을 만들기 전: 공개 키가 비었거나 개발용이면 멈춘다 */
function storeCheck(): void {
  assertStoreKey(appConfig().bundlePublicKey);
  const version = env.ARCADE_BUNDLE_VERSION;
  out(`스토어용 앱의 공개 키를 확인했어요${version ? ` · 묶음 버전 ${version}` : ' · 묶음 버전을 넣으려면 ARCADE_BUNDLE_VERSION을 정해요'}`);
}

async function main(): Promise<void> {
  switch (command) {
    case 'keygen':
      return keygen();
    case 'release':
      return release();
    case 'publish':
      return target().cli(['app', 'publish', versionArg(), ...reason(`묶음 도구: ${versionArg()} 내보내기`), ...yes()]);
    case 'withdraw':
      return target().cli(['app', 'withdraw', versionArg(), ...reason(`묶음 도구: ${versionArg()} 거두기`), ...yes()]);
    case 'rollback': {
      if (rest.length > 0) throw new UsageError('rollback은 버전 대신 --to <버전>을 받아요');
      const to = flags.to ? ['--to', flags.to] : [];
      return target().cli(['app', 'rollback', ...to, ...reason('묶음 도구: 되돌리기'), ...yes()]);
    }
    case 'status':
      return target().cli(['app', 'list']);
    case 'rehearsal-build':
      return rehearsalBuild();
    case 'store-check':
      return storeCheck();
    default:
      throw new UsageError('명령: keygen | release | publish <버전> | withdraw <버전> | rollback | status | rehearsal-build | store-check');
  }
}

try {
  await main();
} catch (err) {
  // 우리가 만든 글만 보여 준다 (스택과 키 내용은 보이지 않는다)
  console.error(`묶음 도구: ${err instanceof Error ? err.message : '알 수 없는 오류'}`);
  process.exitCode = err instanceof UsageError ? 2 : 1;
}
