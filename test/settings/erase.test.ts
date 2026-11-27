import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, type ApiClient } from '../../src/api/index.ts';
import { eraseMyRecords } from '../../src/settings/index.ts';

/**
 * 내 기록 지우기 (표 K13, 스펙 5.6): 확인 창 → DELETE /v2/me → session.reset() → resetLocal() → session.ensure() → 처음 화면.
 * 대기열에 넣지 않는다: 연결이 없으면 그 자리에서 알리고 아무것도 지우지 않는다.
 */

function setup(answer: () => Promise<unknown>) {
  const calls: string[] = [];
  const no = () => Promise.reject(new Error('부르지 않는다'));
  const api: ApiClient = {
    get: no,
    post: no,
    put: no,
    async del<T>(path: string, opts?: { auth?: boolean }) {
      calls.push(`DELETE ${path}${opts?.auth ? ' auth' : ''}`);
      return (await answer()) as T;
    },
  };
  const deps = {
    api,
    session: {
      async reset() {
        calls.push('session.reset');
      },
      async ensure() {
        calls.push('session.ensure');
        return true;
      },
    },
    resetLocal: async () => void calls.push('resetLocal'),
    refreshMe: async () => (calls.push('refreshMe'), true),
  };
  return { deps, calls };
}

test('eraseMyRecords: DELETE /v2/me → 세션 비우기 → 기기 자료 비우기 → 새 손님 → 내 상태 차례로', async () => {
  const { deps, calls } = setup(async () => ({ deleted: true }));
  assert.equal(await eraseMyRecords(deps), 'done');
  assert.deepEqual(calls, ['DELETE /v2/me auth', 'session.reset', 'resetLocal', 'session.ensure', 'refreshMe']);
});

test('eraseMyRecords: 연결이 없으면 offline이고 아무것도 지우지 않는다. 서버가 거절하면 error', async () => {
  const offline = setup(() => Promise.reject(new ApiError(0, 'network', 'x')));
  assert.equal(await eraseMyRecords(offline.deps), 'offline');
  assert.deepEqual(offline.calls, ['DELETE /v2/me auth']);
  const broken = setup(() => Promise.reject(new ApiError(500, 'internal', 'x')));
  assert.equal(await eraseMyRecords(broken.deps), 'error');
  assert.deepEqual(broken.calls, ['DELETE /v2/me auth']);
});
