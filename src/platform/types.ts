/**
 * 플랫폼 모듈 — 앱이 돌아가는 곳(폰 앱, 브라우저)마다 달라지는 기능의 모양.
 * 앱 코드는 이 인터페이스만 알고, 구현은 실행 중에 고른다(platform/index.ts).
 * 결제는 아직 없다. 화면에는 그 버튼이 없다.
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

/**
 * 보상형 광고 (광고·카카오 설계 5.1). 폰은 애드몹 부품(native/), 브라우저와 부품이 없는 껍데기(2.0.0)는 없다(null).
 * 보상은 부품이 "보상을 줘도 된다"(earned reward)고 알린 뒤에만 청한다
 */
export interface RewardedAds {
  /** 켤 때 한 번. 동의(UMP)를 확인하고 필요하면 창을 띄운 뒤 광고를 준비한다 */
  prepare(): Promise<void>;
  /** 보상형 광고를 보여 준다. 끝까지 봐서 보상을 받을 수 있으면 'earned', 끝까지 안 보고 닫으면 'dismissed', 못 불러오면 'unavailable' */
  showRewarded(): Promise<'earned' | 'dismissed' | 'unavailable'>;
  /**
   * 광고 개인정보 설정 (UMP의 개인정보 옵션). 동의가 필요한 곳(유럽 등)에서만 required가 참이고, 그때만 설정에 입구를 둔다.
   * 한국은 거짓이다. 없으면(개발용 가짜 광고) 입구가 없다. required는 던지지 않는다
   */
  privacyOptions?: { required(): Promise<boolean>; show(): Promise<void> };
}

/**
 * 카카오 로그인 창을 띄워 OpenID Connect ID 토큰을 받는다 (광고·카카오 설계 5.2). nonce는 서버가 준 일회용 값이고 토큰에 들어간다.
 * 사용자가 닫으면 'canceled'. 그 밖의 실패는 던진다 (카카오의 글은 싣지 않는다). 받은 토큰은 서버에 보내고 나면 놓는다
 */
export type KakaoSignInFn = (nonce: string) => Promise<{ idToken: string } | 'canceled'>;

export interface KakaoAccountFns {
  signIn: KakaoSignInFn;
  /** 로그아웃: 카카오 토큰을 지운다. 실패해도 우리 로그아웃은 끝난다 */
  signOut(): Promise<void>;
}

/**
 * 묶음 갈아 끼우기 (스펙 5.2·5.4). 폰은 `@capawesome/capacitor-live-update`(native/updater.ts), 브라우저는 없다(null).
 * 묶음 ID는 버전을 글로 쓴 것이다 ('26112701'). 들어 있던 묶음에는 ID가 없다(null).
 */
export interface Updater {
  /** 지금 돌고 있는 받은 묶음. 들어 있던 묶음이면 null */
  currentBundleId(): Promise<string | null>;
  downloadedBundleIds(): Promise<string[]>;
  /**
   * 주소에서 받아 SHA-256을 확인하고 풀어 둔다 (확인은 부품이 한다: 다르면 버리고 실패).
   * 실패하면 DownloadError를 던진다. 받는 도중에 앱이 꺼지면 부품이 다음에 켤 때 반쯤 받은 것을 지운다
   */
  download(input: { bundleId: string; url: string; sha256: string; onProgress(received: number, total: number): void }): Promise<void>;
  /** 다음에 뜰 묶음. null이면 들어 있던 묶음 */
  setNext(bundleId: string | null): Promise<void>;
  /** 웹을 다시 띄워 다음 묶음을 적용한다 */
  reload(): Promise<void>;
  /** 켜졌다고 알린다. 받은 묶음이 10초 안에 알리지 않으면 부품이 들어 있던 묶음으로 되돌린다 */
  ready(): Promise<void>;
  remove(bundleId: string): Promise<void>;
}

/**
 * 묶음 받기 실패. corrupt: 받은 파일의 해시가 다르거나 압축 형식이 틀려 풀 수 없음 (같은 버전에서 세 번이면 실패로 적는다).
 * 그 밖의 실패(연결 끊김, 시간 넘김, 429, 5xx, 공간 부족, 권한, 모르는 오류)는 모두 network이고 세지 않는다
 */
export class DownloadError extends Error {
  readonly kind: 'corrupt' | 'network';
  constructor(kind: 'corrupt' | 'network') {
    super(kind === 'corrupt' ? '받은 묶음 파일이 깨졌어요' : '묶음을 받지 못했어요');
    this.name = 'DownloadError';
    this.kind = kind;
  }
}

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
  /** 네이티브 앱의 빌드 번호 (안드로이드 versionCode, 아이폰 CFBundleVersion). 브라우저는 '0' */
  appBuild(): Promise<string>;
  openStore(): void;
  /**
   * 구글 로그인 창. 못 쓰는 곳이면 null이고 화면은 그 버튼을 숨긴다 (스펙 5.4).
   * 켤 때 설정값을 받아 정해진다 (`configureAccounts`): 안드로이드는 부품, 브라우저는 개발용 로그인을 켠 빌드에서만,
   * 아이폰은 부품이 nonce를 넣지 못해(서버가 받지 않는다) null이다
   */
  googleSignIn: GoogleSignInFn | null;
  /**
   * 구글 로그인 부품이 기억한 로그인 상태를 지운다 (로그아웃·계정 삭제 뒤, 다음 로그인에서 계정을 다시 고르게).
   * 부품의 로그인 창을 쓸 때만 있고(googleSignIn과 함께 켤 때 정한다) 그 밖에는 null이다. 실패하면 던진다 (부품의 글은 싣지 않는다)
   */
  googleSignOut: (() => Promise<void>) | null;
  /**
   * 카카오 로그인. 못 쓰는 곳이면 null이고 화면은 그 버튼을 숨긴다: 키가 비었거나 부품이 없는 껍데기(2.0.0), 아이폰.
   * 브라우저는 개발용 로그인을 켠 빌드에서만 있다. 켤 때 설정값을 받아 정해진다 (`configureAccounts`)
   */
  kakao: KakaoAccountFns | null;
  /** 보상형 광고. 브라우저와 부품이 없는 껍데기(2.0.0)는 null이고 화면은 광고 카드를 숨긴다. 켤 때 정해진다 (`configureAds`) */
  ads: RewardedAds | null;
  /** 묶음 갈아 끼우기. 브라우저는 null (받지 않고 지금 묶음으로 연다) */
  updater: Updater | null;
}
