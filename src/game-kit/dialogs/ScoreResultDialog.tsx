import type { ReactNode } from 'react';
import type { RunOutcome } from '../../games/contract.ts';
import { ArcadeIcon, type CoinTint } from '../../ui/pixel/ArcadeIcon';
import '../../ui/styles/game-dialog.css';

/** 하루 상한 때문에 코인을 덜 받았을 때 결과 창에 보여 주는 글 (스펙 5.7) */
export const CAPPED_NOTE = '오늘 판으로 벌 수 있는 코인을 다 벌었어요';

/**
 * 점수 게임 결과 창 — 점수, 최고 기록, 받은 코인(하루 상한을 미리 반영한 값), 다시 하기·홈으로.
 * 게임마다 다른 줄(예: 도달한 스테이지)은 extraRows로 넣는다. coin은 그 게임의 코인 색이다.
 */
export function ScoreResultDialog({
  score,
  outcome,
  coin,
  extraRows,
  onRetry,
  onHome,
}: {
  score: number;
  outcome: RunOutcome;
  coin: CoinTint;
  extraRows?: ReactNode;
  onRetry: () => void;
  onHome: () => void;
}) {
  return (
    <div className="game-overlay">
      <section className="game-dialog" role="dialog" aria-modal="true" aria-labelledby="result-title">
        {outcome.isBest && (
          <p className="result-badge">
            <ArcadeIcon name="party" size={16} /> 새 최고 기록
          </p>
        )}
        <h2 id="result-title" className="dialog-title">
          게임이 끝났어요
        </h2>
        <p className="result-score">{score.toLocaleString()}점</p>
        <dl className="result-rows">
          {extraRows}
          <div className="result-row">
            <dt>최고 기록</dt>
            <dd>{(outcome.best ?? score).toLocaleString()}점</dd>
          </div>
          <div className="result-row">
            <dt>받은 코인</dt>
            <dd>
              <ArcadeIcon name="coin" coin={coin} size="1em" /> {outcome.coins}
            </dd>
          </div>
        </dl>
        {outcome.capped && <p className="result-capped">{CAPPED_NOTE}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            다시 하기
          </button>
          <button type="button" className="btn btn-secondary" onClick={onHome}>
            홈으로
          </button>
        </div>
      </section>
    </div>
  );
}
