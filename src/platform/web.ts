import { cssSafeArea, STORE_URL } from './common.ts';
import type { KeyValueStore, Platform } from './types.ts';

/**
 * 브라우저 구현 (개발용 `npm run dev`). 저장은 localStorage, 앞뒤 전환은 visibilitychange로 한다.
 * 진동은 없고, 뒤로 가기는 Esc 키로 흉내 낸다.
 */

const storage: KeyValueStore = {
  async getItem(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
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

export const webPlatform: Platform = {
  kind: 'web',
  storage,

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

  openStore() {
    window.open(STORE_URL, '_blank', 'noopener');
  },
};
