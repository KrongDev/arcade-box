/**
 * game — 게임 (이름, 설명, 아이콘, 상태, 순서). 묶음과 그 버전은 앱 하나의 것이라 `bundle`에 있다 (앱 설계 5.9).
 * 다른 도메인은 이 파일로만 가져온다 (테이블에 외래 키를 걸 때만 `schema.ts`).
 */
export { commands, type GameEnv } from './commands.ts';
export { GAME_STATUSES, isGameId, type GameStatus } from './rules.ts';
export { createGame, getGame, listLiveGames, updateGame, type Game, type GamePatch } from './service.ts';
