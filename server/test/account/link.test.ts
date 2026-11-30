import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { test } from 'node:test';
import { findSession, findUserByIdentity, getUser, issueNonce, linkIdentity, listProviders, registerOrLoginGuest, resolveLink, updateSettings, type DeletionPolicy } from '../../src/account/index.ts';
import { authNonces, sessions, userIdentities, users, userSettings } from '../../src/account/schema.ts';
import { sha256Hex } from '../../src/shared/crypto.ts';
import type { Db, Q } from '../../src/shared/db/index.ts';
import { RuleError } from '../../src/shared/errors.ts';
import { fakeClock } from '../helpers/clock.ts';
import { testDb } from '../helpers/db.ts';
import { call } from '../helpers/http.ts';
import { dumpAppSchema, tablesContaining } from '../helpers/scan.ts';
import { accountHandler, DAY_MS, googleKit, loginGuest, noPolicy, TTL_DAYS, type Guest } from './helpers.ts';

const START = '2026-11-26T03:00:00.000Z';
const kit = await googleKit();

const rule = (status: number, code: string) => (err: unknown) => {
  assert.ok(err instanceof RuleError, `RuleError가 아니에요: ${String(err)}`);
  assert.equal(`${err.status} ${err.code}`, `${status} ${code}`);
  return true;
};

/** 코인과 게임 수를 사용자별로 정해 둔 가짜 요약 (진짜는 조립이 wallet·entitlement로 만든다) */
function fakeSummaries() {
  const byUser = new Map<string, { coins: number; games: number }>();
  const summarize = async (_q: Q, userId: string) => byUser.get(userId) ?? { coins: 0, games: 0 };
  return { byUser, summarize };
}

/** `userId`의 세션에서 nonce를 받아 그 nonce가 든 구글 토큰을 만든다 (앱이 구글 로그인에 nonce를 넣어 받는 것과 같다) */
async function googleToken(db: Db, userId: string, now: Date, sub: string, extra: Record<string, unknown> = {}): Promise<string> {
  const nonce = await issueNonce(db, userId, now);
  return kit.sign({ sub, nonce, ...extra });
}

/** 구글 계정이 붙은 사용자를 하나 만든다 */
async function linkedUser(db: Db, now: Date, sub: string): Promise<Guest> {
  const device = await loginGuest(db, now);
  const { summarize } = fakeSummaries();
  await linkIdentity(db, device.session, { provider: 'google', idToken: await googleToken(db, device.userId, now, sub) }, kit.verify, now, summarize);
  return device;
}

test('처음 연결: 지금 사용자에게 구글 수단이 붙고 기기 수단은 그대로다', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const { summarize } = fakeSummaries();
    const me = await loginGuest(db, clock());
    const before = await db.select().from(userIdentities);
    const idToken = await googleToken(db, me.userId, clock(), 'google-sub-1');
    assert.equal((await db.select().from(authNonces)).length, 1);

    const result = await linkIdentity(db, me.session, { provider: 'google', idToken }, kit.verify, clock(), summarize);
    assert.deepEqual(result, { linked: true, providers: ['guest', 'google'] });

    const after = await db.select().from(userIdentities);
    assert.equal(after.length, 2);
    assert.deepEqual(
      after.find((i) => i.provider === 'guest'),
      before[0],
      '기기 수단은 그대로다',
    );
    const google = after.find((i) => i.provider === 'google');
    assert.equal(google?.userId, me.userId);
    assert.equal(google?.subject, 'google-sub-1');
    assert.deepEqual(await listProviders(db, me.userId), ['guest', 'google']);
    assert.equal(await findUserByIdentity(db, 'google', 'google-sub-1'), me.userId);
    assert.equal(await findUserByIdentity(db, 'google', 'nobody'), null);
    assert.equal(await findUserByIdentity(db, 'apple', 'google-sub-1'), null);

    assert.deepEqual(await db.select().from(authNonces), [], 'nonce는 한 번 쓰면 지워진다');
    assert.equal((await db.select().from(users)).length, 1);
    // 세션은 그대로 통한다
    assert.deepEqual(await findSession(db, me.tokenHash, clock()), me.session);
  } finally {
    await close();
  }
});

