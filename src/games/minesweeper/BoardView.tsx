import { memo, useMemo, useRef, type CSSProperties } from 'react';
import { ArcadeIcon } from '../../ui/pixel/ArcadeIcon';
import type { Board, Difficulty } from './board';
import { MINESWEEPER_COIN } from './coin';
import { MINESWEEPER_ICONS } from './icon';
import type { Effect, TileLook } from './items';
import { mineRevealDelays } from './reveal';
import { useBoardGestures } from './useBoardGestures';
import type { Phase } from './useGame';
import './BoardView.css';
import './BoardSkin.css';

/** 확대 1배일 때 칸 크기 — 터치 영역 44px */
const CELL = 44;

/**
 * 판 그리기 — 확대·이동하는 판, 칸, 충격파, 시작 안내, 알림.
 * 누르면 그 칸에 깃발 방식대로(열기·깃발), 길게 누르면 깃발로 onAct를 부른다. 열린 숫자를 누르면 useGame이 둘레를 연다.
 */
export function BoardView({
  board,
  diff,
  pattern,
  effect,
  phase,
  shaking,
  openDelays,
  toast,
  flagMode,
  onAct,
}: {
  board: Board;
  diff: Difficulty;
  pattern: TileLook['pattern'];
  effect: Effect;
  phase: Phase;
  shaking: boolean;
  /** 이번에 열린 칸들의 등장 지연(ms) */
  openDelays: Map<number, number>;
  toast: string | null;
  flagMode: boolean;
  onAct: (index: number, mode: 'open' | 'flag') => void;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const act = onAct;

  const cellAt = (clientX: number, clientY: number): number => {
    const el = contentRef.current;
    if (!el) return -1;
    const rect = el.getBoundingClientRect();
    const col = Math.floor(((clientX - rect.left) / rect.width) * diff.cols);
    const row = Math.floor(((clientY - rect.top) / rect.height) * diff.rows);
    if (col < 0 || row < 0 || col >= diff.cols || row >= diff.rows) return -1;
    return row * diff.cols + col;
  };

  useBoardGestures(viewportRef, contentRef, {
    contentWidth: diff.cols * CELL,
    contentHeight: diff.rows * CELL,
    initialScale: 'fitWidth',
    minScale: 0.6,
    maxScale: 1.6,
    onTap: (x, y) => {
      const i = cellAt(x, y);
      if (i >= 0) act(i, flagMode ? 'flag' : 'open');
    },
    onLongPress: (x, y) => {
      const i = cellAt(x, y);
      if (i >= 0) act(i, 'flag');
    },
  });

  const revealDelays = useMemo(() => mineRevealDelays(board, phase === 'lost'), [board, phase]);

  return (
    <div className={shaking ? 'ms-viewport is-shaking' : 'ms-viewport'} ref={viewportRef}>
      <div
        className={[
          'ms-board',
          `pat-${pattern}`,
          effect.open ? `fx-open-${effect.open}` : '',
          effect.coinGlow ? 'fx-coin-glow' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        ref={contentRef}
        role="grid"
        aria-label={`${diff.name} 판 ${diff.cols}×${diff.rows}`}
        style={{ gridTemplateColumns: `repeat(${diff.cols}, ${CELL}px)`, width: diff.cols * CELL }}
      >
        {board.cells.map((cell, i) => (
          <CellView
            key={i}
            open={cell.open}
            flag={cell.flag}
            mine={cell.mine}
            adj={cell.adj}
            coin={cell.coin}
            exploded={board.exploded === i}
            shielded={cell.shielded}
            phase={phase}
            revealDelay={revealDelays[i]}
            openDelay={openDelays.get(i)}
          />
        ))}
        {phase === 'lost' && board.exploded !== null && (
          <div
            className="ms-blast"
            aria-hidden="true"
            style={{
              left: (board.exploded % diff.cols) * CELL,
              top: Math.floor(board.exploded / diff.cols) * CELL,
              width: CELL,
              height: CELL,
            }}
          />
        )}
      </div>

      {phase === 'ready' && (
        <div className="ms-hint">
          <p className="ms-hint-title">아무 칸이나 눌러 시작해요</p>
          <p className="ms-hint-desc">첫 칸은 항상 안전해요. 길게 누르면 깃발을 꽂아요.</p>
        </div>
      )}
      {toast && (
        <div className="ms-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

const NUMBER_CLASS = ['', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8'];

const CellView = memo(function CellView({
  open,
  flag,
  mine,
  adj,
  coin,
  exploded,
  shielded,
  phase,
  revealDelay,
  openDelay,
}: {
  open: boolean;
  flag: boolean;
  mine: boolean;
  adj: number;
  coin: boolean;
  exploded: boolean;
  shielded: boolean;
  phase: Phase;
  revealDelay?: number;
  /** 이번에 열린 칸이면 등장 지연(ms) */
  openDelay?: number;
}) {
  const lost = phase === 'lost';
  const won = phase === 'won';

  if (open && !mine) {
    return (
      <div
        role="gridcell"
        className={`ms-cell is-open ${NUMBER_CLASS[adj]}${openDelay !== undefined ? ' is-opening' : ''}`}
        style={openDelay !== undefined ? ({ '--open-delay': `${openDelay}ms` } as CSSProperties) : undefined}
      >
        {adj > 0 ? adj : ''}
        {coin && <span className="ms-cell-coin"><ArcadeIcon name="coin" coin={MINESWEEPER_COIN} size="1em" /></span>}
      </div>
    );
  }
  if (shielded) {
    return (
      <div role="gridcell" aria-label="보호로 막은 지뢰" className="ms-cell is-shielded">
        <ArcadeIcon map={MINESWEEPER_ICONS.shield} size={32} />
      </div>
    );
  }
  if (exploded) {
    return (
      <div role="gridcell" aria-label="밟은 지뢰" className="ms-cell is-exploded">
        <ArcadeIcon map={MINESWEEPER_ICONS.bomb} size={32} />
        <ArcadeIcon name="boom" size={48} className="ms-burst" />
      </div>
    );
  }
  if ((lost || won) && mine) {
    if (flag || won) {
      return (
        <div role="gridcell" aria-label="찾은 지뢰" className="ms-cell is-flag">
          <ArcadeIcon map={MINESWEEPER_ICONS.flag} size={32} />
        </div>
      );
    }
    return (
      <div
        role="gridcell"
        aria-label="지뢰"
        className={revealDelay !== undefined ? 'ms-cell is-mine is-revealing' : 'ms-cell is-mine'}
        style={revealDelay !== undefined ? ({ '--reveal-delay': `${revealDelay}ms` } as CSSProperties) : undefined}
      >
        <ArcadeIcon map={MINESWEEPER_ICONS.bomb} size={32} />
      </div>
    );
  }
  if (flag) {
    if (lost) {
      // 지뢰가 아닌 곳에 꽂은 깃발 — X로 표시
      return (
        <div role="gridcell" aria-label="잘못 꽂은 깃발" className="ms-cell is-flag is-wrong">
          <ArcadeIcon map={MINESWEEPER_ICONS.flag} size={32} />
          <svg className="ms-wrong-mark" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 5 L19 19 M19 5 L5 19" />
          </svg>
        </div>
      );
    }
    return (
      <div role="gridcell" className="ms-cell is-flag">
        <ArcadeIcon map={MINESWEEPER_ICONS.flag} size={32} />
      </div>
    );
  }
  return <div role="gridcell" className="ms-cell" />;
});
