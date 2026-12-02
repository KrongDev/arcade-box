import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byProvider, findUserByIdentity, issueNonce, linkIdentity, listProviders, resolveLink } from '../../src/account/index.ts';
import { authNonces, userIdentities } from '../../src/account/schema.ts';
import { setNumber } from '../../src/admin/index.ts';
import { buildServer, chooseVerifier } from '../../src/server.ts';
import type { Config } from '../../src/shared/config.ts';
import type { Db } from '../../src/shared/db/index.ts';
import { RuleError } from '../../src/shared/errors.ts';
import { fakeClock } from '../helpers/clock.ts';
import { testDb } from '../helpers/db.ts';
import { call } from '../helpers/http.ts';
import { dumpAppSchema } from '../helpers/scan.ts';
import { googleKit, KAKAO_APP_KEY, kakaoKit, loginGuest, noPolicy, testConfig, TTL_DAYS } from './helpers.ts';

const START = '2026-12-01T03:00:00.000Z';
const google = await googleKit();
const kakao = await kakaoKit();
/** 운영 조립처럼 수단마다 확인기를 고른다 (공개 키만 테스트 것) */
const verify = byProvider({ google: google.verify, kakao: kakao.verify });
const summarize = async () => ({ coins: 0, games: 0 });

const rule = (status: number, code: string) => (err: unknown) => {
  assert.ok(err instanceof RuleError, `RuleError가 아니에요: ${String(err)}`);
  assert.equal(`${err.status} ${err.code}`, `${status} ${code}`);
  return true;
};

/** `userId`의 세션에서 nonce를 받아 그 nonce가 든 카카오 토큰을 만든다 (앱이 카카오 로그인에 nonce를 넣어 받는 것과 같다) */
async function kakaoToken(db: Db, userId: string, now: Date, sub: string, extra: Record<string, unknown> = {}): Promise<string> {
  return kakao.sign({ sub, nonce: await issueNonce(db, userId, now), ...extra });
}

async function googleToken(db: Db, userId: string, now: Date, sub: string): Promise<string> {
  return google.sign({ sub, nonce: await issueNonce(db, userId, now) });
}

test('연결: provider kakao로 손님 기록을 잇고 providers는 [guest, kakao]. 한 기록에는 로그인 수단 하나만: 구글을 더 이으려 하면 409 already_linked (운영자 결정 12-02)', async () => {
  const { db, close } = await testDb();
  try {
    const now = new Date(START);
    const me = await loginGuest(db, now);
    const linked = await linkIdentity(db, me.session, { provider: 'kakao', idToken: await kakaoToken(db, me.userId, now, '3141592653') }, verify, now, summarize);
    assert.deepEqual(linked, { linked: true, providers: ['guest', 'kakao'] });
    assert.equal(await findUserByIdentity(db, 'kakao', '3141592653'), me.userId);
    assert.equal(await findUserByIdentity(db, 'google', '3141592653'), null, '수단마다 따로다');

    // 다른 수단(구글)은 더 잇지 않는다
    await assert.rejects(
      linkIdentity(db, me.session, { provider: 'google', idToken: await googleToken(db, me.userId, now, 'google-sub-1') }, verify, now, summarize),
      rule(409, 'already_linked'),
    );
    assert.deepEqual(await listProviders(db, me.userId), ['guest', 'kakao']);
    assert.equal(await findUserByIdentity(db, 'google', 'google-sub-1'), null);

    // 같은 카카오 계정을 다시 이으면 그대로 성공 (멱등), 다른 카카오 계정은 409 already_linked
    const again = await linkIdentity(db, me.session, { provider: 'kakao', idToken: await kakaoToken(db, me.userId, now, '3141592653') }, verify, now, summarize);
    assert.deepEqual(again.providers, ['guest', 'kakao']);
    await assert.rejects(
      linkIdentity(db, me.session, { provider: 'kakao', idToken: await kakaoToken(db, me.userId, now, '2718281828') }, verify, now, summarize),
      rule(409, 'already_linked'),
    );

    // 반대 차례(구글 먼저)도 같다: 카카오는 더 잇지 않는다
    const other = await loginGuest(db, now);
    await linkIdentity(db, other.session, { provider: 'google', idToken: await googleToken(db, other.userId, now, 'google-sub-2') }, verify, now, summarize);
    await assert.rejects(
      linkIdentity(db, other.session, { provider: 'kakao', idToken: await kakaoToken(db, other.userId, now, '1618033988') }, verify, now, summarize),
      rule(409, 'already_linked'),
    );
    assert.deepEqual(await listProviders(db, other.userId), ['guest', 'google']);

    // 저장하는 것은 회원번호(sub)뿐이다: 닉네임·이메일은 어디에도 없다
    const rows = await db.select({ provider: userIdentities.provider, subject: userIdentities.subject }).from(userIdentities);
    assert.deepEqual(rows.filter((r) => r.provider === 'kakao').map((r) => r.subject).sort(), ['3141592653']);
  } finally {
    await close();
  }
});

