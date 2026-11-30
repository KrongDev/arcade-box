import type { RunOutcome, RunReport } from '../games/contract.ts';
import type { QueueOp } from '../sync/index.ts';
import { estimateRunCoins, walletStore } from '../wallet/index.ts';
import { applyRun, type Ordering } from './rules.ts';
import { playStore, recordOf } from './store.ts';

/**
 * 한 판을 마무리한다 (GameHost.finishRun): 기기에 먼저 반영하고 대기열에 넣는다 (스펙 5.7).
 * - 코인: 서버가 이번 실행에서 알려 준 오늘의 판 코인과 아직 못 보낸 오늘의 판으로 하루 상한을 미리 반영한다
 * - 기록: 보여 주던 기록(기기와 서버 가운데 좋은 쪽)에 이 판을 반영해 기기 기록으로 둔다
 * - 판에는 요청 키를 여기서 한 번 만들어 붙인다. 다시 보낼 때도 같은 키다
 * `gameVersion`은 이 묶음의 버전이다. 0(개발 빌드)이면 보내지 않는다.
 */
export function finishRun(
  run: { report: RunReport; value: number | null },
  deps: { queue: { ops(): readonly QueueOp[]; enqueue(op: QueueOp): void }; ordering: Ordering; newKey: () => string; gameVersion: number },
): RunOutcome {
  const { report } = run;
  const today = walletStore.get().today;
  let pendingToday = 0;
  if (today.known) for (const op of deps.queue.ops()) if (op.kind === 'run' && op.day === today.date) pendingToday += op.expected;
  // 오늘이 언제인지 모르면(켤 때 저장값만 있음) 깎지 않고 보여 준다: 코인이 들어가는데 "다 벌었어요"라고 알리지 않게
  const coins = today.known ? estimateRunCoins(report.coins, today, pendingToday) : { coins: report.coins, capped: false };

  const before = recordOf(playStore.get(), report.boardId, deps.ordering);
  const result = applyRun(before, { value: run.value, seconds: report.seconds, won: report.won }, deps.ordering);
  if (result.record !== before) playStore.set((s) => ({ ...s, local: { ...s.local, [report.boardId]: result.record } }));

  deps.queue.enqueue({
    kind: 'run',
    key: deps.newKey(),
    report: { ...report },
    expected: coins.coins,
    day: today.date,
    gameVersion: deps.gameVersion > 0 ? deps.gameVersion : null,
    value: run.value,
  });

  return {
    coins: coins.coins,
    capped: coins.capped,
    isBest: result.isBest,
    best: result.record.best,
    isBestTime: result.isBestTime,
    bestSeconds: result.record.bestSeconds,
    firstClear: result.firstClear,
  };
}
