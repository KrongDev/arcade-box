import { ArcadeIcon } from '../../ui/pixel/ArcadeIcon';
import { MINESWEEPER_ICONS } from './icon';
import './Toolbar.css';

/** 아래 조작판 — 누르면 할 동작(열기·깃발)을 고르고, 판이 끝나면 결과 보기·다시 하기 */
export function Toolbar({
  ended,
  hasResult,
  flagMode,
  bottomInset,
  onFlagMode,
  onShowResult,
  onRetry,
}: {
  ended: boolean;
  hasResult: boolean;
  flagMode: boolean;
  bottomInset: number;
  onFlagMode: (on: boolean) => void;
  onShowResult: () => void;
  onRetry: () => void;
}) {
  return (
    <footer className="ms-toolbar" style={{ paddingBottom: Math.max(34, bottomInset + 12) }}>
      {ended ? (
        <div className="ms-end-actions">
          <button type="button" className="btn btn-primary" onClick={onShowResult} disabled={!hasResult}>
            결과 보기
          </button>
          <button type="button" className="btn btn-secondary" onClick={onRetry}>
            다시 하기
          </button>
        </div>
      ) : (
      <div className="ms-mode" role="group" aria-label="누르면 할 동작">
        <button
          type="button"
          className={flagMode ? 'ms-mode-button' : 'ms-mode-button is-active'}
          aria-pressed={!flagMode}
          onClick={() => onFlagMode(false)}
        >
          <ArcadeIcon map={MINESWEEPER_ICONS.shovel} size={16} /> 열기
        </button>
        <button
          type="button"
          className={flagMode ? 'ms-mode-button is-active' : 'ms-mode-button'}
          aria-pressed={flagMode}
          onClick={() => onFlagMode(true)}
        >
          <ArcadeIcon map={MINESWEEPER_ICONS.flag} size={16} /> 깃발
        </button>
      </div>
      )}
    </footer>
  );
}