test('nonce가 토큰의 것과 다르거나, 이미 썼거나, 5분이 지났으면 401 token_invalid', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const { summarize } = fakeSummaries();
    const me = await loginGuest(db, clock());
    const link = (idToken: string) => linkIdentity(db, me.session, { provider: 'google', idToken }, kit.verify, clock(), summarize);

    // 서버가 준 적 없는 nonce
    await issueNonce(db, me.userId, clock());
    await assert.rejects(link(await kit.sign({ sub: 'g-1', nonce: 'made-up-by-the-app-0123456789' })), rule(401, 'token_invalid'));
    // nonce가 없는 토큰
    await assert.rejects(link(await kit.sign({ sub: 'g-1' })), rule(401, 'token_invalid'));
    // nonce의 해시를 nonce 자리에 넣은 토큰 (DB를 본 사람이 해시로는 연결하지 못한다)
    const [stored] = await db.select().from(authNonces);
    await assert.rejects(link(await kit.sign({ sub: 'g-1', nonce: stored.nonceHash })), rule(401, 'token_invalid'));
    assert.deepEqual(await listProviders(db, me.userId), ['guest'], '아무것도 붙지 않았다');

    // 5분: 4분 59초에는 되고, 5분이 되는 시각부터는 안 된다
    const late = await googleToken(db, me.userId, clock(), 'g-late');
    const inTime = await googleToken(db, me.userId, clock(), 'g-1');
    clock.advance(5 * 60_000 - 1000);
    assert.equal((await link(inTime)).linked, true);
    clock.advance(1000);
    await assert.rejects(link(late), rule(401, 'token_invalid'));

    // 이미 쓴 nonce: 같은 토큰을 다시 보내면 거절한다
    await assert.rejects(link(inTime), rule(401, 'token_invalid'));
    // 다른 기기가 훔친 토큰을 다시 써도 마찬가지다
    const thief = await loginGuest(db, clock());
    await assert.rejects(linkIdentity(db, thief.session, { provider: 'google', idToken: inTime }, kit.verify, clock(), summarize), rule(401, 'token_invalid'));
    await assert.rejects(resolveLink(db, thief.session, { provider: 'google', idToken: inTime }, kit.verify, clock(), TTL_DAYS, noPolicy), rule(401, 'token_invalid'));
    assert.deepEqual(await listProviders(db, thief.userId), ['guest']);
    assert.equal(await findUserByIdentity(db, 'google', 'g-1'), me.userId);

    // 지난 nonce는 새 nonce를 받을 때 치워진다
    await issueNonce(db, me.userId, clock());
    assert.equal((await db.select().from(authNonces)).length, 1);
  } finally {
    await close();
  }
});

test('다른 사용자의 세션에서 받은 nonce가 든 토큰은 401 token_invalid이고, 그 nonce는 원래 사용자에게 그대로 남아 있다', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const { summarize } = fakeSummaries();
    const owner = await loginGuest(db, clock());
    const other = await loginGuest(db, clock());
    const account = await linkedUser(db, clock(), 'g-account');

    // owner의 세션에서 받은 nonce
    const nonce = await issueNonce(db, owner.userId, clock());
    const before = await dumpAppSchema(db);

    // 그 nonce가 든 토큰을 other의 세션에 넣는다 (owner가 받은 nonce로 로그인한 구글 계정을 other에게 붙이려는 경우)
    const injected = { provider: 'google', idToken: await kit.sign({ sub: 'g-injected', nonce }) };
    await assert.rejects(linkIdentity(db, other.session, injected, kit.verify, clock(), summarize), rule(401, 'token_invalid'));
    // 이미 있는 계정을 가리키는 토큰이어도 마찬가지다: 충돌(409)까지 가지 못하고, resolve로 그 계정에 들어가지도 못한다
    const toAccount = { provider: 'google', idToken: await kit.sign({ sub: 'g-account', nonce }) };
    await assert.rejects(linkIdentity(db, other.session, toAccount, kit.verify, clock(), summarize), rule(401, 'token_invalid'));
    await assert.rejects(resolveLink(db, other.session, toAccount, kit.verify, clock(), TTL_DAYS, noPolicy), rule(401, 'token_invalid'));

    assert.deepEqual(await dumpAppSchema(db), before, '아무것도 바뀌지 않았고 nonce도 남아 있다');
    assert.deepEqual(await listProviders(db, other.userId), ['guest']);
    assert.equal(await findUserByIdentity(db, 'google', 'g-injected'), null);
    assert.equal(await findUserByIdentity(db, 'google', 'g-account'), account.userId);
    assert.deepEqual(await findSession(db, other.tokenHash, clock()), other.session);

    // 원래 사용자는 그 nonce를 그대로 쓸 수 있다
    const mine = { provider: 'google', idToken: await kit.sign({ sub: 'g-owner', nonce }) };
    assert.deepEqual(await linkIdentity(db, owner.session, mine, kit.verify, clock(), summarize), { linked: true, providers: ['guest', 'google'] });
    assert.equal(await findUserByIdentity(db, 'google', 'g-owner'), owner.userId);
    assert.deepEqual(await db.select().from(authNonces), [], '쓴 nonce는 지워진다');

    // HTTP로도 같다: other가 받은 nonce는 other의 세션에서만 통한다
    const handler = accountHandler(db, clock, { verify: kit.verify, summarize });
    const otherNonce = ((await call(handler, 'POST', '/v2/auth/nonce', { token: other.token })).body as { nonce: string }).nonce;
    const idToken = await kit.sign({ sub: 'g-other', nonce: otherNonce });
    const third = await loginGuest(db, clock());
    const wrong = await call(handler, 'POST', '/v2/auth/link', { token: third.token, body: { provider: 'google', idToken } });
    assert.equal(wrong.status, 401);
    assert.equal((wrong.body as { error: { code: string } }).error.code, 'token_invalid');
    assert.equal((await call(handler, 'POST', '/v2/auth/link', { token: other.token, body: { provider: 'google', idToken } })).status, 200);
    assert.equal(await findUserByIdentity(db, 'google', 'g-other'), other.userId);
  } finally {
    await close();
  }
});

