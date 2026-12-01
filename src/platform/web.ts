import { cssSafeArea, onWindowOnline, STORE_URL } from './common.ts';
import type { KeyValueStore, Platform } from './types.ts';

/**
 * 브라우저 구현 (개발용 `npm run dev`). 저장은 localStorage, 앞뒤 전환은 visibilitychange로 한다.
 * 진동은 없고, 뒤로 가기는 Esc 키로 흉내 낸다.
 */

const storage: KeyValueStore = {
  // 읽기 실패는 던진다 (없는 것과 가르려고). 쓰기 실패는 플레이를 막지 않는다
  async getItem(key) {
    return window.localStorage.getItem(key);
  },
  async setItem(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // 저장 실패는 플레이를 막지 않는다
    }
  },
  async removeItem(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // 무시
    }
  },
};

/**
 * 비밀값 저장소 — 브라우저는 개발용이라 localStorage에 그대로 둔다 (암호화하지 않는다).
 * 폰은 native/secrets.ts의 키 저장소를 쓴다. 일반 저장소와 키가 겹치지 않게 앞에 붙이고, 실패는 던진다.
 */
const SECRET_PREFIX = 'arcade-box.dev-secret.';
const secrets: KeyValueStore = {
  async getItem(key) {
    return window.localStorage.getItem(SECRET_PREFIX + key);
  },
  async setItem(key, value) {
    window.localStorage.setItem(SECRET_PREFIX + key, value);
  },
  async removeItem(key) {
    window.localStorage.removeItem(SECRET_PREFIX + key);
  },
};

export const webPlatform: Platform = {
  kind: 'web',
  storage,
  secrets,

  haptic() {
    // 브라우저에는 진동이 없다
  },

  safeArea: cssSafeArea,

  onBack(handler) {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') handler();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  },

  onOnline: onWindowOnline,

  onResume(handler) {
    let hiddenAt: number | null = document.hidden ? Date.now() : null;
    const onChange = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
      } else if (hiddenAt !== null) {
        // 벽시계로 잰다. 뒤에 있는 동안 기기 시간이 뒤로 가면 0으로 본다
        const away = Math.max(0, Date.now() - hiddenAt);
        hiddenAt = null;
        handler(away);
      }
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  },

  exit() {
    // 브라우저 탭은 닫지 않는다
  },

  appVersion: async () => '0.0.0',

  appBuild: async () => '0',

  openStore() {
    window.open(STORE_URL, '_blank', 'noopener');
  },

  // 브라우저에는 구글 로그인 창이 없다. 개발용 로그인을 켠 빌드에서만 켤 때 채운다 (platform/index.ts)
  googleSignIn: null,
  googleSignOut: null,
  // 브라우저에는 카카오 로그인 창도 광고도 없다. 카카오는 개발용 로그인을 켠 빌드에서만, 광고는 개발 서버에서 가짜를 끼울 때만 켤 때 채운다
  kakao: null,
  ads: null,

  // 브라우저는 묶음을 갈아 끼우지 않는다 (지금 묶음으로 연다)
  updater: null,
};
