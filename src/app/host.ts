import type { GameId } from '../game/registry.ts';
import type { GameHost, RunOutcome } from '../games/contract.ts';

/**
 * GameHost를 옛 저장(useSave)으로 만든다. Task 11에서 도메인 저장소(wallet·entitlement·play)로 바뀐다.
 * 한 판 마무리는 예전 useScoreRun(핀볼·벽돌깨기)과 지뢰찾기 화면이 하던 저장을 같은 순서로 한다.
 * 코인은 아직 게임별이라 그 게임의 코인에 더한다. 옛 저장으로 알 수 없는 값(capped)은 false다.
 * 점수·단계로 새로 열린 게임은 결과로 알리지 않는다 (표 D2).
 */
/** 옛 저장(game/save-context.ts의 SaveApi)에서 쓰는 만큼 */
export interface SaveHostApi {
  save: {
    coins: Partial<Record<GameId, number>>;
    best: Partial<Record<GameId, number>>;
    bestScore: Partial<Record<string, number>>;
    bestTime: Partial<Record<string, number>>;
    cleared: readonly string[];
  };
  /** 그 게임 자리에 장착한 아이템 ID (game/equipped.ts) */
  equippedItemId(slot: string): string;
  addCoins(gameId: GameId, amount: number): void;
  recordScore(gameId: GameId, score: number): { isBest: boolean; best: number };
  recordClear(stageKey: string, seconds: number): { isBest: boolean; best: number; firstClear: boolean };
  recordStageScore(stageKey: string, score: number): { isBest: boolean; best: number };
  submitRun(report: SavedRunReport): void;
}

/** 옛 서버에 보내던 판 결과 (game/server-types.ts의 RunReport) */
type SavedRunReport =
  | { board: 'pinball' | 'breakout'; score: number; coins: number }
  | { board: string; won: boolean; seconds: number; opened: number; correctFlags: number; wrongFlags: number; shields?: number; coins: number };

/** getApi는 부를 때마다 지금 저장을 준다 (화면이 다시 그려져도 host는 그대로 쓴다) */
export function createSaveHost(getApi: () => SaveHostApi, gameId: GameId, onExit: () => void): GameHost {
  return {
    // 코인은 아직 게임마다 따로다 (표 D1, Task 11에서 하나로)
    coins: () => getApi().save.coins[gameId] ?? 0,
    equipped: (slot) => getApi().equippedItemId(slot),
    record(boardId) {
      const { save } = getApi();
      // 순위표가 하나인 점수 게임은 게임 ID가 곧 순위표 ID이고, 기록은 best에 있다
      const best = boardId === gameId ? save.best[gameId] : save.bestScore[boardId];
      return { best: best ?? null, bestSeconds: save.bestTime[boardId] ?? null, cleared: save.cleared.includes(boardId) };
    },
    finishRun({ report, value }): RunOutcome {
      const api = getApi();
      const { boardId, coins } = report;
      if (report.won === undefined) {
        // 점수 게임 (예전 useScoreRun)
        api.addCoins(gameId, coins);
        const r = api.recordScore(gameId, value ?? 0);
        api.submitRun({ board: gameId as 'pinball' | 'breakout', score: value ?? 0, coins });
        return { coins, capped: false, isBest: r.isBest, best: r.best, isBestTime: false, bestSeconds: null, firstClear: false };
      }
      // 단계 게임 (예전 지뢰찾기 화면): 깼으면 클리어와 시간을 먼저 적는다
      const clear = report.won ? api.recordClear(boardId, report.seconds ?? 0) : null;
      api.addCoins(gameId, coins);
      const best = api.recordStageScore(boardId, value ?? 0);
      const { boardId: board, ...rest } = report;
      api.submitRun({ board, ...rest } as SavedRunReport);
      return {
        coins,
        capped: false,
        isBest: best.isBest,
        best: best.best,
        isBestTime: clear?.isBest ?? false,
        bestSeconds: clear ? clear.best : (api.save.bestTime[boardId] ?? null),
        firstClear: clear?.firstClear ?? false,
      };
    },
    exit: onExit,
  };
}
