import type { PlatformKind } from './types.ts';

/** Capacitor.getPlatform()이 준 값으로 플랫폼 종류를 고른다. 폰('android', 'ios')이 아니면 모두 브라우저다 */
export function pickKind(capacitorPlatform: string): PlatformKind {
  return capacitorPlatform === 'android' || capacitorPlatform === 'ios' ? capacitorPlatform : 'web';
}
