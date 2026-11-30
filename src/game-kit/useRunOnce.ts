import { useCallback, useMemo, useState } from 'react';
import type { GameHost, RunOutcome, RunReport } from '../games/contract.ts';
import { createRunOnce } from './runOnce.ts';

/** 한 판을 한 번만 마무리한다 (runOnce.ts). 화면이 다시 그려져도 같은 판이면 같은 상태를 쓴다 */
export function useRunOnce(host: GameHost): { settle(run: { report: RunReport; value: number | null }): RunOutcome; reset(): void } {
  const [once] = useState(createRunOnce);
  const settle = useCallback((run: { report: RunReport; value: number | null }) => once.settle(host, run), [once, host]);
  return useMemo(() => ({ settle, reset: once.reset }), [settle, once]);
}
