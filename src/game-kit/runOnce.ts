import type { GameHost, RunOutcome, RunReport } from '../games/contract.ts';

/**
 * 한 판을 한 번만 마무리한다 — 코인 지급·기록·보내기는 host가 하고, 여기서는 두 번 하지 않게만 막는다.
 * 같은 판을 두 번 마무리하면(결과 창 + 그만하기) 두 번째는 기록하지 않고 이번 판 값만 돌려준다.
 * React를 모르는 부분이다 (useRunOnce가 감싼다).
 */
export interface RunOnce {
  settle(host: GameHost, run: { report: RunReport; value: number | null }): RunOutcome;
  /** 새 판을 시작할 때 부른다 */
  reset(): void;
}

export function createRunOnce(): RunOnce {
  let settled = false;
  return {
    settle(host, run) {
      if (settled)
        return { coins: run.report.coins, capped: false, isBest: false, best: run.value, isBestTime: false, bestSeconds: null, firstClear: false };
      settled = true;
      return host.finishRun(run);
    },
    reset() {
      settled = false;
    },
  };
}
