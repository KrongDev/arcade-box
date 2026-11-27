import type { CSSProperties } from 'react';
import type { BoardRecord } from '../contract.ts';
import { useBackButton } from '../../game-kit/useBackButton';
import { Lock } from '../../ui/icons/gameIcons';
import { ArcadeIcon, GameIcon } from '../../ui/pixel/ArcadeIcon';
import { NAV_BAR_OFFSET, useSafeArea } from '../../ui/useSafeArea';
import { COIN_VALUE, DIFFICULTIES, formatTime, getDifficulty, stageKey, type DifficultyId } from './board';
import { MINESWEEPER_COIN } from './coin';
import { slotName, type MinesweeperGear } from './gear';
import { MINESWEEPER_ICON } from './icon';
import { abilityNotes } from './items';
import '../../ui/styles/arcade.css';
import '../../ui/styles/game-dialog.css';
import './DifficultyPicker.css';

/** 코인 카드의 색 변수(--cur-*) — 코인이 아직 게임마다 따로라서 지뢰찾기 코인 색을 쓴다 (표 D1, Task 11에서 하나로) */
const COIN_VARS = {
  '--cur-face': MINESWEEPER_COIN.face,
  '--cur-side': MINESWEEPER_COIN.side,
  '--cur-lcd': MINESWEEPER_COIN.lcd,
  '--cur-ink': MINESWEEPER_COIN.ink,
  '--cur-soft': MINESWEEPER_COIN.soft,
  '--cur-edge': MINESWEEPER_COIN.edge,
} as CSSProperties;

