import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { platform } from '../platform';
import { API_BASE, ApiError, api as serverApi, clearSession, initApi, type RunReport, type ServerSnapshot } from './api';
import { ATTENDANCE_COINS, GAMES, type GameId } from './registry';
import { setHapticEnabled } from '../ui/haptic';
import { newlyUnlocked } from './progression';
import { eraseLocalSave, loadSave, persistSave, todayKey, type SaveData, type Settings } from './save';
import { setSoundEnabled } from '../ui/sound/engine';
import { getItem, slotKey } from './catalog';
import { isOwned } from './equipped';
import { SaveContext, type BuyResult, type ClearResult, type SaveApi, type ScoreResult } from './save-context';
import { SyncEngine, type SyncOp, type SyncStatus } from './sync';

const GAME_ID_SET = new Set<string>(GAMES.map((g) => g.id));

/** 서버 스냅샷을 기기 저장 형식에 덮어쓴다 */
function applySnapshot(cur: SaveData, snap: ServerSnapshot): SaveData {
  const today = todayKey();
  return {
    ...cur,
    coins: { ...snap.coins },
    best: { ...snap.best },
    bestTime: { ...snap.bestTime },
    bestScore: { ...snap.bestScore },
    cleared: [...snap.cleared],
    unlocked: snap.unlocked.filter((g): g is GameId => GAME_ID_SET.has(g)),
    owned: [...snap.owned],
    equipped: { ...snap.equipped },
    settings: { ...snap.settings },
    lastAttendance: snap.attendanceClaimedToday ? today : cur.lastAttendance === today ? null : cur.lastAttendance,
  };
}

async function loadQueue(key: string): Promise<SyncOp[]> {
  try {
    const raw = await platform.storage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as SyncOp[]) : [];
  } catch {
    return [];
  }
}

async function saveQueue(key: string, queue: SyncOp[]): Promise<void> {
  // 저장 실패 시 다음 실행에서 큐가 비어 있을 수 있다 — 서버 스냅샷이 다시 맞춘다
  await platform.storage.setItem(key, JSON.stringify(queue));
}

