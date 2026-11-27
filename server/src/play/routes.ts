import type { Db } from '../shared/db/index.ts';
import type { Route } from '../shared/http/index.ts';
import { parseLimit } from './rules.ts';
import { leaderboard, submitRun } from './service.ts';

export interface PlayDeps {
  db: Db;
}

export function routes(deps: PlayDeps): Route[] {
  const { db } = deps;
  return [
    {
      // 판 결과 (스펙 5.9). 누구의 판인지는 세션에서만 정하고, 판의 시각은 요청을 받은 시각이다.
      // 판 사이가 3초라 정상적인 앱은 분당 20번을 넘지 못한다. 다시 보내는 것까지 넉넉히 60번을 받는다
      method: 'POST',
      path: '/v2/me/runs',
      auth: 'required',
      limit: { by: 'user', perMinute: 60 },
      async handle(ctx) {
        return submitRun(db, ctx.session!.userId, await ctx.json(), ctx.now);
      },
    },
    {
      // 순위표 (표 K16). 로그인하지 않아도 보이고, 토큰이 틀리면 로그인하지 않은 것으로 본다
      method: 'GET',
      path: '/v2/leaderboards/:boardId',
      auth: 'optional',
      async handle(ctx) {
        return leaderboard(db, ctx.params.boardId, parseLimit(ctx.query), ctx.session?.userId ?? null);
      },
    },
  ];
}