test('연결 요청의 모양이 틀리면 400이고, 못 믿을 토큰은 401 token_invalid다', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const { summarize } = fakeSummaries();
    const me = await loginGuest(db, clock());
    const idToken = await googleToken(db, me.userId, clock(), 'g-1');
    const link = (input: unknown) => linkIdentity(db, me.session, input, kit.verify, clock(), summarize);
    for (const input of [null, [], 'x', 7]) await assert.rejects(link(input), rule(400, 'invalid_body'), JSON.stringify(input));
    for (const input of [{}, { provider: 'google' }, { provider: 'google', idToken: 7 }, { provider: 'google', idToken: '' }, { provider: 'google', idToken: 'a'.repeat(8193) }]) {
      await assert.rejects(link(input), rule(400, 'invalid_id_token'), JSON.stringify(input)?.slice(0, 60));
    }
    for (const input of [{ idToken }, { provider: 7, idToken }, { provider: 'apple', idToken }, { provider: 'guest', idToken }]) {
      await assert.rejects(link(input), rule(400, 'invalid_provider'), JSON.stringify(input).slice(0, 40));
    }
    await assert.rejects(link({ provider: 'google', idToken: await kit.sign({ sub: 'g-1', nonce: 'x' }, { expiresInSeconds: -5 }) }), rule(401, 'token_invalid'));
    // 거절된 요청은 nonce를 쓰지 않았다: 같은 토큰이 아직 통한다
    assert.equal((await link({ provider: 'google', idToken })).linked, true);
  } finally {
    await close();
  }
});

test('이미 있는 계정: 409 link_conflict와 양쪽 요약을 주고 아무것도 바뀌지 않는다', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const { byUser, summarize } = fakeSummaries();
    const account = await linkedUser(db, clock(), 'g-1'); // 예전 폰
    const device = await loginGuest(db, clock()); // 새 폰의 손님
    byUser.set(account.userId, { coins: 5200, games: 3 });
    byUser.set(device.userId, { coins: 40, games: 1 });

    const idToken = await googleToken(db, device.userId, clock(), 'g-1');
    const before = await dumpAppSchema(db);
    await assert.rejects(linkIdentity(db, device.session, { provider: 'google', idToken }, kit.verify, clock(), summarize), (err: unknown) => {
      assert.ok(err instanceof RuleError);
      assert.equal(`${err.status} ${err.code}`, '409 link_conflict');
      assert.deepEqual(err.detail, { account: { coins: 5200, games: 3 }, device: { coins: 40, games: 1 } });
      return true;
    });
    assert.deepEqual(await dumpAppSchema(db), before, '아무것도 바뀌지 않는다 (nonce도 쓰지 않은 것으로 남는다)');

    // HTTP로는 오류 본문에 양쪽 요약이 실려 나간다
    const handler = accountHandler(db, clock, { verify: kit.verify, summarize });
    const res = await call(handler, 'POST', '/v2/auth/link', { token: device.token, body: { provider: 'google', idToken } });
    assert.equal(res.status, 409);
    const error = (res.body as { error: Record<string, unknown> }).error;
    assert.equal(error.code, 'link_conflict');
    assert.equal(typeof error.message, 'string');
    assert.deepEqual(error.account, { coins: 5200, games: 3 });
    assert.deepEqual(error.device, { coins: 40, games: 1 });
    assert.ok(!res.raw.toString('utf8').includes(account.userId), '상대 계정의 사용자 번호는 알려 주지 않는다');
    assert.deepEqual(await dumpAppSchema(db), before);
  } finally {
    await close();
  }
});

