import { Capacitor, registerPlugin } from '@capacitor/core';
import { kakaoAccountWith, type KakaoPlugin } from '../kakao.ts';
import type { KakaoAccountFns } from '../types.ts';

/**
 * 폰의 카카오 로그인 — 우리 안드로이드 부품 `KakaoLogin`을 쓰는 유일한 곳 (광고·카카오 설계 5.2).
 * 부품은 껍데기 안에 있어(android/…/kakao/KakaoLoginPlugin.kt) npm 묶음이 없다: 이름으로 얻는다.
 * 부품이 없는 껍데기(2.0.0)와 카카오 키가 빈 껍데기(부품을 등록하지 않는다)는 `isPluginAvailable`이 거짓이라 null이다 → 버튼이 없다
 */
const KakaoLogin = registerPlugin<KakaoPlugin>('KakaoLogin');

export function nativeKakao(appKey: string): KakaoAccountFns | null {
  if (!Capacitor.isPluginAvailable('KakaoLogin')) return null;
  return kakaoAccountWith(KakaoLogin, appKey);
}
