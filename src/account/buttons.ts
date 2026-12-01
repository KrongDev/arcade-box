import type { KakaoAccountFns } from '../platform/types.ts';
import type { GoogleSignIn, LinkProvider } from './link.ts';
import { PROVIDER_NAME } from './notice.ts';

/**
 * 설정의 계정 묶음에 그릴 로그인 버튼과 이어진 계정의 줄 (광고·카카오 설계 5.2, 계획 Task 5). React 없이 정한다 (node --test로 확인한다).
 * 버튼은 아직 잇지 않은 공급자만, Google 먼저. 손님은 "…로 로그인", 한쪽을 이었으면 다른 쪽은 "…도 연결하기"이고 둘 다 이었으면 없다.
 */

/** 이 기기·빌드에서 쓸 수 있는 로그인 수단 */
export interface SignInChoices {
  google: boolean;
  kakao: boolean;
}

/**
 * 쓸 수 있는 로그인 수단: 로그인 창(부품이나 개발용 로그인)이 있어야 하고, 카카오는 서버 스위치(목록의 features.kakaoLogin)도 켜져 있어야 한다.
 * 부품이 없는 껍데기(2.0.0)는 platform.kakao가 null이라 카카오 버튼이 없다
 */
export function signInChoices(opts: { googleSignIn: GoogleSignIn | null; kakao: KakaoAccountFns | null; kakaoOn: boolean }): SignInChoices {
  return { google: opts.googleSignIn !== null, kakao: opts.kakao !== null && opts.kakaoOn };
}

const ORDER: readonly LinkProvider[] = ['google', 'kakao'];

export function linkButtons(providers: readonly string[], can: SignInChoices): Array<{ provider: LinkProvider; label: string }> {
  const linked = ORDER.filter((p) => providers.includes(p));
  return ORDER.filter((p) => can[p] && !linked.includes(p)).map((provider) => ({
    provider,
    label: linked.length === 0 ? `${PROVIDER_NAME[provider]}로 로그인` : `${PROVIDER_NAME[provider]}도 연결하기`,
  }));
}

/** 이어진 계정을 알리는 줄 ("Google 계정으로 이어져 있어요"), Google 먼저 */
export function linkedLabels(providers: readonly string[]): string[] {
  return ORDER.filter((p) => providers.includes(p)).map((p) => `${PROVIDER_NAME[p]} 계정으로 이어져 있어요`);
}

/** 로그아웃 창의 "기록은 …에 남아 있어요" 자리: 하나만 이었으면 그 계정("Google 계정"), 둘 다 이었으면 "계정" */
export function accountWhere(providers: readonly string[]): string {
  const linked = ORDER.filter((p) => providers.includes(p));
  return linked.length === 1 ? `${PROVIDER_NAME[linked[0]]} 계정` : '계정';
}
