import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameHost } from '../contract.ts';
import { useBackButton } from '../../game-kit/useBackButton';
import { useRunOnce } from '../../game-kit/useRunOnce';
import { haptic } from '../../ui/haptic';
import { playSfx } from '../../ui/sound/engine';
import {
  COIN_VALUE,
  DIFFICULTIES,
  chord,
  createBoard,
  flagCount,
  getDifficulty,
  isWon,
  openCell,
  shieldExplosion,
  spreadSteps,
  runStats,
  scoreRun,
  stageKey,
  toggleFlag,
  type Board,
  type DifficultyId,
  type RunStats,
  type ScoreBreakdown,
} from './board';
import { mapLook, minesweeperGear, tileLook } from './gear';
import { revealDuration } from './reveal';
import { playSound } from './sounds';
import { levelUnlock, type LevelUnlock } from './unlock';

/**
 * 지뢰찾기 한 판의 상태와 동작 — 판, 시간, 깃발 방식, 보호, 동전, 결과, 뒤로 버튼.
 * 화면 조각(Hud, BoardView, Toolbar, PauseDialog, ResultDialog)은 이 훅이 주는 값만 받아 그린다.
 * 예전 pages/Minesweeper.tsx의 MinesweeperPlay 본문을 그대로 옮겼고, 저장만 host로 한다.
 */

export type Phase = 'ready' | 'playing' | 'paused' | 'won' | 'lost';

export interface Result {
  won: boolean;
  seconds: number;
  score: ScoreBreakdown;
  bestScore: number;
  isBestScore: boolean;
  /** 받은 코인 (찾은 동전 + 클리어 보너스, 하루 상한을 미리 반영한 값) */
  coins: number;
  /** 하루 상한 때문에 코인을 덜 받았다 */
  capped: boolean;
  /** 이번 판으로 새로 열린 다음 난이도 (새 게임 알림은 없앴다, 표 D2) */
  unlocks: LevelUnlock[];
}