test('충돌 뒤 같은 토큰으로 resolve: 기기 수단이 그 계정으로 옮겨지고, 손님 사용자가 지워지고, 그 계정의 세션을 준다', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const { summarize } = fakeSummaries();
    const account = await linkedUser(db, clock(), 'g-1');
    const device = await loginGuest(db, clock());
    await updateSettings(db, device.userId, { sound: false }, clock());
    const purged: string[] = [];
    const policy: DeletionPolicy = {
      mustKeepUserRow: async () => false,
      purge: [async (_tx, userId) => void purged.push(userId)],
    };

    const input = { provider: 'google', idToken: await googleToken(db, device.userId, clock(), 'g-1') };
    await assert.rejects(linkIdentity(db, device.session, input, kit.verify, clock(), summarize), rule(409, 'link_conflict'));
    clock.advance(30_000); // 앱이 물어보는 동안
    const resolved = await resolveLink(db, device.session, input, kit.verify, clock(), TTL_DAYS, policy);

    assert.equal(resolved.userId, account.userId);
    assert.match(resolved.token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(resolved.expiresAt.getTime(), clock().getTime() + TTL_DAYS * DAY_MS);

    // 기기 수단이 그 계정으로 옮겨졌다 (같은 행)
    const identityRows = await db.select().from(userIdentities);
    const moved = identityRows.find((i) => i.id === device.session.identityId);
    assert.equal(moved?.userId, account.userId);
    assert.equal(moved?.subject, sha256Hex(device.secret));
    assert.equal(identityRows.length, 3, '계정의 기기 수단, 구글 수단, 옮겨 온 기기 수단');
    assert.ok(identityRows.every((i) => i.userId === account.userId));

    // 손님 사용자와 그 데이터가 지워졌다. 합치지 않는다
    assert.equal(await getUser(db, device.userId), null);
    assert.deepEqual(purged, [device.userId], '다른 도메인의 손님 데이터도 지우라고 시킨다');
    assert.deepEqual(await tablesContaining(db, [device.userId]), []);
    assert.equal(await findSession(db, device.tokenHash, clock()), null, '손님의 세션은 끝났다');

    // 받은 세션은 그 계정의 것이고, 이 기기의 수단으로 들어온 것이다
    assert.deepEqual(await findSession(db, sha256Hex(resolved.token), clock()), { userId: account.userId, identityId: device.session.identityId });
    // 계정의 예전 기기는 그대로다
    assert.deepEqual(await findSession(db, account.tokenHash, clock()), account.session);
    assert.deepEqual(await listProviders(db, account.userId), ['guest', 'google']);

    // nonce를 썼다: 같은 토큰을 다시 보내면 거절한다
    const session = (await findSession(db, sha256Hex(resolved.token), clock()))!;
    await assert.rejects(resolveLink(db, session, input, kit.verify, clock(), TTL_DAYS, policy), rule(401, 'token_invalid'));
    assert.deepEqual(await db.select().from(authNonces), []);
  } finally {
    await close();
  }
});

test('충돌 정리가 중간에 실패하면 아무것도 남지 않는다: 수단은 옮겨지지 않고 손님과 nonce가 그대로다', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const account = await linkedUser(db, clock(), 'g-1');
    const device = await loginGuest(db, clock());
    await updateSettings(db, device.userId, { sound: false }, clock());
    const input = { provider: 'google', idToken: await googleToken(db, device.userId, clock(), 'g-1') };
    const before = await dumpAppSchema(db);

    // 손님의 다른 도메인 데이터를 지우다 실패한다 (수단을 옮긴 뒤, 세션을 주기 전)
    const failing: DeletionPolicy = {
      mustKeepUserRow: async () => false,
      purge: [
        async (tx, userId) => {
          await tx.delete(userSettings).where(eq(userSettings.userId, userId));
        },
        async () => {
          throw new Error('지갑을 지우다 실패');
        },
      ],
    };
    await assert.rejects(resolveLink(db, device.session, input, kit.verify, clock(), TTL_DAYS, failing), /지갑을 지우다 실패/);

    assert.deepEqual(await dumpAppSchema(db), before, '수단 옮기기·손님 삭제·세션 발급이 한 트랜잭션이라 모두 되돌아간다');
    assert.deepEqual(await findSession(db, device.tokenHash, clock()), device.session, '손님의 세션이 그대로 통한다');
    assert.equal((await db.select().from(userIdentities)).find((i) => i.id === device.session.identityId)?.userId, device.userId);
    assert.equal((await db.select().from(sessions)).filter((s) => s.userId === account.userId).length, 1, '그 계정의 세션은 늘지 않았다');

    // nonce가 남아 있어서 같은 토큰으로 다시 하면 된다
    const resolved = await resolveLink(db, device.session, input, kit.verify, clock(), TTL_DAYS, noPolicy);
    assert.equal(resolved.userId, account.userId);
  } finally {
    await close();
  }
});

