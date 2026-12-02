import { ApiError, type AdRewardAnswer } from '../api/index.ts';
import { markMeStale, onDropped, onLocalReset, onMe, onSent } from '../sync/index.ts';
import { createStore, type Store } from '../ui/store.ts';

/**
 * 출석과 광고 보상의 오늘 상태 (스펙 5.8). 받았는지는 서버가 준 값과 서버 날짜로만 정한다:
 * 기기 시계를 하루 앞으로 돌려도 버튼이 다시 켜지지 않는다 (Review Focus 5).
 */
export interface RewardState {
  attendanceClaimedToday: boolean;
  adRewardsLeft: number;
  /** 광고 한 번에 받는 코인 (서버 설정값, 화면의 "광고 보고 100코인") */
  adRewardCoins: number;
  /** 이 상태를 알려 준 서버 날짜 */
  date: string | null;
}

const INITIAL: RewardState = { attendanceClaimedToday: false, adRewardsLeft: 0, adRewardCoins: 100, date: null };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const rewardStore: Store<RewardState> = createStore<RewardState>(INITIAL);

/** 출석·광고 보상의 오늘 상태를 내 상태에 잇는다 (bindReward가 출석 요청 키와 함께 부른다) */
export function bindRewardStore(): () => void {
  const offs = [
    // 켤 때 저장값으로 편 것은 어느 날의 것인지 모른다 (date null). 출석은 연결돼야 받으니 화면은 받은 뒤의 값을 쓴다
    onMe((me, meta) =>
      rewardStore.set({
        attendanceClaimedToday: me.rewards.attendanceClaimedToday,
        adRewardsLeft: me.rewards.adRewardsLeft,
        adRewardCoins: me.rewards.adRewardCoins,
        date: meta.cached ? null : me.serverDate,
      }),
    ),
    // 광고 보상의 답: 남은 횟수는 서버의 답이다. 다시 보낸 답(그때의 값)이나 그사이 다른 쓰기가 낀 답은 쓰지 않고 내 상태를 다시 받는다
    onSent((op, answer, meta) => {
      if (op.kind !== 'ad_reward') return;
      const a = answer as Partial<AdRewardAnswer> | null;
      if (!a || a.replayed === true || meta?.fresh === false || !isNum(a.left)) return markMeStale();
      const left = a.left;
      rewardStore.set((s) => ({ ...s, adRewardsLeft: left }));
    }),
    // 하루 한도의 답이면 오늘은 더 없다 (버린 뒤 대기열이 내 상태를 다시 받는다)
    onDropped((op, error) => {
      if (op.kind === 'ad_reward' && error instanceof ApiError && error.code === 'daily_limit') rewardStore.set((s) => ({ ...s, adRewardsLeft: 0 }));
    }),
    onLocalReset(() => rewardStore.set(INITIAL)),
  ];
  return () => {
    for (const off of offs) off();
  };
}
