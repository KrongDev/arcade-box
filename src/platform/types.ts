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

/**
 * 키-값 저장소 (기기에 남는다). getItem의 null은 "저장된 것이 없음"뿐이고, 읽기에 실패하면 던진다:
 * 읽지 못한 것을 없는 것으로 보고 덮어쓰면 못 보낸 판이나 손님 계정을 잃는다.
 */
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

/**
 * 구글 로그인 창을 띄워 ID 토큰을 받는다. nonce는 서버가 준 일회용 값이고 토큰에 들어간다.
 * 사용자가 닫으면 'canceled'. 설정값이 비어 쓸 수 없으면 code가 'not_configured'인 오류를 던진다.
 * 받은 토큰은 서버에 보내고 나면 놓는다 (저장하지 않는다, 스펙 5.11)
 */
export type GoogleSignInFn = (nonce: string) => Promise<{ idToken: string } | 'canceled'>;

export interface Platform {
  kind: PlatformKind;
  /** 보관 자료 (내 상태, 대기열, 목록). 비밀값과 토큰은 넣지 않는다 */
  storage: KeyValueStore;
  /**
   * 비밀값 저장소: 기기 비밀값과 세션 토큰만 둔다. 폰은 안드로이드 키 저장소·아이폰 키체인으로 암호화하고,
   * 브라우저(개발용)는 localStorage다. 일반 저장소와 달리 읽기·쓰기에 실패하면 던진다
   * (읽지 못했다고 없는 것으로 보면 새 비밀값으로 덮어 손님 계정을 잃는다).
   */
  secrets: KeyValueStore;
  haptic(kind: HapticKind): void;
  safeArea: {
    get(): Insets;
    subscribe(listener: (insets: Insets) => void): () => void;
  };
  /** 뒤로 가기(폰의 뒤로 버튼, 브라우저는 Esc 키). 해제 함수를 돌려준다 */
  onBack(handler: () => void): () => void;
  /** 앱이 뒤에 있다가 앞으로 돌아올 때. 뒤에 있던 시간(ms)을 준다 */
  onResume(handler: (awayMs: number) => void): () => void;
  /** 연결이 돌아왔다고 웹뷰·브라우저가 알릴 때 (window의 online 이벤트). 해제 함수를 돌려준다. 알림이 와도 서버에 닿는다는 보장은 없다 */
  onOnline(handler: () => void): () => void;
  /** 앱 닫기 */
  exit(): void;
  /** 네이티브 앱 버전 (예: '2.0.0'). 브라우저는 '0.0.0' */
  appVersion(): Promise<string>;
  openStore(): void;
  /**
   * 구글 로그인 창. 못 쓰는 곳이면 null이고 화면은 그 버튼을 숨긴다 (스펙 5.4).
   * 켤 때 설정값을 받아 정해진다 (`configureGoogleSignIn`): 안드로이드는 부품, 브라우저는 개발용 로그인을 켠 빌드에서만,
   * 아이폰은 부품이 nonce를 넣지 못해(서버가 받지 않는다) null이다
   */
  googleSignIn: GoogleSignInFn | null;
}