test('resolve 뒤 세션이 끝나도 기기 비밀값만으로 그 계정에 다시 들어간다', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const account = await linkedUser(db, clock(), 'g-1');
    const device = await loginGuest(db, clock());
    const input = { provider: 'google', idToken: await googleToken(db, device.userId, clock(), 'g-1') };
    const resolved = await resolveLink(db, device.session, input, kit.verify, clock(), TTL_DAYS, noPolicy);

    clock.advance(TTL_DAYS * DAY_MS + 1000);
    assert.equal(await findSession(db, sha256Hex(resolved.token), clock()), null, '세션이 끝났다');

    // 다시 로그인하지 않아도 기기 비밀값만으로 같은 계정이다
    const again = await registerOrLoginGuest(db, device.secret, clock(), TTL_DAYS);
    assert.equal(again.userId, account.userId);
    assert.equal(again.created, false);
    assert.deepEqual(await findSession(db, sha256Hex(again.token), clock()), { userId: account.userId, identityId: device.session.identityId });
    // 계정의 처음 기기도 마찬가지다
    assert.equal((await registerOrLoginGuest(db, account.secret, clock(), TTL_DAYS)).userId, account.userId);
    assert.equal((await db.select().from(users)).length, 1);
  } finally {
    await close();
  }
});

test('충돌 뒤 resolve를 부르지 않으면(취소) 손님 사용자와 그 세션이 그대로다', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const { summarize } = fakeSummaries();
    const account = await linkedUser(db, clock(), 'g-1');
    const device = await loginGuest(db, clock());
    await updateSettings(db, device.userId, { haptic: false }, clock());
    const input = { provider: 'google', idToken: await googleToken(db, device.userId, clock(), 'g-1') };
    const before = await dumpAppSchema(db);

    await assert.rejects(linkIdentity(db, device.session, input, kit.verify, clock(), summarize), rule(409, 'link_conflict'));
    // 사용자가 "취소"를 골랐다: 앱은 아무것도 보내지 않는다
    clock.advance(10 * 60_000);

    assert.deepEqual(await dumpAppSchema(db), before);
    assert.deepEqual(await getUser(db, device.userId), { id: device.userId, status: 'active', createdAt: START });
    assert.deepEqual(await findSession(db, device.tokenHash, clock()), device.session, '손님의 세션이 그대로 통한다');
    assert.deepEqual(await listProviders(db, device.userId), ['guest']);
    assert.equal(await findUserByIdentity(db, 'google', 'g-1'), account.userId);
    // 같은 기기 비밀값은 여전히 그 손님이다
    assert.equal((await registerOrLoginGuest(db, device.secret, clock(), TTL_DAYS)).userId, device.userId);
    // 5분이 지나서 그 토큰으로는 이제 정리할 수 없다
    await assert.rejects(resolveLink(db, device.session, input, kit.verify, clock(), TTL_DAYS, noPolicy), rule(401, 'token_invalid'));
    assert.deepEqual(await getUser(db, device.userId), { id: device.userId, status: 'active', createdAt: START });
  } finally {
    await close();
  }
});

