import type { Me } from '../../src/api/index.ts';

/** 테스트용 내 상태 (서버 `GET /v2/me`의 모양) */
export function sampleMe(over: Partial<Me> = {}): Me {
  return {
    userId: '11111111-1111-4111-8111-111111111111',
    providers: ['guest'],
    balance: 0,
    owned: [],
    equipped: [],
    settings: { sound: true, haptic: true },
    rewards: { attendanceClaimedToday: false, adRewardsLeft: 0, adRewardCoins: 100 },
    runCoins: { earnedToday: 0, limit: 1500 },
    boards: {},
    serverDate: '2026-11-27',
    ...over,
  };
}
