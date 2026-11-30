import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, type ApiClient } from '../../src/api/index.ts';
import { fetchLeaderboard } from '../../src/play/index.ts';

/** 순위표 (표 K10): GET /v2/leaderboards/:boardId. 연결이 있어야 보인다 */

const api = (answer: (path: string) => Promise<unknown>, seen: string[] = []): ApiClient => {
  const no = () => Promise.reject(new Error('부르지 않는다'));
  return {
    async get<T>(path: string, opts?: { auth?: boolean }) {
      seen.push(`${path}${opts?.auth ? ' auth' : ''}`);
      return (await answer(path)) as T;
    },
    post: no,
    put: no,
    del: no,
  };
};

test('fetchLeaderboard: 위쪽 순위와 내 순위. 모양이 틀린 줄은 버린다', async () => {
  const seen: string[] = [];
  const answer = {
    board: { id: 'minesweeper.easy', label: '초급', ordering: 'higher' },
    top: [
      { rank: 1, name: '용감한 너구리', value: 900, me: false },
      { rank: 2, name: '빠른 수달', value: 800, me: true },
      { rank: 'x', name: 3, value: null },
    ],
    mine: { rank: 2, value: 800 },
    extra: true,
  };
  const got = await fetchLeaderboard(api(async () => answer, seen), 'minesweeper.easy');
  assert.deepEqual(got, {
    kind: 'ready',
    data: {
      top: [
        { rank: 1, name: '용감한 너구리', value: 900, me: false },
        { rank: 2, name: '빠른 수달', value: 800, me: true },
      ],
      mine: { rank: 2, value: 800 },
    },
  });
  // 로그인했으면 내 순위가 오도록 세션을 붙인다. 순위표 ID는 주소에 맞게 적는다
  assert.deepEqual(seen, ['/v2/leaderboards/minesweeper.easy auth']);
});

test('fetchLeaderboard: 연결이 없으면 offline, 그 밖의 실패와 모양이 틀린 답은 error', async () => {
  assert.deepEqual(await fetchLeaderboard(api(() => Promise.reject(new ApiError(0, 'network', 'x'))), 'pinball'), { kind: 'offline' });
  assert.deepEqual(await fetchLeaderboard(api(() => Promise.reject(new ApiError(404, 'unknown_board', 'x'))), 'pinball'), { kind: 'error' });
  assert.deepEqual(await fetchLeaderboard(api(async () => '<html>'), 'pinball'), { kind: 'error' });
  assert.deepEqual(await fetchLeaderboard(api(async () => ({ top: [], mine: null })), 'pinball'), { kind: 'ready', data: { top: [], mine: null } });
});
