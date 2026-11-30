import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, rename, rm, rmdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { getNumber } from '../admin/index.ts';
import { randomToken, sha256File, verifyEd25519 } from '../shared/crypto.ts';
import type { Q, Tx } from '../shared/db/index.ts';
import { RuleError } from '../shared/errors.ts';
import {
  bumpFailReports,
  highestUploadedAbove,
  insertVersion,
  lockRelease,
  maxVersion,
  previousLive,
  readLive,
  readVersion,
  readVersionById,
  setLiveVersion,
  setVersionStatus,
} from './repo.ts';
import { bundleRelPath, bundleUrl, checkMinShellApi, checkNotes, checkSignature, checkVersion, isVersion, keysMatch, manifestText } from './rules.ts';

const noVersion = () => new RuleError(404, 'not_found', '없는 버전이에요');
const nothingToRollback = () => new RuleError(409, 'nothing_to_rollback', '되돌릴 이전 버전이 없어요');

// ── 올리기·내보내기·거두기·되돌리기 ──────────────────────────────────
// 규칙은 서버 v2의 게임마다 버전(`game`의 addVersion·publish·rollback)을 게임 ID만 빼고 옮겼다 (앱 설계 5.9).

/**
 * 앱 묶음 버전을 올린다. 운영자가 VM에 올린 묶음 파일과 서명을 받아:
 *
 * 1. 버전·min_shell_api·서명·메모의 모양을 본다 (경로를 만들기 전에)
 * 2. 공개 키 설정이 없으면 `409 no_public_key`
 * 3. 지금 버전 행을 잠그고, 버전이 지금까지의 가장 큰 버전(거둔 것 포함)보다 크지 않으면 `409 version_not_increasing`
 * 4. 파일을 `bundles/app/`의 임시 이름으로 복사하고, 복사본에서 SHA-256과 크기를 직접 계산한다
 * 5. 그 값으로 만든 `manifestText`의 서명이 맞지 않으면 `409 bad_signature`
 * 6. 내려받기 열쇠를 만들어 'uploaded'로 넣고 임시 파일을 `<버전>.zip`으로 바꿔 단다
 *
 * 복사본을 확인하므로 확인한 내용과 저장한 내용이 같다 (원본이 그사이 바뀌어도). 거절하면 임시 파일을 지우고,
 * 이번에 처음 만든 빈 `bundles/app/` 디렉토리도 지워 그 자리에 아무것도 남기지 않는다.
 *
 * 남을 수 있는 것 하나: 바꿔 단(`rename`) 뒤에 부른 쪽의 트랜잭션이 실패하면(커밋 실패 등) 행 없는 `<버전>.zip`이
 * 남는다. 행이 없으니 내려 주지 않고(`findDownload`가 null), 같은 버전을 다시 올리면 덮어쓴다.
 */
export async function addVersion(
  tx: Tx,
  input: { version: number; filePath: string; signature: string; minShellApi: number; notes?: string },
  env: { dataDir: string; publicKey: string | null },
): Promise<{ version: number; sha256: string; sizeBytes: number }> {
  const version = checkVersion(input.version);
  const minShellApi = checkMinShellApi(input.minShellApi);
  const signature = checkSignature(input.signature);
  const notes = checkNotes(input.notes);
  const publicKey = env.publicKey;
  if (!publicKey) throw new RuleError(409, 'no_public_key', '서버에 묶음 서명 공개 키(BUNDLE_PUBLIC_KEY)가 없어요');

  await lockRelease(tx);
  const max = await maxVersion(tx);
  if (version <= max) throw new RuleError(409, 'version_not_increasing', `버전은 지금까지의 가장 큰 버전(${max})보다 커야 해요`);

  try {
    if (!(await stat(input.filePath)).isFile()) throw new Error('not a file');
  } catch {
    throw new RuleError(400, 'bundle_not_found', '묶음 파일을 찾을 수 없어요');
  }

  const bundlePath = bundleRelPath(version);
  const target = join(env.dataDir, bundlePath);
  await mkdir(dirname(target), { recursive: true });
  const temp = join(dirname(target), `.upload-${randomBytes(8).toString('hex')}`);
  let ok = false;
  try {
    await copyFile(input.filePath, temp);
    const { hex: sha256, size: sizeBytes } = await sha256File(temp);
    if (!verifyEd25519(publicKey, manifestText({ version, sha256, sizeBytes, minShellApi }), signature)) {
      throw new RuleError(409, 'bad_signature', '묶음 서명이 맞지 않아요 (파일, 버전, min_shell_api, 키를 확인해 주세요)');
    }
    await insertVersion(tx, { version, bundlePath, sizeBytes, sha256, signature, minShellApi, notes, downloadKey: randomToken() });
    await rename(temp, target);
    ok = true;
    return { version, sha256, sizeBytes };
  } finally {
    await rm(temp, { force: true });
    // 거절했으면 빈 디렉토리를 지운다. 다른 버전의 묶음이 있으면 비어 있지 않아 지워지지 않는다
    if (!ok) await rmdir(dirname(target)).catch(() => {});
  }
}

/**
 * 버전을 내보낸다: 그 버전을 'live'로(처음 내보낼 때만 `published_at`을 적는다), 지금 버전을 그 버전으로 (한 트랜잭션).
 * 거둔 버전은 다시 내보내지 않는다(`409 version_withdrawn`). 이미 지금 버전이면 `409 already_live`.
 */
