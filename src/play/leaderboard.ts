import { ApiError, type ApiClient } from '../api/index.ts';

/**
 * 순위표 (표 K10, 스펙 5.8): GET /v2/leaderboards/:boardId. 이름은 서버가 사용자 ID로 만든 가명이다.
 * 연결이 있어야 보인다 (기기에 두지 않는다). 모양이 틀린 줄은 버린다.
 */
export interface LeaderboardEntry {
  rank: number;
  name: string;
  value: number;
  me: boolean;
}

export interface LeaderboardData {
  top: LeaderboardEntry[];
  /** 내 순위. 로그인하지 않았거나 기록이 없으면 null */
  mine: { rank: number; value: number } | null;
}

export type LeaderboardResult = { kind: 'ready'; data: LeaderboardData } | { kind: 'offline' } | { kind: 'error' };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function readEntry(v: unknown): LeaderboardEntry | null {
  if (!isObj(v) || !isInt(v.rank) || typeof v.name !== 'string' || !isInt(v.value)) return null;
  return { rank: v.rank, name: v.name, value: v.value, me: v.me === true };
}

export async function fetchLeaderboard(api: ApiClient, boardId: string): Promise<LeaderboardResult> {
  let raw: unknown;
  try {
    // 세션을 붙여야 내 순위가 온다 (로그인은 선택이라 세션이 없어도 된다)
    raw = await api.get<unknown>(`/v2/leaderboards/${encodeURIComponent(boardId)}`, { auth: true });
  } catch (error) {
    if (error instanceof ApiError && (error.code === 'network' || error.code === 'bad_response')) return { kind: 'offline' };
    return { kind: 'error' };
  }
  if (!isObj(raw) || !Array.isArray(raw.top)) return { kind: 'error' };
  const top = raw.top.map(readEntry).filter((e): e is LeaderboardEntry => e !== null);
  const mine = isObj(raw.mine) && isInt(raw.mine.rank) && isInt(raw.mine.value) ? { rank: raw.mine.rank, value: raw.mine.value } : null;
  return { kind: 'ready', data: { top, mine } };
}