test('지금 사용자에게 이미 계정 수단이 있고 다른 계정의 구글을 연결하려 하면 409 linked_elsewhere', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const { summarize } = fakeSummaries();
    const first = await linkedUser(db, clock(), 'g-1');
    const second = await linkedUser(db, clock(), 'g-2');
    const input = { provider: 'google', idToken: await googleToken(db, second.userId, clock(), 'g-1') };
    const before = await dumpAppSchema(db);

    await assert.rejects(linkIdentity(db, second.session, input, kit.verify, clock(), summarize), rule(409, 'linked_elsewhere'));
    // 진짜 계정 둘은 resolve로도 합치지 않는다
    await assert.rejects(resolveLink(db, second.session, input, kit.verify, clock(), TTL_DAYS, noPolicy), rule(409, 'linked_elsewhere'));
    assert.deepEqual(await dumpAppSchema(db), before, '아무것도 바뀌지 않는다');
    assert.equal(await findUserByIdentity(db, 'google', 'g-1'), first.userId);
    assert.equal(await findUserByIdentity(db, 'google', 'g-2'), second.userId);

    // 어디에도 붙지 않은 구글 계정이어도, 구글 수단은 사용자마다 하나다
    const third = { provider: 'google', idToken: await googleToken(db, second.userId, clock(), 'g-3') };
    await assert.rejects(linkIdentity(db, second.session, third, kit.verify, clock(), summarize), rule(409, 'already_linked'));
    assert.equal(await findUserByIdentity(db, 'google', 'g-3'), null);
  } finally {
    await close();
  }
});

test('이미 내게 붙은 구글 계정을 다시 연결하면 그대로 성공이고, 충돌이 없는데 resolve를 부르면 409 no_link_conflict', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const { summarize } = fakeSummaries();
    const me = await linkedUser(db, clock(), 'g-1');
    const again = { provider: 'google', idToken: await googleToken(db, me.userId, clock(), 'g-1') };
    assert.deepEqual(await linkIdentity(db, me.session, again, kit.verify, clock(), summarize), { linked: true, providers: ['guest', 'google'] });
    assert.equal((await db.select().from(userIdentities)).length, 2);

    // 내 계정을 가리키는 토큰으로 resolve
    const mine = { provider: 'google', idToken: await googleToken(db, me.userId, clock(), 'g-1') };
    await assert.rejects(resolveLink(db, me.session, mine, kit.verify, clock(), TTL_DAYS, noPolicy), rule(409, 'no_link_conflict'));
    // 아무에게도 붙지 않은 구글 계정으로 resolve
    const guest = await loginGuest(db, clock());
    const nobody = { provider: 'google', idToken: await googleToken(db, guest.userId, clock(), 'g-new') };
    await assert.rejects(resolveLink(db, guest.session, nobody, kit.verify, clock(), TTL_DAYS, noPolicy), rule(409, 'no_link_conflict'));
    assert.deepEqual(await getUser(db, guest.userId), { id: guest.userId, status: 'active', createdAt: START }, '손님은 그대로다');
    // 거절된 resolve는 nonce를 쓰지 않았다: 같은 토큰으로 연결이 된다
    assert.equal((await linkIdentity(db, guest.session, nobody, kit.verify, clock(), summarize)).linked, true);
  } finally {
    await close();
  }
});

test('현금 주문이 있는 손님을 resolve로 지우면 사용자 행만 deleted로 남는다', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const account = await linkedUser(db, clock(), 'g-1');
    const device = await loginGuest(db, clock());
    const policy: DeletionPolicy = { mustKeepUserRow: async (_tx, userId) => userId === device.userId, purge: [] };
    const input = { provider: 'google', idToken: await googleToken(db, device.userId, clock(), 'g-1') };
    const resolved = await resolveLink(db, device.session, input, kit.verify, clock(), TTL_DAYS, policy);
    assert.equal(resolved.userId, account.userId);
    assert.equal((await getUser(db, device.userId))?.status, 'deleted');
    assert.deepEqual(await listProviders(db, device.userId), []);
    assert.equal((await db.select().from(sessions)).filter((s) => s.userId === device.userId).length, 0);
  } finally {
    await close();
  }
});

