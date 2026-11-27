import { platform } from '../platform';
import { newlyUnlocked } from './progression';
import { GAMES, type GameId } from './registry';

/**
 * 기기에만 저장되는 진행 데이터. 게임별·항목별로 나눠 두어 v2에서 서버로
 * 그대로 옮길 수 있게 한다.
 */
export interface SaveData {
  version: 1;
  /** 게임별 코인 — 코인은 같은 게임의 아이템에만 쓴다 */
  coins: Partial<Record<GameId, number>>;
  /** 게임별 최고 점수 */
  best: Partial<Record<GameId, number>>;
  /** 열린 게임 */
  unlocked: GameId[];
  /** 마지막 출석 보상 날짜 (YYYY-MM-DD, 기기 시간 기준) */
  lastAttendance: string | null;
  /** 깬 단계 (예: minesweeper.easy) — 게임 안 난이도 잠금 해제에 쓴다 */
  cleared: string[];
  /** 단계별 최단 클리어 시간(초) */
  bestTime: Partial<Record<string, number>>;
  /** 지뢰찾기 난이도별 최고 점수 (순위표 값) */
  bestScore: Partial<Record<string, number>>;
  /** 코인으로 산 아이템 ID (기본 아이템은 따로 저장하지 않는다) */
  owned: string[];
  /** 슬롯별 장착 아이템 ID (예: { 'pinball.table': 'pinball.table.sunset' }) */
  equipped: Partial<Record<string, string>>;
  settings: Settings;
}

export interface Settings {
  sound: boolean;
  haptic: boolean;
}

/** 기기 저장 데이터의 키 */
const SAVE_KEY = 'arcade-box.save.v1';

/** 기기 저장 데이터를 지운다 (내 기록 지우기) */
export async function eraseLocalSave(): Promise<void> {
  await removeRaw(SAVE_KEY);
}

export function createDefaultSave(): SaveData {
  return {
    version: 1,
    coins: {},
    best: {},
    unlocked: GAMES.filter((g) => g.unlock === null).map((g) => g.id),
    lastAttendance: null,
    cleared: [],
    bestTime: {},
    bestScore: {},
    owned: [],
    equipped: {},
    settings: { sound: true, haptic: true },
  };
}

/** 기기 저장소 (플랫폼 저장소가 실패를 삼킨다 — 저장 실패는 플레이를 막지 않는다) */
// 옛 저장은 읽기 실패를 없는 것으로 본다 (지금 동작 그대로. Task 13에서 지운다)
const readRaw = (key: string): Promise<string | null> => platform.storage.getItem(key).catch(() => null);
const writeRaw = (key: string, value: string): Promise<void> => platform.storage.setItem(key, value);
const removeRaw = (key: string): Promise<void> => platform.storage.removeItem(key);

export async function loadSave(): Promise<SaveData> {
  const base: SaveData = createDefaultSave();
  const raw = await readRaw(SAVE_KEY);
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const loaded: SaveData = {
      version: 1,
      coins: { ...parsed.coins },
      best: { ...parsed.best },
      unlocked: Array.from(new Set([...base.unlocked, ...(parsed.unlocked ?? [])])),
      lastAttendance: parsed.lastAttendance ?? null,
      cleared: Array.from(new Set(parsed.cleared ?? [])),
      bestTime: { ...parsed.bestTime },
      bestScore: { ...parsed.bestScore },
      owned: Array.from(new Set(parsed.owned ?? [])),
      equipped: { ...parsed.equipped },
      settings: { ...base.settings, ...parsed.settings },
    };
    // 잠금 조건이 새로 생긴 게임(예: 벽돌깨기)은 이미 조건을 채운 저장 데이터면 바로 연다
    return { ...loaded, unlocked: [...loaded.unlocked, ...newlyUnlocked(loaded)] };
  } catch {
    return base;
  }
}

export function persistSave(save: SaveData): void {
  void writeRaw(SAVE_KEY, JSON.stringify(save));
}

export function todayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