export function SaveProvider({ children }: { children: ReactNode }) {
  const [save, setSave] = useState<SaveData | null>(null);
  const [serverStatus, setServerStatus] = useState<SyncStatus>('off');
  const latest = useRef<SaveData | null>(null);
  const syncRef = useRef<SyncEngine | null>(null);
  const queueKeyRef = useRef<string | null>(null);
  /** 내 기록을 지우는 중이면 기기에 다시 저장하지 않는다 (지운 데이터가 되살아나지 않게) */
  const erasingRef = useRef(false);
  const enqueue = useCallback((op: SyncOp) => syncRef.current?.enqueue(op), []);

  useEffect(() => {
    let alive = true;
    void loadSave().then((saved) => {
      if (!alive) return;
      let loaded = saved;
      // 개발 서버 전용: 주소 뒤에 ?unlock=all 을 붙이면 모든 게임·난이도를 열어 둔다
      if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('unlock') === 'all') {
        loaded = {
          ...saved,
          unlocked: GAMES.map((g) => g.id),
          cleared: Array.from(new Set([...saved.cleared, 'minesweeper.easy', 'minesweeper.normal'])),
        };
      }
      latest.current = loaded;
      setSave(loaded);
      // 읽으며 고친 값(새로 열린 게임 등)을 바로 저장해 둔다
      persistSave(loaded);

      // 서버 주소가 있으면 뒤에서 로그인하고 동기화한다. 실패해도 기기 저장만으로 계속한다
      if (!API_BASE) return;
      const queueKey = 'arcade-box.queue.anon';
      queueKeyRef.current = queueKey;
      void initApi().then(() => {
        if (!alive) return;
        const engine = new SyncEngine({
          api: serverApi,
          isRetryable: (err) => err instanceof ApiError && err.retryable,
          isTooFast: (err) => err instanceof ApiError && err.code === 'too_fast',
          loadQueue: () => loadQueue(queueKey),
          saveQueue: (q) => saveQueue(queueKey, q),
          localSave: () => latest.current,
          onSnapshot: (snap) => {
            const cur = latest.current;
            if (!cur || erasingRef.current) return;
            const next = applySnapshot(cur, snap);
            latest.current = next;
            setSave(next);
            persistSave(next);
          },
          onStatus: setServerStatus,
          schedule: (fn, ms) => window.setTimeout(fn, ms),
        });
        syncRef.current = engine;
        void engine.start();
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  // 앱이 다시 보이면 밀린 변경을 보낸다
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden) void syncRef.current?.kick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const commit = useCallback((next: SaveData) => {
    if (erasingRef.current) return;
    latest.current = next;
    setSave(next);
    persistSave(next);
  }, []);

  const addCoins = useCallback(
    (gameId: GameId, amount: number) => {
      const cur = latest.current;
      if (!cur || amount <= 0) return;
      commit({ ...cur, coins: { ...cur.coins, [gameId]: (cur.coins[gameId] ?? 0) + amount } });
    },
    [commit],
  );

  const recordScore = useCallback(
    (gameId: GameId, score: number): ScoreResult => {
      const cur = latest.current;
      if (!cur) return { isBest: false, best: score, newlyUnlocked: [] };
      const prevBest = cur.best[gameId] ?? 0;
      const best = Math.max(prevBest, score);
      const next = { ...cur, best: { ...cur.best, [gameId]: best } };
      const opened = newlyUnlocked(next);
      commit({ ...next, unlocked: [...cur.unlocked, ...opened] });
      return { isBest: score > prevBest && score > 0, best, newlyUnlocked: opened };
    },
    [commit],
  );

  const recordClear = useCallback(
    (stageKey: string, seconds: number): ClearResult => {
      const cur = latest.current;
      if (!cur) return { isBest: false, best: seconds, firstClear: false, newlyUnlocked: [] };
      const prev = cur.bestTime[stageKey];
      const best = prev === undefined ? seconds : Math.min(prev, seconds);
      const firstClear = !cur.cleared.includes(stageKey);
      const next = {
        ...cur,
        cleared: firstClear ? [...cur.cleared, stageKey] : cur.cleared,
        bestTime: { ...cur.bestTime, [stageKey]: best },
      };
      const opened = newlyUnlocked(next);
      commit({ ...next, unlocked: [...cur.unlocked, ...opened] });
      return { isBest: prev === undefined || seconds < prev, best, firstClear, newlyUnlocked: opened };
    },
    [commit],
  );

  const recordStageScore = useCallback(
    (stageKey: string, score: number) => {
      const cur = latest.current;
      if (!cur) return { isBest: false, best: score };
      const prev = cur.bestScore[stageKey] ?? 0;
      if (score > prev) commit({ ...cur, bestScore: { ...cur.bestScore, [stageKey]: score } });
      return { isBest: score > prev && score > 0, best: Math.max(prev, score) };
    },
    [commit],
  );

  const buyItem = useCallback(
    (itemId: string): BuyResult => {
      const cur = latest.current;
      const item = getItem(itemId);
      if (!cur || !item || item.price.type !== 'coin') return 'unavailable';
      if (isOwned(cur, item)) return 'owned';
      const balance = cur.coins[item.game] ?? 0;
      if (balance < item.price.amount) return 'insufficient';
      commit({
        ...cur,
        coins: { ...cur.coins, [item.game]: balance - item.price.amount },
        owned: [...cur.owned, item.id],
        equipped: { ...cur.equipped, [slotKey(item.game, item.slot)]: item.id },
      });
      enqueue({ kind: 'buy', itemId: item.id });
      return 'ok';
    },
    [commit, enqueue],
  );

  const equipItem = useCallback(
    (itemId: string) => {
      const cur = latest.current;
      const item = getItem(itemId);
      if (!cur || !item || !isOwned(cur, item)) return;
      commit({ ...cur, equipped: { ...cur.equipped, [slotKey(item.game, item.slot)]: item.id } });
      enqueue({ kind: 'equip', itemId: item.id });
    },
    [commit, enqueue],
  );

  const updateSettings = useCallback(
    (patch: Partial<Settings>) => {
      const cur = latest.current;
      if (!cur) return;
      commit({ ...cur, settings: { ...cur.settings, ...patch } });
      enqueue({ kind: 'settings', patch });
    },
    [commit, enqueue],
  );

  // 설정을 효과음·진동 모듈에 반영한다
  useEffect(() => {
    if (!save) return;
    setSoundEnabled(save.settings.sound);
    setHapticEnabled(save.settings.haptic);
  }, [save]);

  const claimAttendance = useCallback(
    (gameId: GameId) => {
      const cur = latest.current;
      if (!cur || cur.lastAttendance === todayKey()) return;
      commit({
        ...cur,
        lastAttendance: todayKey(),
        coins: { ...cur.coins, [gameId]: (cur.coins[gameId] ?? 0) + ATTENDANCE_COINS },
      });
      enqueue({ kind: 'attendance', gameId });
    },
    [commit, enqueue],
  );

  /**
   * 내 기록 지우기. 서버 기록을 먼저 지우고, 성공하면 기기 저장 데이터·동기화 큐·세션을 지운다.
   * 서버를 못 지웠으면 기기도 그대로 둔다 — 기기만 지우면 다음 연결 때 서버 기록이 다시 내려온다.
   * 성공하면 true. 화면은 앱을 다시 불러와 처음 상태로 시작한다.
   */
  const eraseRecords = useCallback(async (): Promise<boolean> => {
    const cur = latest.current;
    if (!cur || erasingRef.current) return false;
    erasingRef.current = true;
    const engine = syncRef.current;
    // 지우는 사이에 밀린 변경이 서버로 다시 올라가지 않게 동기화부터 멈춘다
    await engine?.stop();
    if (API_BASE) {
      try {
        await serverApi.deleteMe();
      } catch {
        erasingRef.current = false;
        engine?.resume();
        return false;
      }
    }
    await eraseLocalSave();
    if (queueKeyRef.current) await platform.storage.removeItem(queueKeyRef.current);
    if (API_BASE) await clearSession();
    return true;
  }, []);

  /** 한 판 결과를 서버에 보낸다 (기기 반영은 addCoins·recordScore·recordClear가 이미 했다) */
  const submitRun = useCallback((report: RunReport) => enqueue({ kind: 'run', report }), [enqueue]);

  const api = useMemo<SaveApi | null>(
    () =>
      save
        ? {
            save,
            addCoins,
            recordScore,
            recordClear,
            recordStageScore,
            buyItem,
            equipItem,
            updateSettings,
            canClaimAttendance: save.lastAttendance !== todayKey(),
            claimAttendance,
            submitRun,
            eraseRecords,
            serverStatus,
          }
        : null,
    [
      save,
      addCoins,
      recordScore,
      recordClear,
      recordStageScore,
      buyItem,
      equipItem,
      updateSettings,
      claimAttendance,
      submitRun,
      eraseRecords,
      serverStatus,
    ],
  );

  if (!api) return <div className="canvas" aria-busy="true" />;
  return <SaveContext.Provider value={api}>{children}</SaveContext.Provider>;
}