export function useGame(host: GameHost, difficultyId: DifficultyId, onSelect: () => void) {
  const diff = getDifficulty(difficultyId);
  const run = useRunOnce(host);
  const tiles = tileLook(host);
  const map = mapLook(host);
  // 장착 능력·이펙트는 판을 시작할 때 정한다
  const [gear] = useState(() => minesweeperGear(host));

  // 판은 한 판 동안 같은 객체를 고쳐 쓰고, setVersion으로 다시 그린다
  const [board] = useState<Board>(() => createBoard(diff, gear.extraCoins[DIFFICULTIES.indexOf(diff)] ?? 0));
  /** 남은 지뢰 보호, 쓴 횟수 */
  const [shieldsLeft, setShieldsLeft] = useState(gear.shield);
  const shieldsUsed = useRef(0);
  /** 발판 능력으로 생긴 코인 소수점 */
  const coinCarry = useRef(0);
  const phaseRef = useRef<Phase>('ready');
  const clock = useRef({ accumulated: 0, since: null as number | null });
  const coinsRef = useRef(0);
  const toastTimer = useRef<number | undefined>(undefined);

  const [, setVersion] = useState(0);
  const [phase, setPhaseState] = useState<Phase>('ready');
  const [seconds, setSeconds] = useState(0);
  const [coins, setCoins] = useState(0);
  const [flagMode, setFlagMode] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  /** 판이 끝난 뒤 결과 창을 보이는지 — 지뢰를 밟으면 폭발·지뢰 공개 연출을 먼저 보여 준다 */
  const [showResult, setShowResult] = useState(false);
  /** 잠금 해제 연출을 이미 봤는지 (판마다 한 번) */
  const [celebrated, setCelebrated] = useState(false);
  const [shaking, setShaking] = useState(false);
  const fxTimers = useRef<number[]>([]);
  useEffect(() => () => fxTimers.current.forEach((t) => window.clearTimeout(t)), []);
  const later = (fn: () => void, ms: number) => {
    fxTimers.current.push(window.setTimeout(fn, ms));
  };

  const rerender = () => setVersion((v) => v + 1);
  /** 마지막으로 열린 칸들의 등장 지연(ms) — 누른 곳에서 번지듯 열린다 */
  const [openDelays, setOpenDelays] = useState<Map<number, number>>(() => new Map());
  const rippleMs = useRef(0);
  const setPhase = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  }, []);

  const elapsed = () => {
    const c = clock.current;
    return (c.accumulated + (c.since !== null ? performance.now() - c.since : 0)) / 1000;
  };
  const stopClock = () => {
    const c = clock.current;
    if (c.since !== null) {
      c.accumulated += performance.now() - c.since;
      c.since = null;
    }
  };

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 1600);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  /**
   * 판을 마무리한다: 찾은 동전(+클리어 보너스)을 한 번만 지급하고, 점수를 기록하고, 판 결과를 서버에 보낸다 (host.finishRun).
   * 깬 판이면 host가 클리어와 시간을 먼저 적는다. 못 깬 판(지뢰를 밟음·그만하기)도 연 칸과 깃발로 점수가 난다.
   */
  const settle = useCallback(
    (bonus: number, stats: RunStats) => {
      const score = scoreRun(diff, stats);
      const coins = coinsRef.current + bonus;
      const outcome = run.settle({ report: { boardId: stageKey(diff.id), coins, ...stats }, value: score.total });
      return { score, best: { isBest: outcome.isBest, best: outcome.best ?? score.total }, firstClear: outcome.firstClear, coins: outcome.coins, capped: outcome.capped };
    },
    [run, diff],
  );

  const finish = (won: boolean) => {
    stopClock();
    const secs = elapsed();
    setSeconds(secs);
    const stats = runStats(board, won, secs, shieldsUsed.current);
    if (won) {
      const next = DIFFICULTIES.find((d) => d.requires === diff.id);
      const { score, best, firstClear, coins, capped } = settle(diff.clearBonus, stats);
      haptic('confetti', 0);
      playSfx('win');
      setResult({
        won: true,
        seconds: secs,
        score,
        bestScore: best.best,
        isBestScore: best.isBest,
        coins,
        capped,
        unlocks: firstClear && next ? [levelUnlock(next.name)] : [],
      });
      setPhase('won');
      // 마지막 칸들이 번지며 열리는 걸 다 본 뒤 결과를 띄운다
      later(() => setShowResult(true), Math.max(600, rippleMs.current + 350));
    } else {
      const { score, best, coins, capped } = settle(0, stats);
      haptic('error', 0);
      playSound('boom');
      setResult({
        won: false,
        seconds: secs,
        score,
        bestScore: best.best,
        isBestScore: best.isBest,
        coins,
        capped,
        unlocks: [],
      });
      setPhase('lost');
      setShaking(true);
      later(() => setShaking(false), 450);
      later(() => setShowResult(true), revealDuration(board) + 1000);
    }
  };

  const act = (index: number, mode: 'open' | 'flag') => {
    const p = phaseRef.current;
    if (p !== 'ready' && p !== 'playing') return;
    const b = board;
    const cell = b.cells[index];

    if (mode === 'flag' && !cell.open) {
      if (toggleFlag(b, index)) {
        haptic('tap', 0);
        playSound('flag');
        rerender();
      }
      return;
    }

    const wasOpen = b.cells.map((c) => c.open);
    const res = cell.open ? chord(b, index) : openCell(b, index);
    if (res.opened === 0 && !res.boom) return;

    // 누른 칸부터 번지듯 열리도록 칸마다 지연을 준다 (넓게 열릴수록 한 걸음 간격을 줄여 0.75초 안에 끝낸다)
    const fresh = new Set<number>();
    b.cells.forEach((c, i) => {
      if (c.open && !c.mine && !wasOpen[i]) fresh.add(i);
    });
    const steps = spreadSteps(b, [index], fresh);
    let maxStep = 0;
    for (const [i, d] of steps) if (fresh.has(i)) maxStep = Math.max(maxStep, d);
    const stepMs = maxStep > 0 ? Math.min(42, 750 / maxStep) : 0;
    const delays = new Map<number, number>();
    for (const [i, d] of steps) if (fresh.has(i)) delays.set(i, Math.round(d * stepMs));
    setOpenDelays(delays);
    rippleMs.current = maxStep * stepMs;

    if (p === 'ready') {
      clock.current.since = performance.now();
      setPhase('playing');
    }
    // 지뢰를 밟았는데 보호가 남아 있으면 막고 계속한다 (그 판 점수는 깎인다)
    let shielded = false;
    if (res.boom && shieldsLeft > 0) {
      shieldExplosion(b);
      shieldsUsed.current += 1;
      setShieldsLeft((n) => n - 1);
      shielded = true;
      haptic('error', 0);
      playSound('blast');
      setShaking(true);
      later(() => setShaking(false), 450);
      showToast('지뢰 보호가 막았어요 · 이번 판 점수는 30% 깎여요');
    }

    if (res.coins > 0) {
      coinCarry.current += res.coins * COIN_VALUE * (1 + gear.coinValue);
      const gained = Math.floor(coinCarry.current);
      coinCarry.current -= gained;
      coinsRef.current += gained;
      setCoins(coinsRef.current);
      haptic('success', 0);
      playSfx('coin');
      showToast(`동전을 찾았어요 · 코인 +${gained}`);
    } else if (!res.boom) {
      haptic('tickWeak');
      playSound('open');
    }
    // 번지는 동안 '톡톡' 소리를 몇 번 이어 준다
    if (!res.boom && maxStep >= 3) {
      const ticks = Math.min(6, Math.floor(maxStep / 2));
      for (let k = 1; k <= ticks; k++) later(() => playSound('open'), Math.round((rippleMs.current * k) / ticks));
    }

    if (res.boom && !shielded) finish(false);
    else if (isWon(b)) finish(true);
    rerender();
  };

  useEffect(() => {
    if (phase !== 'playing') return;
    const id = window.setInterval(() => setSeconds(elapsed()), 250);
    return () => window.clearInterval(id);
  }, [phase]);

  const pause = useCallback(() => {
    if (phaseRef.current !== 'playing') return;
    stopClock();
    setSeconds(elapsed());
    setPhase('paused');
  }, [setPhase]);

  const resume = useCallback(() => {
    if (phaseRef.current !== 'paused') return;
    clock.current.since = performance.now();
    setPhase('playing');
  }, [setPhase]);

  const quit = useCallback(() => {
    settle(0, runStats(board, false, elapsed(), shieldsUsed.current));
    onSelect();
  }, [onSelect, settle, board]);

  // 뒤로가기: 시작 전이면 난이도 선택으로, 플레이 중이면 일시정지 창, 일시정지 창에서 한 번 더 누르면 그만하기
  // (뒤로가기로 항상 나갈 수 있어야 한다 — 출시 체크리스트·광고 정책)
  const onBack = useCallback(() => {
    const p = phaseRef.current;
    if (p === 'ready') onSelect();
    else if (p === 'playing') pause();
    else if (p === 'paused') quit();
    else if (!showResult) setShowResult(true);
    else onSelect();
  }, [onSelect, pause, quit, showResult]);
  useBackButton(onBack);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) pause();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [pause]);

  const minesLeft = diff.mines - flagCount(board);
  const ended = phase === 'won' || phase === 'lost';

  return {
    diff,
    tiles,
    map,
    gear,
    board,
    phase,
    seconds,
    coins,
    flagMode,
    setFlagMode,
    toast,
    result,
    showResult,
    setShowResult,
    celebrated,
    setCelebrated,
    shaking,
    openDelays,
    shieldsLeft,
    minesLeft,
    ended,
    act,
    pause,
    resume,
    quit,
  };
}