test('연결: nonce가 없거나 다른 카카오 토큰, 다른 앱 키의 토큰은 401 token_invalid이고 아무것도 붙지 않는다', async () => {
  const { db, close } = await testDb();
  try {
    const now = new Date(START);
    const me = await loginGuest(db, now);
    const nonce = await issueNonce(db, me.userId, now);
    const tokens = {
      'nonce 없음': await kakao.sign({ sub: '3141592653' }),
      'nonce가 다름': await kakao.sign({ sub: '3141592653', nonce: 'not-the-one-we-gave' }),
      '다른 앱 키': await kakao.sign({ sub: '3141592653', nonce }, { audience: 'fedcba9876543210fedcba9876543210' }),
      '만료됨': await kakao.sign({ sub: '3141592653', nonce }, { expiresInSeconds: -1 }),
    };
    for (const [why, idToken] of Object.entries(tokens)) {
      await assert.rejects(linkIdentity(db, me.session, { provider: 'kakao', idToken }, verify, now, summarize), rule(401, 'token_invalid'), why);
    }
    assert.deepEqual(await listProviders(db, me.userId), ['guest']);
    assert.equal((await db.select().from(authNonces)).length, 1, '받아 둔 nonce는 그대로 남아 있다 (맞는 토큰으로 다시 할 수 있다)');
    const ok = await linkIdentity(db, me.session, { provider: 'kakao', idToken: await kakao.sign({ sub: '3141592653', nonce }) }, verify, now, summarize);
    assert.deepEqual(ok.providers, ['guest', 'kakao']);
  } finally {
    await close();
  }
});

test('이미 기록이 있는 카카오 계정: 409 link_conflict 뒤 같은 토큰으로 resolve하면 그 계정으로 들어간다 (구글과 같은 흐름)', async () => {
  const { db, close } = await testDb();
  try {
    const now = new Date(START);
    const first = await loginGuest(db, now);
    await linkIdentity(db, first.session, { provider: 'kakao', idToken: await kakaoToken(db, first.userId, now, '3141592653') }, verify, now, summarize);

    // 새 폰: 손님으로 시작해서 같은 카카오 계정으로 로그인
    const phone = await loginGuest(db, now);
    const idToken = await kakaoToken(db, phone.userId, now, '3141592653');
    await assert.rejects(linkIdentity(db, phone.session, { provider: 'kakao', idToken }, verify, now, summarize), rule(409, 'link_conflict'));
    const moved = await resolveLink(db, phone.session, { provider: 'kakao', idToken }, verify, now, TTL_DAYS, noPolicy);
    assert.equal(moved.userId, first.userId);
    assert.deepEqual(await listProviders(db, first.userId), ['guest', 'kakao']);
  } finally {
    await close();
  }
});

/** 조립한 서버 (카카오 확인기는 테스트 공개 키) */
const server = (db: Db) => buildServer({ db, config: testConfig, now: fakeClock(START), verify });
const codeOf = (body: unknown) => (body as { error?: { code?: string } } | null)?.error?.code;

async function linkOver(handler: ReturnType<typeof server>, token: string, provider: 'google' | 'kakao', sub: string, path = '/v2/auth/link') {
  const nonce = ((await call(handler, 'POST', '/v2/auth/nonce', { token })).body as { nonce: string }).nonce;
  const idToken = provider === 'kakao' ? await kakao.sign({ sub, nonce }) : await google.sign({ sub, nonce });
  return call(handler, 'POST', path, { token, body: { provider, idToken } });
}

