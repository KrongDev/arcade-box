import { asc, eq, sql } from 'drizzle-orm';
import type { Q, Tx } from '../shared/db/index.ts';
import type { GameStatus } from './rules.ts';
import { games } from './schema.ts';

export interface GameRow {
  id: string;
  name: string;
  description: string;
  iconPath: string | null;
  status: GameStatus;
  sortOrder: number;
}

const gameColumns = {
  id: games.id,
  name: games.name,
  description: games.description,
  iconPath: games.iconPath,
  status: games.status,
  sortOrder: games.sortOrder,
};

export async function readGame(q: Q, id: string): Promise<GameRow | null> {
  const [row] = await q.select(gameColumns).from(games).where(eq(games.id, id));
  return row ?? null;
}

/** live 게임을 순서(sort_order, id)대로 */
export async function readLiveGames(q: Q): Promise<GameRow[]> {
  return q.select(gameColumns).from(games).where(eq(games.status, 'live')).orderBy(asc(games.sortOrder), asc(games.id));
}

/** 모든 게임 (명령줄 `game list`) */
export async function readAllGames(q: Q): Promise<GameRow[]> {
  return q.select(gameColumns).from(games).orderBy(asc(games.sortOrder), asc(games.id));
}

/** 새 게임. 같은 ID가 이미 있으면 거짓 */
export async function insertGame(tx: Tx, row: { id: string; name: string; description: string; sortOrder: number }): Promise<boolean> {
  const created = await tx.insert(games).values(row).onConflictDoNothing().returning({ id: games.id });
  return created.length > 0;
}

/** 고친 것이 있으면 참 (없는 게임이면 거짓) */
export async function patchGame(
  tx: Tx,
  id: string,
  patch: { name?: string; description?: string; sortOrder?: number; status?: GameStatus; iconPath?: string },
): Promise<boolean> {
  const changed = await tx
    .update(games)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(eq(games.id, id))
    .returning({ id: games.id });
  return changed.length > 0;
}

/**
 * 게임 행을 잠그고 상태를 준다. 없으면 null. 아이콘을 다는 명령이 파일을 쓰기 전에 게임이 있는지 확인하며 잡아 둔다.
 *
 * 잠금은 `FOR NO KEY UPDATE`다: 게임의 키(id)는 바꾸지 않으니, 이 게임을 외래 키로 가리키는 행을 넣는 요청
 * (장착, 상품 추가 — `FOR KEY SHARE`로 확인한다)은 기다리지 않는다.
 */
export async function lockGame(tx: Tx, id: string): Promise<{ status: GameStatus } | null> {
  const [row] = await tx.select({ status: games.status }).from(games).where(eq(games.id, id)).for('no key update');
  return row ?? null;
}
