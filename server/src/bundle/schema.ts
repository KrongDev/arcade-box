import { sql } from 'drizzle-orm';
import { bigint, check, integer, smallint, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { app } from '../shared/db/schema.ts';
import { VERSION_STATUSES } from './rules.ts';

const at = (name: string) => timestamp(name, { withTimezone: true });
const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

/**
 * 앱 묶음 버전 (앱 설계 5.9). 묶음 파일은 `<dataDir>/<bundle_path>`에 있다 (`bundle_path`는 dataDir 기준 상대 경로).
 * `sha256`·`size_bytes`는 서버가 파일에서 직접 계산한 값이고, `signature`는 그 값들로 만든 글(`manifestText`)의 Ed25519 서명이다.
 * `download_key`는 올리기만 한 버전을 테스터가 받을 때 주소에 붙는 열쇠다 (버전마다 난수).
 * `fail_reports`는 앱이 "이 버전이 실패했다"고 알려 온 수다. 누가 보냈는지는 남기지 않는다.
 */
export const appVersions = app.table(
  'app_versions',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    version: integer('version').notNull(),
    status: text('status', { enum: VERSION_STATUSES }).notNull().default('uploaded'),
    bundlePath: text('bundle_path').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256: text('sha256').notNull(),
    signature: text('signature').notNull(),
    minShellApi: integer('min_shell_api').notNull(),
    notes: text('notes'),
    downloadKey: text('download_key').notNull(),
    failReports: integer('fail_reports').notNull().default(0),
    createdAt: at('created_at').notNull().defaultNow(),
    publishedAt: at('published_at'),
  },
  (t) => [
    uniqueIndex('app_versions_version_key').on(t.version),
    check('app_versions_status_check', sql`${t.status} in (${inList(VERSION_STATUSES)})`),
    check('app_versions_version_check', sql`${t.version} >= 1`),
    check('app_versions_min_shell_api_check', sql`${t.minShellApi} >= 1`),
    check('app_versions_size_bytes_check', sql`${t.sizeBytes} >= 0`),
    check('app_versions_sha256_check', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    check('app_versions_fail_reports_check', sql`${t.failReports} >= 0`),
  ],
);

/**
 * 지금 버전 (한 줄짜리 표). 내보내기·되돌리기가 버전 상태와 함께 한 트랜잭션으로 바꾼다.
 * 행은 처음 잠글 때(`lockRelease`: 첫 올리기·내보내기·거두기·되돌리기) 생긴다. 행이 없거나 `live_version_id`가 비어 있으면 내보낸 버전이 없다.
 */
export const appRelease = app.table(
  'app_release',
  {
    id: smallint('id').primaryKey(),
    liveVersionId: bigint('live_version_id', { mode: 'number' }).references(() => appVersions.id),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [check('app_release_id_check', sql`${t.id} = 1`)],
);