test('연결: kakao_login_enabled 0이면 403 feature_off (구글은 그대로 된다)', async () => {
  const { db, close } = await testDb();
  try {
    const handler = server(db);
    const me = await loginGuest(db, new Date(START));
    for (const path of ['/v2/auth/link', '/v2/auth/link/resolve']) {
      const off = await linkOver(handler, me.token, 'kakao', '3141592653', path);
      assert.equal(off.status, 403, path);
      assert.equal(codeOf(off.body), 'feature_off', path);
      assert.match((off.body as { error: { message: string } }).error.message, /카카오/);
    }
    assert.deepEqual(await listProviders(db, me.userId), ['guest']);
    // 구글은 스위치와 상관없다 (다른 손님으로: 한 기록에는 수단 하나만)
    const googleUser = await loginGuest(db, new Date(START));
    assert.equal((await linkOver(handler, googleUser.token, 'google', 'google-sub-1')).status, 200);

    // 운영자가 켜면 카카오도 이어진다
    await db.transaction((tx) => setNumber(tx, 'kakao_login_enabled', 1));
    const on = await linkOver(handler, me.token, 'kakao', '3141592653');
    assert.equal(on.status, 200);
    assert.deepEqual(on.body, { linked: true, providers: ['guest', 'kakao'] });

    // 다시 꺼도 이미 이은 사람은 그대로 쓰고(세션·로그아웃·삭제), 새로 잇는 것만 막힌다
    await db.transaction((tx) => setNumber(tx, 'kakao_login_enabled', 0));
    const other = await loginGuest(db, new Date(START));
    assert.equal((await linkOver(handler, other.token, 'kakao', '2718281828')).status, 403);
    assert.equal((await call(handler, 'GET', '/v2/me', { token: me.token })).status, 200);
    assert.equal((await call(handler, 'POST', '/v2/auth/logout', { token: me.token })).status, 200);
  } finally {
    await close();
  }
});

test('chooseVerifier: 카카오는 KAKAO_APP_KEYS로 확인하고, 개발용 로그인(devAuth)일 때만 dev 토큰을 카카오로 받는다', async () => {
  for (const devAuth of [false, true]) {
    const { db, close } = await testDb();
    try {
      await db.transaction((tx) => setNumber(tx, 'kakao_login_enabled', 1));
      const config: Config = { ...testConfig, devAuth, kakaoAppKeys: [KAKAO_APP_KEY] };
      const handler = buildServer({ db, config, now: fakeClock(START), verify: chooseVerifier(config) });
      const me = await loginGuest(db, new Date(START));
      const nonce = ((await call(handler, 'POST', '/v2/auth/nonce', { token: me.token })).body as { nonce: string }).nonce;
      // dev 토큰은 서명된 토큰 모양이 아니라서, 운영 확인기는 카카오 공개 키를 받아 오기 전에 거절한다 (바깥을 부르지 않는다)
      const res = await call(handler, 'POST', '/v2/auth/link', { token: me.token, body: { provider: 'kakao', idToken: `dev:kakao-dev-1:${nonce}` } });
      if (devAuth) {
        assert.equal(res.status, 200);
        assert.deepEqual(res.body, { linked: true, providers: ['guest', 'kakao'] });
      } else {
        assert.equal(res.status, 401);
        assert.equal(codeOf(res.body), 'token_invalid');
      }
    } finally {
      await close();
    }
  }
});

test('닉네임·이메일이 든 카카오 토큰으로 잇고 이어 해도 서버에는 회원번호만 남는다 (DB 전체와 로그에 닉네임·이메일이 없다)', async () => {
  const { db, close } = await testDb();
  const logged: string[] = [];
  const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  const keep = (...args: unknown[]) => void logged.push(args.map(String).join(' '));
  Object.assign(console, { log: keep, warn: keep, error: keep, info: keep });
  try {
    await db.transaction((tx) => setNumber(tx, 'kakao_login_enabled', 1));
    const clock = fakeClock(START);
    const handler = buildServer({ db, config: testConfig, now: clock, verify });
    // 운영자의 카카오 앱은 닉네임을 '이용 중 동의'로 두어 묻지 않지만, 동의한 사람의 토큰에는 들어올 수 있다
    const profile = { nickname: '라이언닉네임', picture: 'https://k.kakaocdn.net/ryan.jpg', email: 'ryan@kakao.example' };
    const first = await loginGuest(db, new Date(START));
    const linked = await call(handler, 'POST', '/v2/auth/link', { token: first.token, body: { provider: 'kakao', idToken: await kakaoToken(db, first.userId, new Date(START), '3141592653', profile) } });
    assert.equal(linked.status, 200, JSON.stringify(linked.body));

    // 다른 기기(새 손님)에서 같은 카카오로: 충돌 → 이어 하기
    const second = await loginGuest(db, new Date(START));
    const idToken = await kakaoToken(db, second.userId, new Date(START), '3141592653', profile);
    assert.equal((await call(handler, 'POST', '/v2/auth/link', { token: second.token, body: { provider: 'kakao', idToken } })).status, 409);
    assert.equal((await call(handler, 'POST', '/v2/auth/link/resolve', { token: second.token, body: { provider: 'kakao', idToken } })).status, 200);

    const everything = JSON.stringify(await dumpAppSchema(db));
    for (const secret of Object.values(profile)) {
      assert.ok(!everything.includes(secret), `DB에 ${secret}이 남았다`);
      assert.ok(!logged.join('\n').includes(secret), `로그에 ${secret}이 남았다`);
    }
    assert.ok(everything.includes('3141592653'), '회원번호는 남는다');
  } finally {
    Object.assign(console, saved);
    await close();
  }
});
