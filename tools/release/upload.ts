import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 만든 묶음을 서버에 올리고 이 컴퓨터에 기록을 남긴다 (스펙 5.3). 기록(`release/<버전>.json`)은 먼저 `uploaded: false`로 쓰고,
 * 서버가 `app add-version`을 받아들인 뒤에야 `uploaded: true`로 고쳐 쓴다. 중간에 실패하거나 확인 질문에 아니오로 답하면
 * 서버에는 등록되지 않았다고 기록이 말한다. `--dry-run`의 기록은 `<버전>.dry-run.json`이라 버전 번호를 쓰지 않는다.
 */

/** 서버에 닿는 길 하나 (로컬 docker compose, 운영 admin.sh, --dry-run의 보여 주기) */
export interface Target {
  label: string;
  /** 서버의 `node src/cli.ts <args>`를 부른다. 실패하면 던진다 */
  cli(args: string[]): void;
  /** 읽기만 하는 명령의 출력 */
  read(args: string[]): string;
  /** 묶음 파일을 서버 컨테이너의 /tmp/upload/<이름>으로 올리고 그 경로를 준다 */
  upload(file: string): string;
}

export interface ReleaseInfo {
  version: number;
  sha256: string;
  sizeBytes: number;
  minShellApi: number;
  signature: string;
  notes: string | null;
  publicKey: string | null;
  [key: string]: unknown;
}

export function recordName(version: number, dryRun: boolean): string {
  return dryRun ? `${version}.dry-run.json` : `${version}.json`;
}

function write(dir: string, name: string, record: Record<string, unknown>): void {
  writeFileSync(join(dir, name), JSON.stringify(record, null, 2) + '\n');
}

export function uploadRelease(t: Target, opts: { dir: string; zip: string; info: ReleaseInfo; dryRun: boolean; reason: string; yes: boolean }): void {
  const { dir, zip, info, dryRun } = opts;
  const name = recordName(info.version, dryRun);
  const record = { ...info, builtAt: new Date().toISOString(), uploaded: false };
  write(dir, name, record);
  const notes = info.notes ? ['--notes', info.notes] : [];
  const add = (remotePath: string) => [
    'app', 'add-version', String(info.version), '--file', remotePath, '--signature', info.signature, '--min-shell-api', String(info.minShellApi), ...notes, '--reason', opts.reason, ...(opts.yes ? ['--yes'] : []),
  ];
  if (dryRun) {
    // 보여 주기만 한다 (dryTarget은 아무것도 실행하지 않는다)
    t.cli(add(t.upload(zip)));
    return;
  }
  try {
    t.cli(add(t.upload(zip)));
  } catch (err) {
    throw new Error(`서버에 등록되지 않았어요 (${err instanceof Error ? err.message : '알 수 없는 오류'}). 다시 올려요 (번호는 서버 목록으로 다시 정해요)`);
  }
  write(dir, name, { ...record, uploaded: true, uploadedTo: t.label, uploadedAt: new Date().toISOString() });
}

/**
 * 이 컴퓨터에서 서버에 등록한 묶음(release/<버전>.json의 uploaded가 true) 가운데 가장 큰 버전.
 * 등록되지 못한 기록(uploaded:false)과 --dry-run 기록은 세지 않는다: 그 번호는 서버에 없으니 다시 써도 된다
 */
export function latestHere(dir: string): number | null {
  if (!existsSync(dir)) return null;
  const versions: number[] = [];
  for (const name of readdirSync(dir)) {
    const v = /^([1-9][0-9]{7})\.json$/.exec(name)?.[1];
    if (v === undefined) continue;
    try {
      if ((JSON.parse(readFileSync(join(dir, name), 'utf8')) as { uploaded?: unknown }).uploaded === true) versions.push(Number(v));
    } catch {
      // 깨진 기록은 세지 않는다
    }
  }
  return versions.length ? Math.max(...versions) : null;
}
