import { CAPPED_NOTE } from '../../game-kit/dialogs/ScoreResultDialog';
import { ArcadeIcon } from '../../ui/pixel/ArcadeIcon';
import { formatTime } from './board';
import { COIN } from '../../ui/coin.ts';
import type { Result } from './useGame';
import './ResultDialog.css';

/** 결과 창 — 깼는지와 시간, 점수 내역, 최고 점수, 받은 코인, 열린 다음 난이도. 다시 하기·판 보기·난이도 선택 */
export function ResultDialog({
  result,
  levelName,
  onRetry,
  onHide,
  onSelect,
}: {
  result: Result;
  levelName: string;
  onRetry: () => void;
  /** 결과 창을 닫고 끝난 판을 본다 */
  onHide: () => void;
  onSelect: () => void;
}) {
  return (
    <div className="game-overlay is-soft">
      <section className="game-dialog" role="dialog" aria-modal="true" aria-labelledby="ms-result-title">
        {result.isBestScore && (
          <p className="result-badge">
            <ArcadeIcon name="party" size={16} /> 새 최고 점수
          </p>
        )}
        <h2 id="ms-result-title" className="dialog-title">
          {result.won ? `${levelName}을 ${formatTime(result.seconds)}에 깼어요` : '지뢰를 밟았어요'}
        </h2>
        <p className="result-score">{result.score.total.toLocaleString()}점</p>
        <dl className="result-rows">
          <div className="result-row">
            <dt>연 칸</dt>
            <dd>+{result.score.cells.toLocaleString()}</dd>
          </div>
          <div className="result-row">
            <dt>깃발</dt>
            <dd>
              {result.score.flags >= 0 ? '+' : '−'}
              {Math.abs(result.score.flags).toLocaleString()}
            </dd>
          </div>
          {result.won && (
            <>
              <div className="result-row">
                <dt>클리어</dt>
                <dd>+{result.score.clear.toLocaleString()}</dd>
              </div>
              <div className="result-row">
                <dt>시간 보너스</dt>
                <dd>+{result.score.time.toLocaleString()}</dd>
              </div>
            </>
          )}
          {result.score.shield < 0 && (
            <div className="result-row">
              <dt>지뢰 보호 (30% 감점)</dt>
              <dd>−{Math.abs(result.score.shield).toLocaleString()}</dd>
            </div>
          )}
          <div className="result-row">
            <dt>최고 점수</dt>
            <dd>{result.bestScore.toLocaleString()}점</dd>
          </div>
          <div className="result-row">
            <dt>받은 코인</dt>
            <dd>
              <ArcadeIcon name="coin" coin={COIN} size="1em" /> {result.coins}
            </dd>
          </div>
        </dl>
        {result.capped && <p className="result-capped">{CAPPED_NOTE}</p>}
        {result.unlocks.map((n) => (
          <p key={n.message} className="result-unlock">
            <ArcadeIcon name="unlock" size={16} /> {n.message}
          </p>
        ))}
        <div className="dialog-actions">
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            다시 하기
          </button>
          <button type="button" className="btn btn-secondary" onClick={onHide}>
            판 보기
          </button>
          <button type="button" className="btn btn-secondary" onClick={onSelect}>
            난이도 선택
          </button>
        </div>
      </section>
    </div>
  );
}
