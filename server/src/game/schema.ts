import { sql } from 'drizzle-orm';
import { check, integer, text, timestamp } from 'drizzle-orm/pg-core';
import { app } from '../shared/db/schema.ts';
import { GAME_STATUSES } from './rules.ts';

const at = (name: string) => timestamp(name, { withTimezone: true });
const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

/**
 * 게임 (스펙 5.2 "게임"). 묶음은 게임마다가 아니라 앱 하나라서(`bundle`, 앱 설계 5.9) 게임에는 버전이 없다.
 * 게임을 보이게 하는 길은 `status`를 live로 바꾸는 것이다 (`game update --status live`).
 */
export const games = app.table(
  'games',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    /** `asset`이 저장한 아이콘의 이름 (`<sha256>.png|webp`) */
    iconPath: text('icon_path'),
    status: text('status', { enum: GAME_STATUSES }).notNull().default('draft'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: at('created_at').notNull().defaultNow(),
    updatedAt: at('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check('games_id_check', sql`${t.id} ~ '^[a-z][a-z0-9-]{1,31}$'`),
    check('games_status_check', sql`${t.status} in (${inList(GAME_STATUSES)})`),
  ],
);
