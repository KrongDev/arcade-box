import type { KakaoAccountFns } from './types.ts';

/**
 * 폰의 카카오 로그인을 우리 안드로이드 부품 `KakaoLogin`(android/…/kakao/KakaoLoginPlugin.kt)에 잇는 틀 (광고·카카오 설계 5.2).
 * 부품은 `native/kakao.ts`가 넣어 준다. 여기는 부품을 모르고 모양만 안다 (node --test로 확인한다).
 *
 * - 부품은 카카오톡이 있으면 카카오톡으로, 없거나 카카오톡 로그인이 실패하면 카카오 계정(웹)으로 로그인한다. 어느 쪽이든 서버가 준 nonce를 넣어
 *   OpenID Connect ID 토큰을 받는다. 부품은 받은 카카오 토큰을 기기에 남기지 않는다 (SDK가 저장한 토큰을 바로 지운다)
 * - 받은 것에서 ID 토큰만 꺼낸다. 사용자가 닫으면(거절 코드 canceled) 'canceled', 그 밖의 실패는 우리 글로 던진다 (카카오의 글은 싣지 않는다)
 * - 키가 비었으면 null이다 (껍데기는 키가 비면 부품을 등록하지 않는다: MainActivity)
 */

/** 부품에서 쓰는 만큼의 모양 */
export interface KakaoPlugin {
  /** 사용자가 닫으면 code 'canceled'로 거절한다 */
  signIn(options: { nonce: string }): Promise<{ idToken: string }>;
  signOut(): Promise<void>;
}

function failure(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

export function kakaoAccountWith(plugin: KakaoPlugin | null, appKey: string): KakaoAccountFns | null {
  if (plugin === null || appKey.trim() === '') return null;
  return {
    async signIn(nonce) {
      let result: { idToken?: unknown };
      try {
        result = await plugin.signIn({ nonce });
      } catch (error) {
        const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
        if (code === 'canceled') return 'canceled';
        throw failure('sign_in_failed', '카카오 로그인을 하지 못했어요');
      }
      if (typeof result?.idToken !== 'string' || result.idToken === '') throw failure('sign_in_failed', '카카오 로그인을 하지 못했어요');
      return { idToken: result.idToken };
    },
    async signOut() {
      try {
        await plugin.signOut();
      } catch {
        throw failure('sign_out_failed', '카카오 로그아웃을 하지 못했어요');
      }
    },
  };
}
