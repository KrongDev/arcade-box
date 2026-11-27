import { base64url, randomBytes, type ApiClient, type SessionGrant } from '../api/index.ts';
import type { KeyValueStore } from '../platform/types.ts';

/**
 * 손님 세션 (스펙 5.6). 기기 비밀값(256비트 난수)과 세션 토큰은 `platform.secrets`에만 둔다:
 * 일반 저장소(`platform.storage`), 로그, 오류 글에 넣지 않는다. 세션 객체를 글로 바꿔도 토큰이 나오지 않게 닫힌 값으로 든다.
 * 기기 시계를 믿지 않으므로 세션이 끝나는 시각을 보고 미리 버리지 않는다: 서버가 401을 주면 그때 다시 받는다.
 */

export interface Session {
  /** 저장된 세션을 읽는다 (깨져 있으면 없는 것으로 본다) */
  load(): Promise<void>;
  token(): string | null;
  userId(): string | null;
  /** 세션이 없으면 손님으로 받는다. 연결이 없거나 비밀값 저장소를 쓰지 못하면 false (던지지 않는다) */
  ensure(): Promise<boolean>;
  /**
   * 401을 받았을 때 같은 비밀값으로 다시 받는다. 동시에 불러도 서버에는 한 번만 간다.
   * staleToken(실패한 요청이 쓴 토큰)을 주면, 그사이 세션이 이미 바뀌었을 때 다시 받지 않고 참을 준다
   */
  renew(staleToken?: string | null): Promise<boolean>;
  /** 새 세션으로 바꾼다 (구글 연결 충돌을 정리한 뒤) */
  adopt(next: SessionGrant): Promise<void>;
  /** 새 비밀값으로 새 손님이 될 준비: 세션과 비밀값을 지운다 */
  reset(): Promise<void>;
}

export interface SessionDeps {
  secrets: KeyValueStore;
  /** `POST /v2/auth/guest` (손님 등록·재로그인) */
  guest: (deviceSecret: string) => Promise<SessionGrant>;
  randomSecret: () => string;
}

/** 비밀값 저장소의 키 */
export const SECRET_KEYS = {
  deviceSecret: 'arcade-box.device-secret',
  session: 'arcade-box.session',
} as const;

/** 서버가 받는 기기 비밀값의 모양 (`server/src/account/rules.ts`의 parseDeviceSecret) */
const DEVICE_SECRET = /^[A-Za-z0-9_-]{43,128}$/;

/** 기기 비밀값: 256비트 난수를 base64url로 적은 43자 */
export function newDeviceSecret(bytes: (n: number) => Uint8Array = randomBytes): string {
  return base64url(bytes(32));
}

/** 손님 등록을 서버에 보내는 함수 (createSession의 guest 자리) */
export function guestLogin(api: ApiClient): (deviceSecret: string) => Promise<SessionGrant> {
  return (deviceSecret) => api.post<SessionGrant>('/v2/auth/guest', { deviceSecret });
}

/** 저장된 세션을 읽는다. 모양이 틀리면 null */
export function readSession(raw: string | null): SessionGrant | null {
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw) as Partial<SessionGrant> | null;
    if (!v || typeof v !== 'object' || typeof v.userId !== 'string' || typeof v.token !== 'string' || typeof v.expiresAt !== 'string') return null;
    if (v.userId === '' || v.token === '') return null;
    return { userId: v.userId, token: v.token, expiresAt: v.expiresAt };
  } catch {
    return null;
  }
}

export function createSession(deps: SessionDeps): Session {
  const { secrets } = deps;
  let current: SessionGrant | null = null;
  let inflight: Promise<boolean> | null = null;
  /**
   * 세션을 바꾼 횟수 (adopt, reset). 계정이 바뀌기 전에 출발한 손님 로그인의 답은 쓰지 않는다:
   * 쓰면 로그아웃·삭제한 계정이나 이어 하기 전의 손님 세션으로 되돌아간다 (스펙 5.6)
   */
  let generation = 0;

  /**
   * 기기 비밀값. 없거나 모양이 틀리면 새로 만들어 저장한다.
   * 저장소를 읽지 못하면 던진다: 새 비밀값으로 덮으면 원래 손님 계정을 잃는다 (읽기 실패는 잠깐일 수 있다).
   * 새 비밀값을 저장하지 못해도 던진다: 저장 못 한 비밀값으로 만든 손님은 다음에 켤 때 주인 없는 계정이 된다.
   */
  async function deviceSecret(): Promise<string> {
    const stored = await secrets.getItem(SECRET_KEYS.deviceSecret);
    if (stored !== null && DEVICE_SECRET.test(stored)) return stored;
    const fresh = deps.randomSecret();
    await secrets.setItem(SECRET_KEYS.deviceSecret, fresh);
    if ((await secrets.getItem(SECRET_KEYS.deviceSecret)) !== fresh) throw new Error('기기 비밀값을 저장하지 못했어요');
    return fresh;
  }

  async function store(next: SessionGrant): Promise<void> {
    current = next;
    await secrets.setItem(SECRET_KEYS.session, JSON.stringify(next));
  }

  /** 세션이 바뀐다: 진행 중인 손님 로그인은 잊는다 (그 답은 login이 버린다) */
  function switched(): void {
    generation++;
    inflight = null;
  }

  /** 손님으로 세션을 받는다. 겹쳐 부르면 진행 중인 것을 함께 기다린다 */
  function login(): Promise<boolean> {
    if (inflight) return inflight;
    const started = generation;
    let attempt: Promise<boolean> | null = null;
    attempt = (async () => {
      try {
        const secret = await deviceSecret();
        if (started !== generation) return false;
        const next = await deps.guest(secret);
        // 그사이 세션이 바뀌었다 (이어 하기, 로그아웃, 삭제): 앞 계정의 세션으로 덮지 않는다
        if (started !== generation) return false;
        await store(next);
        return true;
      } catch {
        // 연결 없음, 서버 오류, 비밀값 저장소 문제. 무엇이든 세션 없이 계속하고 다음에 다시 받는다
        return false;
      } finally {
        if (inflight === attempt) inflight = null;
      }
    })();
    inflight = attempt;
    return attempt;
  }

  return {
    async load() {
      try {
        current = readSession(await secrets.getItem(SECRET_KEYS.session));
      } catch {
        current = null;
      }
    },
    token: () => current?.token ?? null,
    userId: () => current?.userId ?? null,
    async ensure() {
      if (current) return true;
      return login();
    },
    async renew(staleToken) {
      if (inflight) return inflight;
      if (staleToken !== undefined && current !== null && current.token !== staleToken) return true;
      current = null;
      return login();
    },
    async adopt(next) {
      switched();
      await store(next);
    },
    async reset() {
      switched();
      current = null;
      await secrets.removeItem(SECRET_KEYS.session);
      await secrets.removeItem(SECRET_KEYS.deviceSecret);
    },
  };
}
