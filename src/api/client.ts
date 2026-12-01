import { ApiError, badResponse, networkError } from './errors.ts';

/**
 * 서버 부르기 공통 (스펙 5.5 `api/`): 주소, 시간 제한, 오류 모양, 세션 토큰.
 * React와 플랫폼을 모른다. fetch와 토큰은 부르는 쪽이 넣어 준다 (node --test로 확인한다).
 */

export interface RequestOpts {
  /**
   * 세션 토큰을 붙인다. 401(세션 없음·끝남)을 받으면 세션을 한 번 다시 받고 같은 요청을 한 번 더 보낸다.
   * 다시 받은 세션도 곧바로 401이면 그 세션으로는 더 다시 받지 않는다 (createApiClient의 refused)
   */
  auth?: boolean;
  timeoutMs?: number;
}

export interface ApiClient {
  get<T>(path: string, opts?: RequestOpts): Promise<T>;
  post<T>(path: string, body?: unknown, opts?: RequestOpts): Promise<T>;
  put<T>(path: string, body?: unknown, opts?: RequestOpts): Promise<T>;
  del<T>(path: string, opts?: RequestOpts): Promise<T>;
}

export interface ApiClientDeps {
  /** 서버 주소 (끝의 /는 없어도 있어도 된다) */
  base: string;
  fetch: typeof fetch;
  /** 지금 세션 토큰. 없으면 null */
  token: () => string | null;
  /**
   * 세션을 다시 받는다 (같은 기기 비밀값으로). 받았으면 참.
   * staleToken은 401을 받은 요청이 쓴 토큰이다: 그사이 다른 요청이 이미 새로 받았으면 다시 받지 않아도 된다
   */
  renew: (staleToken: string | null) => Promise<boolean>;
  /** 요청 하나의 시간 제한. 기본 8초 */
  timeoutMs?: number;
  /**
   * 요청마다 서버에 닿았는지 알린다 (설정의 '기록 저장'이 본다). 서버의 답이면 오류 답이어도 참,
   * 연결 실패·시간 넘김·서버가 아닌 답(공용 와이파이의 로그인 페이지, 앞단의 HTML 오류 페이지)이면 거짓
   */
  onReach?: (reached: boolean) => void;
}

export const DEFAULT_TIMEOUT_MS = 8000;

/** 서버가 세션이 없거나 끝났을 때 주는 코드. 다른 401(`token_invalid`: 구글 ID 토큰을 믿지 못함)은 세션을 다시 받아도 소용없다 */
const SESSION_EXPIRED = 'unauthorized';

/** 세션이 없거나 끝났다는 401인지 */
function sessionExpired(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401 && error.code === SESSION_EXPIRED;
}

function errorOf(status: number, body: unknown): ApiError {
  const error = (body as { error?: Record<string, unknown> } | null)?.error;
  if (!error || typeof error !== 'object' || typeof error.code !== 'string') return badResponse(status);
  const { code, message, ...rest } = error;
  const text = typeof message === 'string' ? message.slice(0, 300) : code;
  // 서버가 함께 준 값(충돌의 양쪽 요약 등)은 그대로 싣는다. 모양은 쓰는 쪽이 확인한다
  return new ApiError(status, code, text, Object.keys(rest).length > 0 ? rest : undefined);
}

export function createApiClient(deps: ApiClientDeps): ApiClient {
  const base = deps.base.replace(/\/+$/, '');

  async function once(method: string, path: string, body: unknown, opts: RequestOpts, token: string | null): Promise<unknown> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token !== null) headers.authorization = `Bearer ${token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    let res: Response;
    let text: string;
    try {
      res = await deps.fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
      text = await res.text();
    } catch {
      // 연결 실패, 시간 넘김, 답을 받다 끊김. 원래 오류의 글은 버린다 (주소나 요청 값이 들어 있을 수 있다)
      deps.onReach?.(false);
      throw networkError();
    } finally {
      clearTimeout(timer);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      deps.onReach?.(false);
      throw badResponse(res.status);
    }
    if (!res.ok) {
      const error = errorOf(res.status, parsed);
      // 오류의 모양이 아닌 JSON(bad_response)은 우리 서버의 답으로 보지 않는다 (link.ts의 unreachable과 같은 기준)
      deps.onReach?.(error.code !== 'bad_response');
      throw error;
    }
    deps.onReach?.(true);
    return parsed;
  }

  /**
   * 다시 받은 세션으로 곧바로 다시 보낸 요청도 401이었던 토큰. 이 토큰으로 401이 오면 다시 받지 않는다:
   * 서버가 새 세션도 받지 않는 것이라 되풀이하면 손님 등록(서버의 세션 행)만 쌓인다 (같은 기기 비밀값이라 사용자는 같다).
   * 세션이 바뀌면(로그아웃·이어 하기의 새 세션, 다음에 켤 때) 그 세션의 401은 다시 받는다
   */
  let refused: string | null = null;

  async function request<T>(method: string, path: string, body: unknown, opts: RequestOpts = {}): Promise<T> {
    const token = opts.auth ? deps.token() : null;
    try {
      return (await once(method, path, body, opts, token)) as T;
    } catch (err) {
      if (!opts.auth || !sessionExpired(err)) throw err;
      if (token !== null && token === refused) throw err;
      // 세션이 끝났다: 같은 기기 비밀값으로 한 번 다시 받고, 받았으면 같은 요청을 한 번만 다시 보낸다
      if (!(await deps.renew(token))) throw err;
      const fresh = deps.token();
      try {
        return (await once(method, path, body, opts, fresh)) as T;
      } catch (again) {
        if (fresh !== null && fresh !== token && sessionExpired(again)) refused = fresh;
        throw again;
      }
    }
  }

  return {
    get: (path, opts) => request('GET', path, undefined, opts),
    post: (path, body, opts) => request('POST', path, body, opts),
    put: (path, body, opts) => request('PUT', path, body, opts),
    del: (path, opts) => request('DELETE', path, undefined, opts),
  };
}

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** 바이트를 base64url(채움 글자 없이)로 적는다 */
export function base64url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = Math.ceil(((Math.min(3, bytes.length - i)) * 8) / 6);
    for (let c = 0; c < chars; c++) out += BASE64URL[(n >> (18 - 6 * c)) & 63];
  }
  return out;
}

/** 이 기기의 안전한 난수 */
export function randomBytes(n: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

/**
 * 다시 보내도 한 번만 반영되게 하는 요청 키: 128비트 난수를 base64url로 적은 22자.
 * 서버의 `^[A-Za-z0-9_-]{8,64}$`에 맞는다.
 */
export function newKey(bytes: (n: number) => Uint8Array = randomBytes): string {
  return base64url(bytes(16));
}
