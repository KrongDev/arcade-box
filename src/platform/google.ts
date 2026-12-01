import type { GoogleSignInFn } from './types.ts';

/**
 * 폰의 구글 로그인 창을 부품(`@capawesome/capacitor-google-sign-in`)에 잇는 틀. 부품은 `native/google.ts`가 넣어 준다
 * (부품을 가져오는 곳은 그 파일 하나다). 여기는 부품을 모르고 모양만 안다 (node --test로 확인한다).
 *
 * - 처음 누를 때 한 번 웹 클라이언트 ID로 initialize한다. 실패하면 다음 누름에 다시 한다
 * - 웹 클라이언트 ID가 비어 있으면 부품을 부르지 않고 `not_configured`로 실패한다 (화면이 알아볼 수 있게. 지어낸 ID를 넣지 않는다)
 * - 받은 것에서 ID 토큰만 꺼낸다. 이메일·이름·사진 주소는 꺼내지 않는다 (스펙 5.11)
 * - 사용자가 창을 닫으면 'canceled'. 폰에 Google 계정이 없으면 code 'no_account'. 그 밖의 실패는 부품의 글을 버리고 우리 글로 던진다 (글에 계정 정보가 들었을 수 있다)
 * - Google Play 서비스는 설정 오류도 취소로 알린다 (11-30: Android OAuth 클라이언트가 없을 때 `[16] Account reauth failed.`).
 *   부품은 이때 원래 글을 실어 SIGN_IN_CANCELED를 준다. 그래서 취소는 사용자가 닫을 때 오는 글일 때만 'canceled'이고,
 *   그 밖의 취소는 'sign_in_failed'로 던진다 (화면이 안내 글을 보인다). 부품의 글은 가르는 데만 쓰고 싣지 않는다
 */

/** 부품에서 쓰는 만큼의 모양 */
export interface GooglePlugin {
  initialize(options: { clientId: string }): Promise<void>;
  signIn(options?: { nonce?: string }): Promise<{ idToken: string }>;
  signOut(): Promise<void>;
}

/** 부품이 "사용자가 닫음"에 주는 코드 (부품의 ErrorCode.SignInCanceled) */
const SIGN_IN_CANCELED = 'SIGN_IN_CANCELED';
/**
 * 사용자가 직접 닫았을 때 SIGN_IN_CANCELED에 실려 오는 글. 대소문자, 끝의 마침표, Google Play 서비스의 상태 번호 머리(`[16] `, `16: `)는 보지 않는다.
 * 글이 비어도 사용자가 닫은 것이다. 설정 오류도 같은 번호 16(CANCELED)으로 오므로 번호가 아니라 글로 가른다 (11-30: "[16] Account reauth failed.")
 * - 부품 0.1.4 `CustomExceptions.SIGN_IN_CANCELED`: "The user canceled the sign-in flow." (Credential Manager가 글 없이 취소를 줄 때)
 * - androidx credentials-play-services-auth 1.5.0 (안드로이드 14 아래): 창이 RESULT_CANCELED로 닫히면 "activity is cancelled by the user."
 * - 안드로이드 14 이상 Credential Manager: 고르는 창을 닫으면 "User cancelled the selector" (안드로이드 15 GetRequestSession.onUiCancellation)
 * - Google Play 서비스의 로그인 창(GoogleSignInActivity)을 뒤로 버튼으로 닫으면 "[16] Cancelled by user." (12-01 에뮬레이터, 안드로이드 15)
 */
const USER_CLOSED = ['the user canceled the sign-in flow', 'activity is cancelled by the user', 'user cancelled the selector', 'cancelled by user', 'canceled by user'];

function closedByUser(message: unknown): boolean {
  const text = typeof message === 'string' ? message.trim().replace(/^(?:\[\d+\]|\d+:)\s*/, '').replace(/\.$/, '').toLowerCase() : '';
  return text === '' || USER_CLOSED.includes(text);
}

/** 부품이 "이 폰에 Google 계정이 없음"에 주는 코드 (ErrorCode.NoCredentialAvailable, 안드로이드) */
const NO_CREDENTIAL = 'NO_CREDENTIAL_AVAILABLE';

function failure(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

export function googleSignInWith(plugin: GooglePlugin, clientId: string): GoogleSignInFn {
  let initialized: Promise<void> | null = null;
  return async (nonce) => {
    if (clientId.trim() === '') throw failure('not_configured', '구글 로그인 설정(googleWebClientId)이 비어 있어요');
    initialized ??= plugin.initialize({ clientId }).catch((error: unknown) => {
      initialized = null;
      throw error;
    });
    try {
      await initialized;
    } catch {
      throw failure('init_failed', '구글 로그인을 준비하지 못했어요');
    }
    try {
      const result = await plugin.signIn({ nonce });
      if (typeof result?.idToken !== 'string' || result.idToken === '') throw failure('no_token', '구글 로그인에서 토큰을 받지 못했어요');
      return { idToken: result.idToken };
    } catch (error) {
      const { code, message } = typeof error === 'object' && error !== null ? (error as { code?: unknown; message?: unknown }) : { code: undefined, message: undefined };
      if (code === SIGN_IN_CANCELED && closedByUser(message)) return 'canceled';
      if (code === NO_CREDENTIAL) throw failure('no_account', '이 폰에 Google 계정이 없어요');
      throw failure('sign_in_failed', '구글 로그인을 하지 못했어요');
    }
  };
}

/**
 * 구글 로그아웃 (앱에서 로그아웃·계정 삭제할 때). 부품이 기억한 로그인 상태를 지워 다음 로그인에서 계정을 다시 고르게 한다.
 * 실패하면 부품의 글을 버리고 우리 글로 던진다 (부르는 쪽은 기다리지 않고 실패도 무시한다: account/link.ts)
 */
export function googleSignOutWith(plugin: GooglePlugin): () => Promise<void> {
  return async () => {
    try {
      await plugin.signOut();
    } catch {
      throw failure('sign_out_failed', '구글 로그아웃을 하지 못했어요');
    }
  };
}
