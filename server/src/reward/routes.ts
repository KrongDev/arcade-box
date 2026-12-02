import { requireFeature } from '../admin/index.ts';
import type { Db } from '../shared/db/index.ts';
import type { Route } from '../shared/http/index.ts';
import { claimAdReward, claimAttendance } from './service.ts';

export interface RewardDeps {
  db: Db;
}

/**
 * 보상 받기 (스펙 5.10). 누가 받는지는 세션에서만 정하고, 날짜는 요청을 받은 시각의 한국 날짜다.
 * 본문은 `{ idempotencyKey? }`다 (비어 있어도 된다). v1이 받던 `gameId`는 보지 않는다: 통일 지갑으로 받는다 (표 D3).
 * 본문을 읽으므로 64KB를 넘으면 413, 깨진 JSON은 400이다.
 */
export function routes(deps: RewardDeps): Route[] {
  const { db } = deps;
  return [
    {
      method: 'POST',
      path: '/v2/me/attendance',
      auth: 'required',
      async handle(ctx) {
        return claimAttendance(db, ctx.session!.userId, ctx.now, await ctx.json());
      },
    },
    {
      // 광고 스위치(ads_enabled)가 꺼져 있으면 본문을 읽기 전에 403 feature_off (광고·카카오 설계 5.5).
      // 앱의 보내기 대기열에 남은 광고 보상도 이 답을 받고 버려진다 (막히지 않는다)
      method: 'POST',
      path: '/v2/me/ad-reward',
      auth: 'required',
      async handle(ctx) {
        await requireFeature(db, 'ads');
        return claimAdReward(db, ctx.session!.userId, ctx.now, await ctx.json());
      },
    },
  ];
}
