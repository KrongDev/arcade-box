import { isIconName } from '../asset/index.ts';
import type { Q, Tx } from '../shared/db/index.ts';
import { RuleError } from '../shared/errors.ts';
import { insertGame, patchGame, readGame, readLiveGames, type GameRow } from './repo.ts';
import { checkDescription, checkGameId, checkGameStatus, checkName, checkSortOrder, isGameId, type GameStatus } from './rules.ts';

const noGame = () => new RuleError(404, 'not_found', '없는 게임이에요');

/** 게임을 만든다 (처음 상태는 draft). 같은 ID가 있으면 `409 already_exists` */
export async function createGame(tx: Tx, input: { id: string; name: string; description: string; sortOrder?: number }): Promise<void> {
  const row = {
    id: checkGameId(input.id),
    name: checkName(input.name),
    description: checkDescription(input.description),
    sortOrder: input.sortOrder === undefined ? 0 : checkSortOrder(input.sortOrder),
  };
  if (!(await insertGame(tx, row))) throw new RuleError(409, 'already_exists', `이미 있는 게임이에요: ${row.id}`);
}

export interface GamePatch {
  name?: string;
  description?: string;
  sortOrder?: number;
  status?: GameStatus;
  /** `asset`의 `storeIcon`이 준 이름 */
  iconPath?: string;
}

/** 준 것만 고친다. 고칠 것이 없으면 `400 nothing_to_update`, 없는 게임이면 `404 not_found` */
export async function updateGame(tx: Tx, id: string, patch: GamePatch): Promise<void> {
  const gameId = checkGameId(id);
  const set: GamePatch = {};
  if (patch.name !== undefined) set.name = checkName(patch.name);
  if (patch.description !== undefined) set.description = checkDescription(patch.description);
  if (patch.sortOrder !== undefined) set.sortOrder = checkSortOrder(patch.sortOrder);
  if (patch.status !== undefined) set.status = checkGameStatus(patch.status);
  if (patch.iconPath !== undefined) {
    if (typeof patch.iconPath !== 'string' || !isIconName(patch.iconPath)) throw new RuleError(400, 'invalid_icon', '아이콘 이름이 올바르지 않아요');
    set.iconPath = patch.iconPath;
  }
  if (Object.keys(set).length === 0) throw new RuleError(400, 'nothing_to_update', '고칠 것을 하나 이상 적어 주세요');
  if (!(await patchGame(tx, gameId, set))) throw noGame();
}

export type Game = GameRow;

/** 게임 하나 (상태와 상관없이). 없거나 ID 모양이 아니면 null */
export async function getGame(q: Q, id: string): Promise<Game | null> {
  if (!isGameId(id)) return null;
  return readGame(q, id);
}

/** live 게임만, 순서대로 */
export async function listLiveGames(q: Q): Promise<Game[]> {
  return readLiveGames(q);
}
