import { ApiError } from '../api/index.ts';
import type { RewardedAds } from '../platform/types.ts';
import { onDropped, onSent, type QueueOp, type SyncQueue } from '../sync/index.ts';
import { rewardStore } from './store.ts';

/**
 * 광고 보고 코인 받기 (광고·카카오 설계 5.1, 계획 Task 4). 사용자가 누를 때만 보상형 광고를 보여 주고,
 * 부품이 "끝까지 봤다"(earned)고 알린 뒤에만 보상을 청한다. 보상은 보내기 대기열의 `ad_reward` 항목이라
 * 끊겨도 같은 키로 기기에 남았다가 연결되면 한 번만 들어간다 (서버가 같은 키를 알아본다).
 * 하루 횟수(3번)와 코인(100)은 서버 값이다. 하루 한도(`429 daily_limit`)와 꺼 둔 스위치(`403 feature_off`)는 대기열이 버린다.
 */

export type AdRewardResult =
  /** 서버가 받았다. coins는 서버가 준 코인 (출석처럼 보상 창을 띄운다) */
  | { kind: 'done'; coins: number }
  /** 끝까지 봤는데 연결 문제로 아직 못 보냈다. 연결되면 들어간다 ("연결되면 100코인이 들어가요") */
  | { kind: 'queued'; coins: number }
  /** 끝까지 안 보고 닫았다 (아무 말 없이 돌아간다) */
  | { kind: 'dismissed' }
  /** 광고를 불러오지 못했다 */
  | { kind: 'unavailable' }
  /** 쓰는 도중 서버 스위치를 꺼서 서버가 받지 않았다 (403 feature_off). 화면은 카드를 숨기고 AD_OFF_NOTICE를 잠깐 보여 준다 */
  | { kind: 'off' }
  /** 오늘은 다 받았다 (429 daily_limit) */
  | { kind: 'limit' };

/** 메인 화면의 광고 카드 모양: 숨김, 볼 수 있음, 연결 없음, 오늘 다 받음 */
export type AdView = 'show' | 'hidden' | 'offline' | 'done-today';

/**
 * 광고 카드를 어떻게 그릴지 (설계 5.1의 2번). 부품이 없거나(브라우저, 2.0.0) 서버 스위치가 꺼져 있으면 그리지 않는다.
 * 연결이 없으면 오늘 남은 횟수를 믿을 수 없어(켤 때 편 어제의 값일 수 있다) 연결 안내가 먼저다
 */
export function canWatchAd(state: { featureOn: boolean; hasAds: boolean; online: boolean; left: number }): AdView {
  if (!state.featureOn || !state.hasAds) return 'hidden';
  if (!state.online) return 'offline';
  if (state.left <= 0) return 'done-today';
  return 'show';
}

export interface AdRewardDeps {
  ads: RewardedAds;
  queue: SyncQueue;
  newKey: () => string;
  /** 받을 것으로 보여 줄 코인 (내 상태의 adRewardCoins) */
  coins: number;
}

/**
 * 광고를 보여 주고 끝까지 봤으면 보상을 대기열로 보낸다. 서버의 답까지 기다린다 (연결 문제면 기다리지 않고 queued).
 * 이 항목이 어떻게 됐는지는 대기열의 알림(onSent, onDropped)으로 안다: 보내는 고리가 앞의 항목과 함께 보낼 수 있어서다.
 * 던지지 않는다
 */
export async function watchAdForCoins(deps: AdRewardDeps): Promise<AdRewardResult> {
  let shown: 'earned' | 'dismissed' | 'unavailable';
  try {
    shown = await deps.ads.showRewarded();
  } catch {
    shown = 'unavailable';
  }
  if (shown === 'dismissed') return { kind: 'dismissed' };
  if (shown !== 'earned') return { kind: 'unavailable' };

  const op: QueueOp = { kind: 'ad_reward', key: deps.newKey(), coins: deps.coins };
  const mine = (o: QueueOp) => o.kind === 'ad_reward' && o.key === op.key;
  const seen: { answer?: unknown; dropped?: unknown; sent?: true; gone?: true } = {};
  const offs = [
    onSent((o, answer) => {
      if (!mine(o)) return;
      seen.sent = true;
      seen.answer = answer;
    }),
    onDropped((o, error) => {
      if (!mine(o)) return;
      seen.gone = true;
      seen.dropped = error;
    }),
  ];
  try {
    // 끝까지 본 광고는 이미 쓴 몫이다: 서버의 답(또는 다시 받은 내 상태)이 오기 전에도 남은 횟수에서 뺀다
    rewardStore.set((s) => ({ ...s, adRewardsLeft: Math.max(0, s.adRewardsLeft - 1) }));
    deps.queue.enqueue(op);
    await deps.queue.flush();
  } finally {
    for (const off of offs) off();
  }

  if (seen.sent) {
    const coins = (seen.answer as { coins?: unknown } | null)?.coins;
    return { kind: 'done', coins: typeof coins === 'number' && Number.isSafeInteger(coins) && coins >= 0 ? coins : deps.coins };
  }
  if (seen.gone) {
    const error = seen.dropped;
    if (error instanceof ApiError && error.code === 'daily_limit') return { kind: 'limit' };
    if (error instanceof ApiError && error.status === 403 && error.code === 'feature_off') return { kind: 'off' };
    return { kind: 'unavailable' };
  }
  return { kind: 'queued', coins: deps.coins };
}

/** 쓰는 도중 서버 스위치를 꺼 광고 보상을 받지 못했을 때의 글 (서버의 403 feature_off 글과 같다) */
export const AD_OFF_NOTICE = '지금은 광고 보상을 받을 수 없어요';

/** 오늘 남은 횟수와 광고 한 번의 코인 (rewardStore) */
export interface AdCounts {
  left: number;
  coins: number;
}

/**
 * 광고 카드의 글 (계획 Task 4의 화면 글). 누른 결과의 안내(notice)가 있으면 평소 줄 대신 보인다.
 * 끝까지 안 보고 닫은 것(dismissed)과 받은 것(done: 보상 창이 뜬다)은 안내가 없다. alert는 실패 안내라서 읽어 줄 것인지
 */
export function adRewardLines(view: Exclude<AdView, 'hidden'>, counts: AdCounts, notice: AdRewardResult | null): { title: string; desc: string; alert: boolean } {
  const title = `광고 보고 ${counts.coins.toLocaleString('ko-KR')}코인`;
  if (notice?.kind === 'unavailable') return { title, desc: '지금은 광고를 불러올 수 없어요. 잠시 뒤 다시 해 주세요', alert: true };
  if (notice?.kind === 'limit') return { title, desc: '오늘은 다 받았어요', alert: true };
  if (notice?.kind === 'queued') return { title, desc: `연결되면 ${notice.coins.toLocaleString('ko-KR')}코인이 들어가요`, alert: false };
  if (view === 'offline') return { title, desc: '인터넷에 연결되면 볼 수 있어요', alert: false };
  if (view === 'done-today') return { title, desc: '내일 다시 받을 수 있어요', alert: false };
  return { title, desc: `오늘 ${counts.left}번 남았어요`, alert: false };
}
