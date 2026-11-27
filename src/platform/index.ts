import { capacitorPlatform, createNativePlatform } from './native';
import { pickKind } from './pick.ts';
import type { Platform } from './types.ts';
import { webPlatform } from './web.ts';

/**
 * 지금 기기의 플랫폼. 묶음은 안드로이드·아이폰·브라우저가 모두 같은 것을 받으므로 실행 중에 고른다:
 * 폰이면 Capacitor 구현(native/), 브라우저(개발)면 브라우저 구현(web.ts).
 * 앱 코드는 @capacitor/*를 직접 부르지 않고 이 객체만 쓴다.
 */
const kind = pickKind(capacitorPlatform());

export const platform: Platform = kind === 'web' ? webPlatform : createNativePlatform(kind);

export type { HapticKind, Insets, KeyValueStore, Platform, PlatformKind } from './types.ts';
