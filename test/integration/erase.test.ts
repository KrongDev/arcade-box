import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SECRET_KEYS } from '../../src/account/index.ts';
import { playStore } from '../../src/play/index.ts';
import { eraseMyRecords } from '../../src/settings/index.ts';
import { refreshMe, resetLocal, STORAGE_KEYS } from '../../src/sync/index.ts';
import { walletStore } from '../../src/wallet/index.ts';
import { world } from './world.ts';

test('왕복: 내 기록 지우기 → 서버의 계정이 지워지고 새 손님으로 처음부터 (기기 자료와 대기열도 비움)', async () => {
  const w = await world();
  try {
    assert.equal(await w.session.ensure(), true);
    const before = w.session.userId();
    const secretBefore = await w.secrets.getItem(SECRET_KEYS.deviceSecret);
    w.clock.advance(5000);
    w.playPinball(65, 900);
    await w.queue.flush();
    const deps = {
      api: w.api,
      session: w.session,
      resetLocal: () => resetLocal({ storage: w.storage, queue: w.queue }),
      refreshMe: () => refreshMe({ api: w.api, storage: w.storage, queue: w.queue }),
    };
    await deps.refreshMe();
    assert.equal(walletStore.get().confirmed, 65);

    assert.equal(await eraseMyRecords(deps), 'done');
    const after = w.session.userId();
    assert.ok(after && after !== before, '새 손님이다');
    assert.notEqual(await w.secrets.getItem(SECRET_KEYS.deviceSecret), secretBefore, '새 기기 비밀값');
    const me = await w.ask('GET', '/v2/me');
    assert.equal((me.body as { balance: number }).balance, 0);
    assert.equal(walletStore.get().confirmed, 0);
    assert.deepEqual(playStore.get(), { server: {}, local: {} });
    assert.equal(w.queue.state().size, 0);
    assert.equal(JSON.parse(w.storage.data.get(STORAGE_KEYS.me) ?? '{}').userId, after);
  } finally {
    await w.close();
  }
});
