import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { platform } from '../platform';
import { ChevronLeft } from '../ui/icons/icons';
import { ArcadeIcon } from '../ui/pixel/ArcadeIcon';
import { NAV_BAR_OFFSET, useSafeArea } from '../ui/useSafeArea';
import { BoardSkeleton } from './BoardSkeleton.tsx';
import type { LeaderboardData, LeaderboardEntry, LeaderboardResult } from './leaderboard.ts';
import '../ui/styles/arcade.css';
import './LeaderboardScreen.css';

type State = { kind: 'loading' } | LeaderboardResult;

/** 순위표 탭 하나 */
export interface BoardTab {
  id: string;
  label: string;
  /** 순위표 위에 보여 줄 점수 매기는 법 한 줄 (게임 모듈의 scoreNote) */
  scoreNote?: string;
}

const MEDALS = ['medal1', 'medal2', 'medal3'] as const;

/** 응답이 빨라도 불러오는 화면이 깜빡이고 지나가지 않게, 적어도 이만큼은 보여 준다 */
const MIN_LOADING_MS = 450;

const formatValue = (value: number) => `${value.toLocaleString('ko-KR')}점`;

/**
 * 순위표 (표 K10, 스펙 5.8): 위쪽 순위(1~3위 시상대와 4위부터 목록)와 내 순위. 안드로이드에도 있다.
 * 연결이 있어야 보인다: 연결이 없으면 "연결되면 순위를 볼 수 있어요". 탭은 할 수 있는 게임의 순위표다.
 */
export function LeaderboardScreen({
  boards,
  initialBoard,
  load,
  onExit,
}: {
  boards: BoardTab[];
  /** 처음 보여 줄 순위표 (메인 화면에서 고른 게임의 것) */
  initialBoard: string;
  load: (boardId: string) => Promise<LeaderboardResult>;
  onExit: () => void;
}) {
  const insets = useSafeArea();
  const [board, setBoard] = useState<string>(() => (boards.some((b) => b.id === initialBoard) ? initialBoard : (boards[0]?.id ?? '')));
  const scoreNote = boards.find((b) => b.id === board)?.scoreNote;
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [reload, setReload] = useState(0);

  useEffect(() => platform.onBack(onExit), [onExit]);

  useEffect(() => {
    if (!board) return;
    let alive = true;
    const started = performance.now();
    void load(board).then((next) => {
      const wait = Math.max(0, MIN_LOADING_MS - (performance.now() - started));
      window.setTimeout(() => {
        if (alive) setState(next);
      }, wait);
    });
    return () => {
      alive = false;
    };
  }, [board, reload, load]);

  const choose = useCallback((id: string) => {
    setState({ kind: 'loading' });
    setBoard(id);
  }, []);

  const retry = () => {
    setState({ kind: 'loading' });
    setReload((n) => n + 1);
  };

  return (
    <main className="board ab-page" style={{ paddingTop: insets.top + NAV_BAR_OFFSET, paddingBottom: insets.bottom + 24 }}>
      <header className="board-header">
        <div className="ab-head">
          <button type="button" className="ab-icon-btn" aria-label="홈으로" onClick={onExit}>
            <ChevronLeft size={22} />
          </button>
          <h1 className="ab-plate">
            <span className="ab-stripe">순위표</span>
          </h1>
        </div>
        <p className="board-subtitle">{scoreNote ? `${scoreNote}. 순위는 익명 이름으로 보여요` : '순위는 익명 이름으로 보여요'}</p>
      </header>

      <div className="ab-tabs board-tabs" role="tablist" aria-label="순위표 종류">
        {boards.map((b) => (
          <button key={b.id} type="button" role="tab" aria-selected={b.id === board} className={b.id === board ? 'ab-tab is-active' : 'ab-tab'} onClick={() => choose(b.id)}>
            {b.label}
          </button>
        ))}
      </div>

      {state.kind === 'loading' && <BoardSkeleton />}

      {(state.kind === 'offline' || state.kind === 'error') && (
        <div className="board-empty-box">
          <ArcadeIcon name="signal" size={48} className="board-empty-emoji" />
          <p className="board-empty">{state.kind === 'offline' ? '연결되면 순위를 볼 수 있어요' : '순위표를 불러오지 못했어요. 잠시 뒤에 다시 시도해 주세요.'}</p>
          <button type="button" className="ab-btn ab-btn--sm ab-btn--ghost board-secondary-button" onClick={retry}>
            다시 불러오기
          </button>
        </div>
      )}

      {state.kind === 'ready' && <BoardResult key={board} data={state.data} />}

      <button type="button" className="ab-btn ab-btn--ghost ab-btn--block board-home-button" onClick={onExit}>
        홈으로
      </button>
    </main>
  );
}

function BoardResult({ data }: { data: LeaderboardData }) {
  const name = (e: LeaderboardEntry) => (e.me ? `${e.name} (나)` : e.name);
  return (
    <div className="board-result">
      <section className="board-me" aria-label="내 순위">
        {data.mine ? (
          <>
            <p className="board-me-rank">{data.mine.rank.toLocaleString('ko-KR')}위</p>
            <p className="board-me-value">내 기록 {formatValue(data.mine.value)}</p>
          </>
        ) : (
          <p className="board-me-value">아직 기록이 없어요. 한 판 해 보면 순위에 올라가요.</p>
        )}
      </section>

      {data.top.length === 0 ? (
        <div className="board-empty-box">
          <ArcadeIcon name="trophy" size={48} className="board-empty-emoji" />
          <p className="board-empty">아직 아무도 기록을 남기지 않았어요</p>
        </div>
      ) : (
        <>
          {/* 1~3위 시상대: 2위 · 1위 · 3위 순서로 놓는다 */}
          <ol className="board-podium" aria-label="1위부터 3위">
            {[1, 0, 2]
              .map((k) => data.top[k])
              .filter((e): e is LeaderboardEntry => e !== undefined)
              .map((e) => (
                <li key={`p-${e.rank}-${e.name}`} className={`podium-step is-rank-${Math.min(e.rank, 3)}${e.me ? ' is-me' : ''}`}>
                  <ArcadeIcon name={MEDALS[Math.min(e.rank, 3) - 1]} size={32} className="podium-medal" />
                  <span className="podium-player">{name(e)}</span>
                  <span className="podium-value">{formatValue(e.value)}</span>
                  <span className="podium-base" aria-hidden="true">
                    {e.rank}
                  </span>
                </li>
              ))}
          </ol>
          <ol className="board-list" start={4}>
            {data.top.slice(3).map((e, i) => (
              <li key={`${e.rank}-${e.name}`} className={e.me ? 'board-row is-me' : 'board-row'} style={{ '--row': Math.min(i, 12) } as CSSProperties}>
                <span className="board-rank">{e.rank <= 3 ? <ArcadeIcon name={MEDALS[e.rank - 1]} size={32} label={`${e.rank}위`} /> : e.rank}</span>
                <span className="board-player">{name(e)}</span>
                <span className="board-value">{formatValue(e.value)}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
