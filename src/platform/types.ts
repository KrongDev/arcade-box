/**
 * 플랫폼 모듈 — 앱이 돌아가는 곳(폰 앱, 브라우저)마다 달라지는 기능의 모양.
 * 앱 코드는 이 인터페이스만 알고, 구현은 실행 중에 고른다(platform/index.ts).
 * 결제와 광고는 아직 없다 (3번 작업에서 더한다). 화면에는 그 버튼이 없다.
 */

export type PlatformKind = 'android' | 'ios' | 'web';

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** 키-값 저장소 (기기에 남는다) */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** 진동 종류 — 플랫폼마다 가까운 진동으로 바꾼다 */
export type HapticKind =
  | 'tickWeak'
  | 'tap'
  | 'tickMedium'
  | 'softMedium'
  | 'basicWeak'
  | 'basicMedium'
  | 'success'
  | 'error'
  | 'wiggle'
  | 'confetti';

export interface Platform {
  kind: PlatformKind;
  storage: KeyValueStore;
  haptic(kind: HapticKind): void;
  safeArea: {
    get(): Insets;
    subscribe(listener: (insets: Insets) => void): () => void;
  };
  /** 뒤로 가기(폰의 뒤로 버튼, 브라우저는 Esc 키). 해제 함수를 돌려준다 */
  onBack(handler: () => void): () => void;
  /** 앱이 뒤에 있다가 앞으로 돌아올 때. 뒤에 있던 시간(ms)을 준다 */
  onResume(handler: (awayMs: number) => void): () => void;
  /** 앱 닫기 */
  exit(): void;
  /** 네이티브 앱 버전 (예: '2.0.0'). 브라우저는 '0.0.0' */
  appVersion(): Promise<string>;
  openStore(): void;
}