test('DB에 이메일이나 이름이 저장되지 않는다', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const { summarize } = fakeSummaries();
    const personal = {
      email: 'gildong.hong@example.com',
      email_verified: true,
      name: '홍길동',
      given_name: '길동',
      family_name: '홍씨집안',
      picture: 'https://lh3.googleusercontent.com/a/photo-of-gildong',
      locale: 'ko-KR-x-private',
    };
    const me = await loginGuest(db, clock());
    const nonce = await issueNonce(db, me.userId, clock());
    const idToken = await kit.sign({ sub: 'google-sub-77', nonce, ...personal });
    await linkIdentity(db, me.session, { provider: 'google', idToken }, kit.verify, clock(), summarize);

    // 충돌과 정리를 거친 기기도 마찬가지다
    const device = await loginGuest(db, clock());
    const nonce2 = await issueNonce(db, device.userId, clock());
    const idToken2 = await kit.sign({ sub: 'google-sub-77', nonce: nonce2, ...personal });
    await assert.rejects(linkIdentity(db, device.session, { provider: 'google', idToken: idToken2 }, kit.verify, clock(), summarize), rule(409, 'link_conflict'));
    const stillThere = await db.select().from(authNonces);
    assert.deepEqual(stillThere.map((n) => n.nonceHash), [sha256Hex(`${device.userId}:${nonce2}`)], 'nonce도 해시로만 둔다 (받은 사용자의 ID를 섞어서)');
    const resolved = await resolveLink(db, device.session, { provider: 'google', idToken: idToken2 }, kit.verify, clock(), TTL_DAYS, noPolicy);

    // users, user_identities를 비롯한 모든 테이블의 모든 열을 훑는다
    const needles = [personal.email, 'gildong', personal.name, personal.given_name, personal.family_name, personal.picture, personal.locale, 'example.com'];
    assert.deepEqual(await tablesContaining(db, needles), []);
    // 토큰 원문, nonce 원문, 기기 비밀값, 세션 토큰도 없다
    assert.deepEqual(await tablesContaining(db, [idToken, idToken2, idToken.split('.')[1], nonce, nonce2, me.secret, device.secret, me.token, device.token, resolved.token]), []);
    // 저장된 것은 sub뿐이다
    assert.deepEqual(await tablesContaining(db, ['google-sub-77']), ['user_identities']);
    const columns = Object.keys((await db.select().from(userIdentities))[0]).sort();
    assert.deepEqual(columns, ['createdAt', 'id', 'lastUsedAt', 'provider', 'subject', 'userId']);
    assert.deepEqual(Object.keys((await db.select().from(users))[0]).sort(), ['createdAt', 'deletedAt', 'id', 'isTester', 'status'], '테스터 표시는 운영자가 켜는 값이고 개인정보가 아니다');
  } finally {
    await close();
  }
});

