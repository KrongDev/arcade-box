import type { RewardedAds } from './types.ts';

/**
 * 개발용 가짜 광고 (개발 서버 `npm run dev`에서만, 주소에 `?ads=earned|dismissed|unavailable`을 붙였을 때).
 * 브라우저에는 애드몹 부품이 없어 메인 화면의 광고 카드를 볼 수 없어서, 정한 결과를 잠깐 뒤에 돌려준다.
 * 운영 빌드에는 들어가지 않는다: main.tsx가 import.meta.env.DEV 아래에서만 만든다 (test/structure/csp.test.ts가 본다).
 */
const RESULTS = ['earned', 'dismissed', 'unavailable'] as const;
type Result = (typeof RESULTS)[number];

export function devRewardedAds(result: string, wait: (ms: number) => Promise<void>): RewardedAds | null {
  if (!(RESULTS as readonly string[]).includes(result)) return null;
  return {
    prepare: async () => undefined,
    async showRewarded() {
      // 광고를 보는 동안처럼 잠깐 기다린다. 개발 서버의 콘솔에만 남긴다 (운영 빌드에 이 글이 없는지 csp 테스트가 본다)
      console.info('[개발용 가짜 광고]', result);
      await wait(600);
      return result as Result;
    },
  };
}
