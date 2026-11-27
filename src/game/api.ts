import { platform } from '../platform';
import type { LeaderboardData, RunReport, ServerSnapshot } from './server-types.ts';

export type { LeaderboardData, RunReport, ScoreGameId, ServerSnapshot } from './server-types.ts';

/**
 * 게임 서버 클라이언트 (옛 v1 서버). 지금은 서버에 로그인할 길이 없어서 쓰지 않는다.
 */
/** 게임 서버 주소. 아직 서버에 연결하지 않으므로 null — 기기에만 저장한다 (서버 연결은 v2 api/에서 붙인다) */
export const API_BASE: string | null = null;

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
  /** 네트워크·서버 오류처럼 나중에 다시 보내면 되는 실패 */
  get retryable(): boolean {
    return this.status === 0 || this.status >= 500 || this.code === 'too_fast' || this.code === 'rate_limited';
  }
}

const TIMEOUT_MS = 8000;
let token: string | null = null;
let tokenKey: string | null = null;

/** 기기 저장 데이터를 연 뒤 부른다 */
export async function initApi(): Promise<void> {
  tokenKey = 'arcade-box.session.anon';
  token = await platform.storage.getItem(tokenKey);
}

async function saveToken(value: string | null) {
  token = value;
  if (!tokenKey) return;
  // 토큰을 못 저장하면 다음 실행 때 다시 로그인한다
  if (value) await platform.storage.setItem(tokenKey, value);
  else await platform.storage.removeItem(tokenKey);
}

async function rawFetch(method: string, path: string, body?: unknown, withAuth = true): Promise<unknown> {
  if (!API_BASE) throw new ApiError(0, 'no_server', '서버가 설정되지 않았어요');
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(withAuth && token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(0, 'network', '서버에 연결하지 못했어요');
  } finally {
    window.clearTimeout(timer);
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const d = (data ?? {}) as { error?: string; message?: string };
    throw new ApiError(res.status, d.error ?? `http_${res.status}`, d.message ?? '요청을 처리하지 못했어요');
  }
  return data;
}

/** 이 기기에 저장한 세션 토큰을 지운다 (내 기록 지우기 뒤). 다음 요청 때 새로 로그인한다 */
export function clearSession(): Promise<void> {
  return saveToken(null);
}

/** 로그인. 지금은 로그인할 길이 없어서 늘 실패한다 (손님 계정은 v2 account/에서 붙인다) */
export function login(): Promise<void> {
  return Promise.reject(new ApiError(0, 'no_login', '서버에 로그인할 수 없어요'));
}

/** 인증이 필요한 요청. 토큰이 없거나 만료됐으면 한 번 다시 로그인한다 */
async function authed<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!token) await login();
  try {
    return (await rawFetch(method, path, body)) as T;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      await saveToken(null);
      await login();
      return (await rawFetch(method, path, body)) as T;
    }
    throw err;
  }
}

export const api = {
  me: () => authed<ServerSnapshot>('GET', '/v1/me'),
  /** 서버에 있는 내 기록(코인·기록·아이템·순위표·세션)을 모두 지운다 */
  deleteMe: () => authed<{ deleted: boolean }>('DELETE', '/v1/me'),
  importSave: (save: unknown) => authed<ServerSnapshot>('POST', '/v1/me/import', { save }),
  attendance: (gameId: string) => authed<ServerSnapshot>('POST', '/v1/me/attendance', { gameId }),
  adReward: (gameId: string) => authed<ServerSnapshot>('POST', '/v1/me/ad-reward', { gameId }),
  run: (report: RunReport) => authed<ServerSnapshot>('POST', '/v1/me/runs', report),
  buy: (itemId: string) => authed<ServerSnapshot>('POST', `/v1/me/items/${encodeURIComponent(itemId)}/buy`),
  equip: (itemId: string) => authed<ServerSnapshot>('PUT', '/v1/me/equipped', { itemId }),
  settings: (patch: { sound?: boolean; haptic?: boolean }) => authed<ServerSnapshot>('PUT', '/v1/me/settings', patch),
  leaderboard: (board: string, limit = 20) =>
    authed<LeaderboardData>('GET', `/v1/leaderboards/${encodeURIComponent(board)}?limit=${limit}`),
};
