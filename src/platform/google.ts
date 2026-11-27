import type { GoogleSignInFn } from './types.ts';

/**
 * 폰의 구글 로그인 창을 부품(`@capawesome/capacitor-google-sign-in`)에 잇는 틀. 부품은 `native/google.ts`가 넣어 준다
 * (부품을 가져오는 곳은 그 파일 하나다). 여기는 부품을 모르고 모양만 안다 (node --test로 확인한다).
 *
 * - 처음 누를 때 한 번 웹 클라이언트 ID로 initialize한다. 실패하면 다음 누름에 다시 한다
 * - 웹 클라이언트 ID가 비어 있으면 부품을 부르지 않고 `not_configured`로 실패한다 (화면이 알아볼 수 있게. 지어낸 ID를 넣지 않는다)
 * - 받은 것에서 ID 토큰만 꺼낸다. 이메일·이름·사진 주소는 꺼내지 않는다 (스펙 5.11)
 * - 사용자가 창을 닫으면 'canceled'. 폰에 Google 계정이 없으면 code 'no_account'. 그 밖의 실패는 부품의 글을 버리고 우리 글로 던진다 (글에 계정 정보가 들었을 수 있다)
 */

/** 부품에서 쓰는 만큼의 모양 */
export interface GooglePlugin {
  initialize(options: { clientId: string }): Promise<void>;
  signIn(options?: { nonce?: string }): Promise<{ idToken: string }>;
}

/** 부품이 "사용자가 닫음"에 주는 코드 (부품의 ErrorCode.SignInCanceled) */
const SIGN_IN_CANCELED = 'SIGN_IN_CANCELED';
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
      const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
      if (code === SIGN_IN_CANCELED) return 'canceled';
      if (code === NO_CREDENTIAL) throw failure('no_account', '이 폰에 Google 계정이 없어요');
      throw failure('sign_in_failed', '구글 로그인을 하지 못했어요');
    }
  };
}
