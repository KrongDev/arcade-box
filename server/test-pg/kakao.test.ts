import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byProvider, devVerifier, issueNonce, kakaoUnlinker, listProviders, type UnlinkNote } from '../src/account/index.ts';
import { kakaoUnlinks, userIdentities } from '../src/account/schema.ts';
import type { Db } from '../src/shared/db/index.ts';
import { accountHandler, kakaoKit, loginGuest } from '../test/account/helpers.ts';
import { fakeClock } from '../test/helpers/clock.ts';
import { call } from '../test/helpers/http.ts';
import { pgTestDb, SKIP } from './helpers.ts';

const NOW = new Date('2026-12-01T03:00:00Z');
const kakao = await kakaoKit();
/** 카카오는 진짜 확인기(테스트 공개 키), 구글은 개발용 확인기 */
const verify = byProvider({ google: devVerifier(), kakao: kakao.verify });

const codeOf = (res: { status: number; body: unknown }) => `${res.status} ${(res.body as { error?: { code?: string } } | null)?.error?.code ?? 'ok'}`;

async function kakaoBody(db: Db, userId: string, sub: string) {
  return { provider: 'kakao', idToken: await kakao.sign({ sub, nonce: await issueNonce(db, userId, NOW) }) };
}

test('진짜 PostgreSQL: 카카오를 이은 사용자는 구글을 더 잇지 못하고(409 already_linked), 예전에 둘 다 이은 행은 DB가 받아 providers는 [guest, google, kakao]다', { skip: SKIP }, async () => {
  const { db, close } = await pgTestDb();
  try {
    const handler = accountHandler(db, fakeClock(NOW.toISOString()), { verify });
    const me = await loginGuest(db, NOW);
    const kakaoLinked = await call(handler, 'POST', '/v2/auth/link', { token: me.token, body: await kakaoBody(db, me.userId, '3141592653') });
    assert.equal(codeOf(kakaoLinked), '200 ok');
    assert.deepEqual(kakaoLinked.body, { linked: true, providers: ['guest', 'kakao'] });
    const nonce = await issueNonce(db, me.userId, NOW);
    const googleLinked = await call(handler, 'POST', '/v2/auth/link', { token: me.token, body: { provider: 'google', idToken: `dev:google-sub-1:${nonce}` } });
    assert.equal(codeOf(googleLinked), '409 already_linked', '한 기록에는 로그인 수단 하나만 (운영자 결정 12-02)');
    assert.deepEqual(await listProviders(db, me.userId), ['guest', 'kakao']);
    // 12-02 전에 둘 다 이은 기록: 공급자마다 하나라 DB는 받는다
    await db.insert(userIdentities).values({ userId: me.userId, provider: 'google', subject: 'google-sub-1' });
    assert.deepEqual(await listProviders(db, me.userId), ['guest', 'google', 'kakao']);
    // 체크 제약이 kakao를 받는다 (마이그레이션 0014). 모르는 수단은 DB도 받지 않는다
    await assert.rejects(db.insert(userIdentities).values({ userId: me.userId, provider: 'line' as 'kakao', subject: 'x' }));
  } finally {
    await close();
  }
});

test('진짜 PostgreSQL: 두 기기가 같은 카카오 계정을 동시에 처음 연결하면 하나만 붙고 다른 쪽은 409 link_conflict다 (500 없음)', { skip: SKIP }, async () => {
  const { db, close } = await pgTestDb();
  try {
    const handler = accountHandler(db, fakeClock(NOW.toISOString()), { verify });
    for (let round = 0; round < 5; round++) {
      const sub = `27182818${round}`;
      const devices = [await loginGuest(db, NOW), await loginGuest(db, NOW)];
      const bodies = [await kakaoBody(db, devices[0].userId, sub), await kakaoBody(db, devices[1].userId, sub)];
      const results = await Promise.all(devices.map((d, i) => call(handler, 'POST', '/v2/auth/link', { token: d.token, body: bodies[i] })));
      assert.deepEqual(results.map(codeOf).sort(), ['200 ok', '409 link_conflict'], `${round}번째`);
      const rows = (await db.select().from(userIdentities)).filter((i) => i.provider === 'kakao' && i.subject === sub);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].userId, devices[results.findIndex((r) => r.status === 200)].userId);
    }
  } finally {
    await close();
  }
});

test('진짜 PostgreSQL: 카카오가 이어진 두 계정을 동시에 지우면 둘 다 기다림 표에 들어가고, 끊기면 표가 빈다. 실패는 횟수가 오른다', { skip: SKIP }, async () => {
  const { db, close } = await pgTestDb();
  try {
    const calls: string[] = [];
    const notes: UnlinkNote[] = [];
    const unlinks = kakaoUnlinker({
      db,
      unlink: async (sub) => {
        calls.push(sub);
        return sub === '1000000001' ? 'done' : 'failed';
      },
      record: async (_tx, note) => void notes.push(note),
    });
    const handler = accountHandler(db, fakeClock(NOW.toISOString()), { verify, kakaoUnlinks: unlinks });
    const users = [];
    for (const sub of ['1000000001', '1000000002']) {
      const me = await loginGuest(db, NOW);
      assert.equal((await call(handler, 'POST', '/v2/auth/link', { token: me.token, body: await kakaoBody(db, me.userId, sub) })).status, 200);
      users.push(me);
    }
    const results = await Promise.all(users.map((u) => call(handler, 'DELETE', '/v2/me', { token: u.token })));
    assert.deepEqual(results.map(codeOf), ['200 ok', '200 ok']);
    await unlinks.settled();
    assert.deepEqual(calls.sort(), ['1000000001', '1000000002'], '한 번씩만 불렀다');
    const rows = await db.select({ subject: kakaoUnlinks.subject, attempts: kakaoUnlinks.attempts }).from(kakaoUnlinks);
    assert.deepEqual(rows, [{ subject: '1000000002', attempts: 1 }]);
    assert.deepEqual(notes, []);
    assert.deepEqual((await db.select().from(userIdentities)).filter((i) => i.provider === 'kakao'), [], '카카오 수단은 지워졌다');
  } finally {
    await close();
  }
});
