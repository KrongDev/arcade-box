import { useCallback, useState, type CSSProperties } from 'react';
import type { GameHost, GameScreen } from '../contract.ts';
import { ArcadeIcon } from '../../ui/pixel/ArcadeIcon';
import { UnlockCelebration } from '../../ui/UnlockCelebration';
import { NAV_BAR_OFFSET, useSafeArea } from '../../ui/useSafeArea';
import type { DifficultyId } from './board';
import { BoardView } from './BoardView';
import { MINESWEEPER_COIN } from './coin';
import { DifficultyPicker } from './DifficultyPicker';
import { minesweeperGear } from './gear';
import { Hud } from './Hud';
import { MINESWEEPER_ICON, MINESWEEPER_ICONS } from './icon';
import { PauseDialog } from './PauseDialog';
import { ResultDialog } from './ResultDialog';
import { Toolbar } from './Toolbar';
import { useGame } from './useGame';
import '../../ui/styles/arcade.css';
import '../../ui/styles/game-dialog.css';
import './Screen.css';

/** 지뢰찾기 화면 — 난이도를 고르면 한 판을 띄운다. 다시 하기는 같은 난이도의 새 판이다 */
const MinesweeperScreen: GameScreen = function MinesweeperScreen({ host }) {
  const [playing, setPlaying] = useState<{ id: DifficultyId; run: number } | null>(null);
  const backToSelect = useCallback(() => setPlaying(null), []);

  if (playing) {
    return (
      <MinesweeperPlay
        key={`${playing.id}-${playing.run}`}
        host={host}
        difficultyId={playing.id}
        onSelect={backToSelect}
        onRetry={() => setPlaying({ id: playing.id, run: playing.run + 1 })}
      />
    );
  }
  return (
    <DifficultyPicker
      coins={host.coins()}
      gear={minesweeperGear(host)}
      record={host.record}
      onExit={host.exit}
      onStart={(id) => setPlaying({ id, run: 0 })}
    />
  );
};

export default MinesweeperScreen;

/** 한 판 — 상태는 useGame 하나가 갖고, 조각들은 그 값만 받아 그린다 */
function MinesweeperPlay({
  host,
  difficultyId,
  onSelect,
  onRetry,
}: {
  host: GameHost;
  difficultyId: DifficultyId;
  onSelect: () => void;
  onRetry: () => void;
}) {
  const game = useGame(host, difficultyId, onSelect);
  const { diff, tiles, map, gear, phase, result, ended, showResult } = game;
  const insets = useSafeArea();

  return (
    <div
      className="ms-play"
      style={
        {
          paddingTop: insets.top + NAV_BAR_OFFSET,
          '--ms-bg': map.bg,
          '--ms-closed': tiles.closed,
          '--ms-closed-edge': tiles.closedEdge,
          '--ms-open': tiles.open,
          '--ms-open-edge': tiles.openEdge,
          '--ms-ink': map.ink,
          '--ms-ink-sub': map.inkSub,
          '--ms-coin-ink': MINESWEEPER_COIN.ink,
        } as CSSProperties
      }
    >
      <Hud
        phase={phase}
        ended={ended}
        levelName={diff.name}
        seconds={game.seconds}
        minesLeft={game.minesLeft}
        shields={gear.shield}
        shieldsLeft={game.shieldsLeft}
        coins={game.coins}
        onSelect={onSelect}
        onPause={game.pause}
      />

      {map.motif && (
        <ArcadeIcon map={MINESWEEPER_ICONS[map.motif]} size={128} className="ms-motif" />
      )}
      <BoardView
        board={game.board}
        diff={diff}
        pattern={tiles.pattern}
        effect={gear.effect}
        phase={phase}
        shaking={game.shaking}
        openDelays={game.openDelays}
        toast={game.toast}
        flagMode={game.flagMode}
        onAct={game.act}
      />

      <Toolbar
        ended={ended}
        hasResult={result !== null}
        flagMode={game.flagMode}
        bottomInset={insets.bottom}
        onFlagMode={game.setFlagMode}
        onShowResult={() => game.setShowResult(true)}
        onRetry={onRetry}
      />

      {phase === 'paused' && <PauseDialog seconds={game.seconds} coins={game.coins} onResume={game.resume} onQuit={game.quit} />}

      {ended && result && showResult && !game.celebrated && result.unlocks.length > 0 && (
        <UnlockCelebration
          notices={result.unlocks.map((n) => ({ icon: MINESWEEPER_ICON, name: n.name, headline: n.headline }))}
          onDone={() => game.setCelebrated(true)}
        />
      )}

      {ended && result && showResult && (
        <ResultDialog result={result} levelName={diff.name} onRetry={onRetry} onHide={() => game.setShowResult(false)} onSelect={onSelect} />
      )}
    </div>
  );
}
