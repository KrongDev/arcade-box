import { Pause } from '../../ui/icons/gameIcons';
import { ArcadeIcon } from '../../ui/pixel/ArcadeIcon';
import { formatTime } from './board';
import { MINESWEEPER_COIN } from './coin';
import { MINESWEEPER_ICONS } from './icon';
import type { Phase } from './useGame';
import './Hud.css';

/** 위쪽 표시 — 일시정지(시작 전이면 난이도 선택으로), 난이도와 시간, 남은 지뢰·보호, 찾은 코인 */
export function Hud({
  phase,
  ended,
  levelName,
  seconds,
  minesLeft,
  shields,
  shieldsLeft,
  coins,
  onSelect,
  onPause,
}: {
  phase: Phase;
  ended: boolean;
  levelName: string;
  seconds: number;
  minesLeft: number;
  /** 장착한 발판의 보호 횟수 (0이면 보호 표시를 숨긴다) */
  shields: number;
  shieldsLeft: number;
  coins: number;
  onSelect: () => void;
  onPause: () => void;
}) {
  return (
    <header className="ms-hud">
      <button
        type="button"
        className="ms-hud-button"
        aria-label={phase === 'ready' ? '난이도 선택으로' : '일시정지'}
        onClick={phase === 'ready' ? onSelect : onPause}
        disabled={ended}
      >
        <Pause size={22} />
      </button>
      <div className="ms-hud-center">
        <span className="ms-hud-label">{levelName}</span>
        <strong className="ms-hud-time">{formatTime(seconds)}</strong>
      </div>
      <div className="ms-hud-side">
        <span aria-label={`남은 지뢰 ${minesLeft}개`}>
          <ArcadeIcon map={MINESWEEPER_ICONS.flag} size={16} /> {minesLeft}
        </span>
        {shields > 0 && (
          <span className={shieldsLeft > 0 ? 'ms-hud-shield' : 'ms-hud-shield is-used'} aria-label={`남은 지뢰 보호 ${shieldsLeft}번`}>
            <ArcadeIcon map={MINESWEEPER_ICONS.shield} size={16} /> {shieldsLeft}
          </span>
        )}
        <span className="ms-hud-coins">
          <ArcadeIcon name="coin" coin={MINESWEEPER_COIN} size="1em" /> +{coins}
        </span>
      </div>
    </header>
  );
}