/** 난이도 고르기 — 코인, 장착한 발판·맵, 난이도(앞 단계를 깨야 열림)와 내 기록, 하는 방법 */
export function DifficultyPicker({
  coins,
  gear,
  record,
  onExit,
  onStart,
}: {
  /** 지금 가진 지뢰찾기 코인 */
  coins: number;
  gear: MinesweeperGear;
  /** 난이도(순위표)마다의 내 기록 */
  record: (boardId: string) => BoardRecord;
  onExit: () => void;
  onStart: (id: DifficultyId) => void;
}) {
  const insets = useSafeArea();
  useBackButton(onExit);
  const gearRows = [gear.tile, gear.map].map((item) => ({ item, lines: abilityNotes(item) }));

  return (
    <main className="ms-select ab-page" style={{ paddingTop: insets.top + NAV_BAR_OFFSET, paddingBottom: insets.bottom + 24 }}>
      <header className="ms-select-header">
        <h1 className="ab-plate">
          <span className="ab-stripe">지뢰찾기</span>
        </h1>
        <p className="ms-select-subtitle">숫자를 보고 지뢰를 피해 모든 칸을 열어요</p>
        <section className="ms-coin ab-card" aria-label="지뢰찾기 코인" style={COIN_VARS}>
          <GameIcon icon={MINESWEEPER_ICON} size={16} />
          <span className="ms-coin-name">지뢰찾기 코인</span>
          <span className="ab-lcd ms-coin-lcd">
            <ArcadeIcon name="coin" coin={MINESWEEPER_COIN} size={16} /> {coins.toLocaleString()}
          </span>
        </section>
        <ul className="ms-gear ab-card" aria-label="장착한 아이템">
          {gearRows.map(({ item, lines }) => (
            <li key={item.id} className="ms-gear-row">
              <span className="ms-gear-slot">{slotName(item.slot)}</span>
              <span className="ms-gear-name">{item.name}</span>
              <span className="ms-gear-ability">{lines.length > 0 ? lines.join(' · ') : '능력 없음'}</span>
            </li>
          ))}
        </ul>
      </header>

      <ul className="ms-levels">
        {DIFFICULTIES.map((d) => {
          // 앞 단계를 깨야 열린다 (표 K6)
          const unlocked = d.requires === null || record(stageKey(d.requires)).cleared;
          const mine = record(stageKey(d.id));
          const bestScore = mine.best ?? undefined;
          const bestTime = mine.bestSeconds ?? undefined;
          const extra = gear.extraCoins[DIFFICULTIES.indexOf(d)] ?? 0;
          const spec = `${d.cols}×${d.rows} · 지뢰 ${d.mines}개 · 동전 ${d.coins + extra}개`;
          if (!unlocked) {
            return (
              <li key={d.id}>
                <div className={`ms-level is-${d.id} is-locked`} aria-disabled="true">
                  <LevelIcon level={d.id} />
                  <span className="ms-level-body">
                    <span className="ms-level-name">
                      {d.name} <Lock size={16} />
                    </span>
                    <span className="ms-level-spec">{spec}</span>
                    <span className="ms-level-meta">{getDifficulty(d.requires as DifficultyId).name}을 깨면 열려요</span>
                  </span>
                </div>
              </li>
            );
          }
          return (
            <li key={d.id}>
              <button type="button" className={`ms-level is-${d.id}`} onClick={() => onStart(d.id)}>
                <LevelIcon level={d.id} />
                <span className="ms-level-body">
                  <span className="ms-level-name">{d.name}</span>
                  <span className="ms-level-spec">{spec}</span>
                  {bestScore !== undefined ? (
                    <span className="ms-level-meta is-record">
                      최고 {bestScore.toLocaleString()}점{bestTime !== undefined ? ` · ${formatTime(bestTime)}` : ''}
                    </span>
                  ) : (
                    <span className="ms-level-meta">아직 기록이 없어요</span>
                  )}
                </span>
                <span className="ms-level-cta" aria-hidden="true">
                  시작
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <section className="ms-howto" aria-label="하는 방법">
        <h2 className="ms-howto-title">하는 방법</h2>
        <ul className="ms-howto-list">
          <li>칸을 누르면 열리고, 길게 누르면 깃발을 꽂아요.</li>
          <li>숫자는 주변 8칸에 있는 지뢰 수예요. 첫 칸은 항상 안전해요.</li>
          <li>숨은 동전을 찾으면 코인 {COIN_VALUE}개를 받아요.</li>
          <li>연 칸, 지뢰에 맞게 꽂은 깃발, 클리어, 빠른 시간으로 점수를 매겨요. 못 깬 판도 점수가 나요.</li>
          <li>판이 크면 두 손가락으로 확대·축소하고 한 손가락으로 움직여요.</li>
        </ul>
      </section>

      <button type="button" className="ab-btn ab-btn--ghost ab-btn--block ms-home-button" onClick={onExit}>
        홈으로
      </button>
    </main>
  );
}

/** 난이도 그림: 작은 검은 화면 속 픽셀 판(칸 수가 난이도마다 다르다). 칸 색은 난이도 색(--level) */
function LevelIcon({ level }: { level: DifficultyId }) {
  const n = level === 'easy' ? 3 : level === 'normal' ? 4 : 5;
  const cell = 7;
  const span = n * (cell + 1) - 1;
  const open = new Set([1, n + 1, n + 2]);
  const flag = n * n - 2;
  return (
    <span className="ms-level-icon" aria-hidden="true">
      <svg viewBox={`-2 -2 ${span + 4} ${span + 4}`} width="44" height="44" shapeRendering="crispEdges">
        {Array.from({ length: n * n }, (_, i) => {
          const x = (i % n) * (cell + 1);
          const y = Math.floor(i / n) * (cell + 1);
          if (open.has(i)) return <rect key={i} x={x} y={y} width={cell} height={cell} fill="#e8f6f1" />;
          return (
            <g key={i}>
              <rect x={x} y={y} width={cell} height={cell} fill="var(--level-dark)" />
              <rect x={x} y={y} width={cell - 1} height={cell - 1} fill="var(--level-light)" />
              <rect x={x + 1} y={y + 1} width={cell - 2} height={cell - 2} fill="var(--level)" />
              {i === flag && (
                <>
                  <rect x={x + 2} y={y + 1} width="1" height="5" fill="#1c1d22" />
                  <rect x={x + 3} y={y + 1} width="3" height="2" fill="#ff4d5a" />
                </>
              )}
            </g>
          );
        })}
      </svg>
    </span>
  );
}

/* ───────────── 플레이 ───────────── */
