import { onLocalReset, onMe } from '../sync/index.ts';
import { createStore, type Store } from '../ui/store.ts';

/**
 * 출석과 광고 보상의 오늘 상태 (스펙 5.8). 받았는지는 서버가 준 값과 서버 날짜로만 정한다:
 * 기기 시계를 하루 앞으로 돌려도 버튼이 다시 켜지지 않는다 (Review Focus 5).
 */
export interface RewardState {
  attendanceClaimedToday: boolean;
  adRewardsLeft: number;
  /** 이 상태를 알려 준 서버 날짜 */
  date: string | null;
}

const INITIAL: RewardState = { attendanceClaimedToday: false, adRewardsLeft: 0, date: null };

export const rewardStore: Store<RewardState> = createStore<RewardState>(INITIAL);

/** 출석·광고 보상의 오늘 상태를 내 상태에 잇는다 (bindReward가 출석 요청 키와 함께 부른다) */
export function bindRewardStore(): () => void {
  const offs = [
    // 켤 때 저장값으로 편 것은 어느 날의 것인지 모른다 (date null). 출석은 연결돼야 받으니 화면은 받은 뒤의 값을 쓴다
    onMe((me, meta) =>
      rewardStore.set({ attendanceClaimedToday: me.rewards.attendanceClaimedToday, adRewardsLeft: me.rewards.adRewardsLeft, date: meta.cached ? null : me.serverDate }),
    ),
    onLocalReset(() => rewardStore.set(INITIAL)),
  ];
  return () => {
    for (const off of offs) off();
  };
}
