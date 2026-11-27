import './BoardSkeleton.css';

/** 순위표를 불러오는 동안의 뼈대 — 결과와 같은 자리·높이를 잡아 두어 화면이 튀지 않게 한다 */
export function BoardSkeleton() {
  return (
    <div className="board-skeleton" role="status" aria-live="polite">
      <section className="board-me board-me--loading">
        <p className="board-loading-text">
          불러오는 중<span className="board-loading-dots" aria-hidden="true" />
        </p>
      </section>
      <div className="board-podium" aria-hidden="true">
        {[2, 1, 3].map((rank) => (
          <div key={rank} className={`podium-step is-rank-${rank} is-skeleton`}>
            <span className="sk sk-medal" />
            <span className="sk sk-name" />
            <span className="sk sk-value" />
            <span className="podium-base" />
          </div>
        ))}
      </div>
      <div className="board-list" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="board-row is-skeleton">
            <span className="sk sk-rank" />
            <span className="sk sk-player" />
            <span className="sk sk-score" />
          </div>
        ))}
      </div>
    </div>
  );
}
