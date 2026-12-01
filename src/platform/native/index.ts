import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Preferences } from '@capacitor/preferences';
import { appInfoOnce } from '../app-info.ts';
import { cssSafeArea, onWindowOnline, STORE_URL } from '../common.ts';
import type { HapticKind, KakaoAccountFns, KeyValueStore, Platform, RewardedAds } from '../types.ts';
import { secureSecrets } from './secrets.ts';
import { nativeUpdater } from './updater.ts';

export { nativeGoogleSignIn, nativeGoogleSignOut } from './google.ts';

/**
 * 폰의 보상형 광고 자리 (광고·카카오 계획 Task 6에서 애드몹 부품 `native/ads.ts`로 채운다).
 * 부품이 없는 껍데기(2.0.0)처럼 지금은 늘 null이라 광고 카드가 그려지지 않는다
 */
export function nativeAds(_unitId: string): RewardedAds | null {
  return null;
}

/** 폰의 카카오 로그인 자리 (같은 계획 Task 6에서 우리 부품 `KakaoLogin`의 `native/kakao.ts`로 채운다). 지금은 늘 null */
export function nativeKakao(_appKey: string): KakaoAccountFns | null {
  return null;
}

/**
 * 폰 앱 플랫폼(Capacitor) — @capacitor/*를 쓰는 유일한 곳.
 * 화면 방향은 AndroidManifest의 screenOrientation="portrait"로 고정한다.
 */

/** Capacitor가 알려 주는 지금 플랫폼 ('android', 'ios', 'web') */
export function capacitorPlatform(): string {
  try {
    return Capacitor.getPlatform();
  } catch {
    return 'web';
  }
}

const storage: KeyValueStore = {
  // 읽기 실패는 던진다 (없는 것과 가르려고). 쓰기 실패는 플레이를 막지 않는다
  async getItem(key) {
    return (await Preferences.get({ key })).value ?? null;
  },
  async setItem(key, value) {
    try {
      await Preferences.set({ key, value });
    } catch {
      // 저장 실패는 플레이를 막지 않는다
    }
  },
  async removeItem(key) {
    try {
      await Preferences.remove({ key });
    } catch {
      // 무시
    }
  },
};

/** 진동 종류를 폰의 진동으로 바꾼다 */
function vibrate(kind: HapticKind): Promise<void> {
  switch (kind) {
    case 'success':
    case 'confetti':
      return Haptics.notification({ type: NotificationType.Success });
    case 'error':
      return Haptics.notification({ type: NotificationType.Error });
    case 'wiggle':
      return Haptics.notification({ type: NotificationType.Warning });
    case 'tickMedium':
    case 'softMedium':
    case 'basicMedium':
      return Haptics.impact({ style: ImpactStyle.Medium });
    case 'tickWeak':
    case 'tap':
    case 'basicWeak':
      return Haptics.impact({ style: ImpactStyle.Light });
  }
}

/** 앱 버전·빌드 번호: 한 번 묻고 함께 쓴다 (App.getInfo) */
const appInfo = appInfoOnce(() => App.getInfo());

export function createNativePlatform(kind: 'android' | 'ios'): Platform {
  return {
    kind,
    storage,
    secrets: secureSecrets,

    haptic(type) {
      void vibrate(type).catch(() => undefined);
    },

    safeArea: cssSafeArea,

    onBack(handler) {
      const listener = App.addListener('backButton', () => handler());
      return () => {
        void listener.then((l) => l.remove()).catch(() => undefined);
      };
    },

    onOnline: onWindowOnline,

    onResume(handler) {
      let hiddenAt: number | null = null;
      const listener = App.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) {
          hiddenAt = Date.now();
        } else if (hiddenAt !== null) {
          // 벽시계로 잰다. 뒤에 있는 동안 기기 시간이 뒤로 가면 0으로 본다
          const away = Math.max(0, Date.now() - hiddenAt);
          hiddenAt = null;
          handler(away);
        }
      });
      return () => {
        void listener.then((l) => l.remove()).catch(() => undefined);
      };
    },

    exit() {
      void App.exitApp().catch(() => undefined);
    },

    appVersion: () => appInfo.version(),

    appBuild: () => appInfo.build(),

    openStore() {
      // Capacitor는 앱 밖 주소를 시스템(스토어 앱·브라우저)으로 연다
      window.open(STORE_URL, '_blank');
    },

    // 켤 때 설정값을 받아 정한다 (platform/index.ts의 configureAccounts)
    googleSignIn: null,
    googleSignOut: null,
    // 켤 때 설정값을 받아 정한다 (platform/index.ts의 configureAccounts·configureAds). 부품이 없는 껍데기에서는 null 그대로다
    kakao: null,
    ads: null,

    updater: nativeUpdater,
  };
}