test('HTTP: nonce 받기 → 연결 → 충돌 → 정리까지, 토큰은 응답과 로그에 나오지 않는다', async () => {
  const { db, close } = await testDb();
  const logged: string[] = [];
  const original = { error: console.error, warn: console.warn, log: console.log };
  const capture = (...args: unknown[]) => void logged.push(args.map(String).join(' '));
  console.error = capture;
  console.warn = capture;
  console.log = capture;
  try {
    const clock = fakeClock(START);
    const { summarize } = fakeSummaries();
    const handler = accountHandler(db, clock, { verify: kit.verify, summarize });
    const post = (path: string, token: string | undefined, body?: unknown) => call(handler, 'POST', path, { token, body });

    // 로그인해야 쓸 수 있다
    for (const path of ['/v2/auth/nonce', '/v2/auth/link', '/v2/auth/link/resolve', '/v2/auth/logout']) {
      assert.equal((await post(path, undefined, {})).status, 401, path);
    }
    assert.equal((await call(handler, 'DELETE', '/v2/me')).status, 401);

    const a = await loginGuest(db, clock());
    const nonceRes = await post('/v2/auth/nonce', a.token);
    assert.equal(nonceRes.status, 200);
    const nonce = (nonceRes.body as { nonce: string }).nonce;
    assert.match(nonce, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(nonceRes.headers['cache-control'], 'no-store');

    const idToken = await kit.sign({ sub: 'g-http', nonce, email: 'a@example.com' });
    const linked = await post('/v2/auth/link', a.token, { provider: 'google', idToken });
    assert.equal(linked.status, 200);
    assert.deepEqual(linked.body, { linked: true, providers: ['guest', 'google'] });

    // 새 기기에서 같은 구글 계정
    const b = await loginGuest(db, clock());
    const nonceB = ((await post('/v2/auth/nonce', b.token)).body as { nonce: string }).nonce;
    const idTokenB = await kit.sign({ sub: 'g-http', nonce: nonceB });
    const conflict = await post('/v2/auth/link', b.token, { provider: 'google', idToken: idTokenB });
    assert.equal(conflict.status, 409);
    const resolved = await post('/v2/auth/link/resolve', b.token, { provider: 'google', idToken: idTokenB });
    assert.equal(resolved.status, 200);
    const body = resolved.body as { userId: string; token: string; expiresAt: string };
    assert.equal(body.userId, a.userId);
    assert.equal(body.expiresAt, new Date(clock().getTime() + TTL_DAYS * DAY_MS).toISOString());
    assert.equal((await post('/v2/auth/nonce', b.token)).status, 401, '손님의 세션은 끝났다');
    assert.equal((await post('/v2/auth/nonce', body.token)).status, 200, '새 세션으로 들어간다');

    // 못 믿을 토큰: 401이고 보낸 토큰이 응답에 되돌아 나오지 않는다
    const forged = `${idToken.slice(0, -6)}AAAAAA`;
    const rejected = await post('/v2/auth/link', a.token, { provider: 'google', idToken: forged });
    assert.equal(rejected.status, 401);
    assert.equal((rejected.body as { error: { code: string } }).error.code, 'token_invalid');
    assert.ok(!rejected.raw.toString('utf8').includes(forged.slice(0, 40)));

    const everything = logged.join('\n');
    for (const secret of [idToken, idTokenB, forged, nonce, nonceB, a.token, b.token, body.token, a.secret, b.secret, 'a@example.com']) {
      assert.ok(!everything.includes(secret), '로그에 비밀값이 남지 않는다');
    }
  } finally {
    Object.assign(console, original);
    await close();
  }
});

test('nonce·연결·충돌 정리는 사용자당 분당 10번까지다', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const handler = accountHandler(db, clock, { verify: kit.verify });
    const a = await loginGuest(db, clock());
    const b = await loginGuest(db, clock());
    const code = (res: { body: unknown }) => (res.body as { error?: { code?: string } }).error?.code;

    for (const path of ['/v2/auth/nonce', '/v2/auth/link', '/v2/auth/link/resolve']) {
      // 거절되는 요청(틀린 본문)도 한도에 들어간다
      const body = path === '/v2/auth/nonce' ? undefined : { provider: 'google', idToken: 'not-a-token' };
      for (let i = 0; i < 10; i++) {
        const res = await call(handler, 'POST', path, { token: a.token, body });
        assert.notEqual(res.status, 429, `${path} ${i + 1}번째`);
      }
      const blocked = await call(handler, 'POST', path, { token: a.token, body });
      assert.equal(blocked.status, 429, `${path} 11번째`);
      assert.equal(code(blocked), 'rate_limited');
      // 다른 사용자는 따로 센다. 같은 IP여도 막히지 않는다
      assert.notEqual((await call(handler, 'POST', path, { token: b.token, body })).status, 429, `${path} 다른 사용자`);
    }
    assert.equal((await db.select().from(authNonces)).length, 11, '막힌 요청은 nonce를 만들지 않는다 (a 10개, b 1개)');

    // 1분 뒤에는 다시 된다
    clock.advance(60_000);
    assert.equal((await call(handler, 'POST', '/v2/auth/nonce', { token: a.token })).status, 200);
  } finally {
    await close();
  }
});

test('잘못된 입력의 오류 메시지에 서버 안에서 쓰는 이름이 나오지 않는다', async () => {
  const { db, close } = await testDb();
  try {
    const clock = fakeClock(START);
    const handler = accountHandler(db, clock, { verify: kit.verify });
    const me = await loginGuest(db, clock());
    const error = async (path: string, body: unknown, token?: string) => (await call(handler, 'POST', path, { token, body })).body as { error: { code: string; message: string } };

    const cases: Array<[string, { error: { code: string; message: string } }]> = [
      ['invalid_device_secret', await error('/v2/auth/guest', { deviceSecret: '' })],
      ['invalid_body', await error('/v2/auth/guest', [1])],
      ['invalid_body', await error('/v2/auth/link', 'null', me.token)],
      ['invalid_id_token', await error('/v2/auth/link', { provider: 'google', idToken: 7 }, me.token)],
      ['invalid_provider', await error('/v2/auth/link', { provider: 7, idToken: 'x.y.z' }, me.token)],
      ['invalid_provider', await error('/v2/auth/link', { provider: 'apple', idToken: 'x.y.z' }, me.token)],
      ['invalid_id_token', await error('/v2/auth/link/resolve', { provider: 'google' }, me.token)],
    ];
    for (const [code, body] of cases) {
      assert.equal(body.error.code, code);
      assert.doesNotMatch(body.error.message, /device_secret|id_token|provider|body|_/, `${code}: ${body.error.message}`);
      assert.match(body.error.message, /요$/, '메시지는 해요체다');
    }
    // 같은 코드는 같은 말로 답한다 (모양이 틀린 수단과 모르는 수단)
    assert.equal(cases[4][1].error.message, cases[5][1].error.message);
  } finally {
    await close();
  }
});