export async function publish(tx: Tx, version: number): Promise<void> {
  const v = checkVersion(version);
  const release = await lockRelease(tx);
  const row = await readVersion(tx, v);
  if (!row) throw noVersion();
  if (row.status === 'withdrawn') throw new RuleError(409, 'version_withdrawn', '거둔 버전은 다시 내보낼 수 없어요. 새 버전으로 올려 주세요');
  if (release.liveVersionId === row.id) throw new RuleError(409, 'already_live', '이미 지금 버전이에요');
  // 앞서 내보낸(live) 버전을 다시 지금 버전으로 할 때는 처음 내보낸 시각을 그대로 둔다
  if (row.status !== 'live') await setVersionStatus(tx, row.id, 'live', true);
  await setLiveVersion(tx, row.id);
}

/**
 * 올리기만 한 버전을 거둔다 ('uploaded' → 'withdrawn'). 테스터도 더는 받지 않는다.
 * 내보낸(live) 버전은 `409 version_live` (내보낸 것을 거두는 길은 `rollback`이다), 이미 거뒀으면 `409 version_withdrawn`.
 */
export async function withdraw(tx: Tx, version: number): Promise<void> {
  const v = checkVersion(version);
  await lockRelease(tx);
  const row = await readVersion(tx, v);
  if (!row) throw noVersion();
  if (row.status === 'live') throw new RuleError(409, 'version_live', '내보낸 버전은 거둘 수 없어요. 되돌리려면 app rollback을 써 주세요');
  if (row.status === 'withdrawn') throw new RuleError(409, 'version_withdrawn', '이미 거둔 버전이에요');
  await setVersionStatus(tx, row.id, 'withdrawn', false);
}

/**
 * 되돌린다: 지금 버전을 'withdrawn'으로 바꾸고 지금 버전을 `toVersion`으로 옮긴다 (한 트랜잭션).
 * `toVersion`이 없으면 지금보다 낮은 live 버전 가운데 가장 높은 것이다. 갈 곳이 없으면 `409 nothing_to_rollback`.
 * `toVersion`은 내보낸 적 있는 live 버전이어야 한다 (`409 version_not_live`).
 */
export async function rollback(tx: Tx, toVersion?: number): Promise<{ from: number; to: number }> {
  const to = toVersion === undefined ? undefined : checkVersion(toVersion);
  const release = await lockRelease(tx);
  if (release.liveVersionId === null) throw nothingToRollback();
  const current = await readVersionById(tx, release.liveVersionId);
  if (!current) throw nothingToRollback();

  let target;
  if (to === undefined) {
    target = await previousLive(tx, current.version);
    if (!target) throw nothingToRollback();
  } else {
    target = await readVersion(tx, to);
    if (!target) throw noVersion();
    if (target.id === current.id) throw nothingToRollback();
    if (target.status !== 'live') throw new RuleError(409, 'version_not_live', '내보낸 적 있는 live 버전으로만 되돌릴 수 있어요');
  }
  await setVersionStatus(tx, current.id, 'withdrawn', false);
  await setLiveVersion(tx, target.id);
  return { from: current.version, to: target.version };
}

// ── 앱이 묻는 것 ──────────────────────────────────────────────

export type Release =
  | { version: null; minSupportedShellApi: number }
  | {
      version: number;
      sizeBytes: number;
      sha256: string;
      signature: string;
      minShellApi: number;
      url: string;
      channel: 'live' | 'test';
      minSupportedShellApi: number;
    };

/**
 * 앱이 받을 묶음 (`GET /v2/app/release`, 앱 설계 5.2·5.9).
 * 테스터이고 지금 버전보다 높은 'uploaded' 버전이 있으면 그 가운데 가장 높은 것을 `channel: 'test'`와 열쇠가 붙은 주소로 준다.
 * 아니면 지금 버전을 `channel: 'live'`로 준다. 지금 버전보다 낮은 'uploaded'와 거둔 버전은 누구에게도 주지 않는다.
 */
export async function release(q: Q, opts: { tester: boolean }): Promise<Release> {
  const minSupportedShellApi = await getNumber(q, 'min_supported_shell_api');
  const live = await readLive(q);
  const test = opts.tester ? await highestUploadedAbove(q, live?.version ?? 0) : null;
  const row = test ?? live;
  if (!row) return { version: null, minSupportedShellApi };
  return {
    version: row.version,
    sizeBytes: row.sizeBytes,
    sha256: row.sha256,
    signature: row.signature,
    minShellApi: row.minShellApi,
    url: test ? bundleUrl(row.version, row.downloadKey) : bundleUrl(row.version),
    channel: test ? 'test' : 'live',
    minSupportedShellApi,
  };
}

/** 앱이 "이 버전이 실패했다"고 알려 온 것을 센다. 없는 버전이면 아무것도 하지 않는다. 누가 보냈는지는 받지도 남기지도 않는다 */
export async function reportFailure(q: Q, version: number): Promise<void> {
  if (!isVersion(version)) return;
  await bumpFailReports(q, version);
}

/**
 * 내려받을 수 있는 묶음의 경로 (dataDir 기준). 내보낸(live) 버전은 누구나 받고 `shared: true`(오래 캐시해도 된다),
 * 'uploaded'이고 열쇠가 맞으면 `shared: false`(캐시하지 않는다). 거둔 버전, 없는 버전, 틀린 열쇠는 null.
 */
export async function findDownload(q: Q, version: number, key: string | null): Promise<{ path: string; shared: boolean } | null> {
  if (!isVersion(version)) return null;
  const row = await readVersion(q, version);
  if (!row) return null;
  if (row.status === 'live') return { path: row.bundlePath, shared: true };
  if (row.status === 'uploaded' && keysMatch(row.downloadKey, key)) return { path: row.bundlePath, shared: false };
  return null;
}
