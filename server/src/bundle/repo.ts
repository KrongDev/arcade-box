import { and, asc, desc, eq, gt, lt, sql } from 'drizzle-orm';
import type { Q, Tx } from '../shared/db/index.ts';
import { INT_MAX, type VersionStatus } from './rules.ts';
import { appRelease, appVersions } from './schema.ts';

export interface VersionRow {
  id: number;
  version: number;
  status: VersionStatus;
  bundlePath: string;
  sizeBytes: number;
  sha256: string;
  signature: string;
  minShellApi: number;
  downloadKey: string;
}

const versionColumns = {
  id: appVersions.id,
  version: appVersions.version,
  status: appVersions.status,
  bundlePath: appVersions.bundlePath,
  sizeBytes: appVersions.sizeBytes,
  sha256: appVersions.sha256,
  signature: appVersions.signature,
  minShellApi: appVersions.minShellApi,
  downloadKey: appVersions.downloadKey,
};

/**
 * 지금 버전 행을 잠그고 지금 버전의 행 번호를 준다 (내보낸 적이 없으면 null). 올리기·내보내기·거두기·되돌리기가 한 번에 하나씩 돈다.
 * 행이 없으면 먼저 만든다: 같은 순간에 둘이 만들려 하면 하나는 유일 제약에서 앞의 것이 끝나기를 기다렸다가 아무것도 하지 않는다.
 */
export async function lockRelease(tx: Tx): Promise<{ liveVersionId: number | null }> {
  await tx.insert(appRelease).values({ id: 1 }).onConflictDoNothing();
  const [row] = await tx.select({ liveVersionId: appRelease.liveVersionId }).from(appRelease).where(eq(appRelease.id, 1)).for('update');
  return { liveVersionId: row?.liveVersionId ?? null };
}

export async function setLiveVersion(tx: Tx, liveVersionId: number): Promise<void> {
  await tx.update(appRelease).set({ liveVersionId, updatedAt: sql`now()` }).where(eq(appRelease.id, 1));
}

/** 지금 버전 (잠그지 않고 읽는다). 내보낸 적이 없으면 null */
export async function readLive(q: Q): Promise<VersionRow | null> {
  const [row] = await q.select(versionColumns).from(appRelease).innerJoin(appVersions, eq(appVersions.id, appRelease.liveVersionId)).where(eq(appRelease.id, 1));
  return row ?? null;
}

export async function readVersion(q: Q, version: number): Promise<VersionRow | null> {
  const [row] = await q.select(versionColumns).from(appVersions).where(eq(appVersions.version, version));
  return row ?? null;
}

export async function readVersionById(q: Q, id: number): Promise<VersionRow | null> {
  const [row] = await q.select(versionColumns).from(appVersions).where(eq(appVersions.id, id));
  return row ?? null;
}

/** 가장 큰 버전 번호 (거둔 것 포함). 버전이 없으면 0 */
export async function maxVersion(q: Q): Promise<number> {
  const [row] = await q.select({ max: sql<number | null>`max(${appVersions.version})` }).from(appVersions);
  return row?.max === null || row?.max === undefined ? 0 : Number(row.max);
}

/** `below`보다 낮은 live 버전 가운데 가장 높은 것 */
export async function previousLive(q: Q, below: number): Promise<VersionRow | null> {
  const [row] = await q
    .select(versionColumns)
    .from(appVersions)
    .where(and(eq(appVersions.status, 'live'), lt(appVersions.version, below)))
    .orderBy(desc(appVersions.version))
    .limit(1);
  return row ?? null;
}

/** `above`보다 높은 uploaded 버전 가운데 가장 높은 것 (테스터에게 줄 것) */
export async function highestUploadedAbove(q: Q, above: number): Promise<VersionRow | null> {
  const [row] = await q
    .select(versionColumns)
    .from(appVersions)
    .where(and(eq(appVersions.status, 'uploaded'), gt(appVersions.version, above)))
    .orderBy(desc(appVersions.version))
    .limit(1);
  return row ?? null;
}

export async function insertVersion(
  tx: Tx,
  row: { version: number; bundlePath: string; sizeBytes: number; sha256: string; signature: string; minShellApi: number; notes: string | null; downloadKey: string },
): Promise<void> {
  await tx.insert(appVersions).values({ ...row, status: 'uploaded' });
}

export async function setVersionStatus(tx: Tx, id: number, status: VersionStatus, published: boolean): Promise<void> {
  await tx
    .update(appVersions)
    .set({ status, ...(published ? { publishedAt: sql`now()` } : {}) })
    .where(eq(appVersions.id, id));
}

/** 그 버전의 실패 보고 수를 1 올린다 (integer 끝에서 멈춘다). 없는 버전이면 아무것도 하지 않는다 */
export async function bumpFailReports(q: Q, version: number): Promise<void> {
  await q
    .update(appVersions)
    .set({ failReports: sql`least(${appVersions.failReports} + 1, ${INT_MAX})` })
    .where(eq(appVersions.version, version));
}

/** 모든 버전 (명령줄 `app list`). 열쇠는 내놓지 않는다 */
export async function readAllVersions(
  q: Q,
): Promise<Array<{ id: number; version: number; status: VersionStatus; sizeBytes: number; minShellApi: number; failReports: number; notes: string | null }>> {
  return q
    .select({
      id: appVersions.id,
      version: appVersions.version,
      status: appVersions.status,
      sizeBytes: appVersions.sizeBytes,
      minShellApi: appVersions.minShellApi,
      failReports: appVersions.failReports,
      notes: appVersions.notes,
    })
    .from(appVersions)
    .orderBy(asc(appVersions.version));
}
