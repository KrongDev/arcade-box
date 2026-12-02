import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { test } from 'node:test';
import { devVerifier, kakaoUnlinkApi, MAX_UNLINK_ATTEMPTS, type KakaoUnlink } from '../../src/account/index.ts';
import { kakaoUnlinks as kakaoUnlinksTable, userIdentities as userIdentitiesTable } from '../../src/account/schema.ts';
import { setNumber } from '../../src/admin/index.ts';
import { adminActions } from '../../src/admin/schema.ts';
import { kakaoUnlinkForgetCommand, kakaoUnlinkRetryCommand, kakaoUnlinks } from '../../src/kakao.ts';
import { buildServer } from '../../src/server.ts';
import { runCli } from '../../src/shared/cli/index.ts';
import { sha256Hex } from '../../src/shared/crypto.ts';
import type { Db } from '../../src/shared/db/index.ts';
import { fakeIo } from '../helpers/cli.ts';
import { fakeClock } from '../helpers/clock.ts';
import { testDb } from '../helpers/db.ts';
import { call, type Handler } from '../helpers/http.ts';
import { dumpAppSchema, tablesContaining } from '../helpers/scan.ts';
import { loginGuest, testConfig } from './helpers.ts';

const START = '2026-12-01T03:00:00.000Z';
/** 자동으로 다시 해 보는 간격(10분)보다 조금 길게 */
const LATER_MS = 11 * 60 * 1000;
/** 테스트용 어드민 키. 이 값이 로그·응답·DB·명령 출력 어디에도 나오면 안 된다 */
const ADMIN_KEY = 'adminKEY0123456789abcdef01234567';

/** 부른 회원번호를 적고 정해 둔 답을 주는 가짜 끊기 */
function fakeUnlink(answer: (sub: string, call: number) => 'done' | 'failed') {
  const calls: string[] = [];
  const unlink: KakaoUnlink = async (sub) => {
    calls.push(sub);
    return answer(sub, calls.length);
  };
  return { calls, unlink };
}

/** 조립한 서버 (카카오 스위치는 켜고, 로그인은 개발용 토큰) */
async function world(db: Db, unlink: KakaoUnlink | null) {
  await db.transaction((tx) => setNumber(tx, 'kakao_login_enabled', 1));
  const clock = fakeClock(START);
  const unlinks = kakaoUnlinks(db, testConfig, unlink);
  const handler = buildServer({ db, config: testConfig, now: clock, verify: devVerifier(), kakaoUnlinks: unlinks });
  return { clock, unlinks, handler };
}

/** 손님 하나를 만들고 주어진 수단을 잇는다 */
async function userWith(db: Db, handler: Handler, links: Array<['google' | 'kakao', string]>) {
  const me = await loginGuest(db, new Date(START));
  for (const [provider, sub] of links) {
    const nonce = ((await call(handler, 'POST', '/v2/auth/nonce', { token: me.token })).body as { nonce: string }).nonce;
    const res = await call(handler, 'POST', '/v2/auth/link', { token: me.token, body: { provider, idToken: `dev:${sub}:${nonce}` } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  }
  return me;
}

const waiting = (db: Db) => db.select({ subject: kakaoUnlinksTable.subject, attempts: kakaoUnlinksTable.attempts }).from(kakaoUnlinksTable).orderBy(kakaoUnlinksTable.subject);
const actions = (db: Db) => db.select().from(adminActions).orderBy(adminActions.id);

/** 이 동안 찍힌 콘솔 줄을 모은다 */
async function capturingConsole<T>(run: () => Promise<T>): Promise<{ result: T; logged: string }> {
  const lines: string[] = [];
  const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  const keep = (...args: unknown[]) => void lines.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : String(a))).join(' '));
  Object.assign(console, { log: keep, warn: keep, error: keep, info: keep });
  try {
    return { result: await run(), logged: lines.join('\n') };
  } finally {
    Object.assign(console, saved);
  }
}

test('kakaoUnlinkApi: POST kapi.kakao.com/v1/user/unlink에 KakaoAK 어드민 키와 target_id_type=user_id&target_id=<sub>를 보낸다', async () => {
  const seen: Array<{ url: string; method?: string; headers: Record<string, string>; body: string }> = [];
  let status = 200;
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), method: init?.method, headers: Object.fromEntries(new Headers(init?.headers).entries()), body: String(init?.body) });
    // 카카오의 오류 본문이 키나 회원번호를 되돌려 준다고 쳐도 로그에 남지 않아야 한다
    return new Response(status === 200 ? '{"id":3141592653}' : `{"msg":"bad ${ADMIN_KEY} 3141592653","code":-401}`, { status });
  }) as typeof globalThis.fetch;
  const unlink = kakaoUnlinkApi(ADMIN_KEY, { fetch });

  const { result, logged } = await capturingConsole(async () => {
    const out = [await unlink('3141592653')];
    for (const s of [400, 401, 500]) {
      status = s;
      out.push(await unlink('3141592653'));
    }
    return out;
  });
  assert.deepEqual(result, ['done', 'failed', 'failed', 'failed']);
  assert.deepEqual(seen[0], {
    url: 'https://kapi.kakao.com/v1/user/unlink',
    method: 'POST',
    headers: { authorization: `KakaoAK ${ADMIN_KEY}`, 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
    body: 'target_id_type=user_id&target_id=3141592653',
  });
  assert.equal(seen.length, 4);
  // 실패는 HTTP 상태만 남긴다: 키, 카카오의 응답 본문, 회원번호는 남기지 않는다
  assert.match(logged, /401/);
  for (const secret of [ADMIN_KEY, '3141592653', 'bad ']) assert.ok(!logged.includes(secret), `로그에 ${secret}이 남았다`);
});

test('kakaoUnlinkApi: 카카오 쪽에서 이미 끊긴 사용자(오류 코드 -101)는 끊은 것으로 보고, 다른 오류 코드는 failed', async () => {
  // 카카오 개발자 문서 '에러 코드': -101(HTTP 400) = 해당 앱에 카카오계정 연결이 완료되지 않은 사용자
  let answer = { status: 400, body: `{"msg":"NotRegisteredUserException ${ADMIN_KEY} 3141592653","code":-101}` };
  const fetch = (async () => new Response(answer.body, { status: answer.status })) as typeof globalThis.fetch;
  const unlink = kakaoUnlinkApi(ADMIN_KEY, { fetch });
  const { result, logged } = await capturingConsole(async () => {
    const out = [await unlink('3141592653')];
    for (const next of [
      { status: 400, body: '{"msg":"already linked","code":-102}' },
      { status: 400, body: '{"msg":"not found","code":"-101"}' },
      { status: 400, body: 'not json -101' },
      { status: 500, body: '{"code":-101}' },
    ]) {
      answer = next;
      out.push(await unlink('3141592653'));
    }
    return out;
  });
  // HTTP 400의 숫자 -101만 이미 끊긴 것이다 (모양이 다르거나 서버 오류면 다시 해 본다)
  assert.deepEqual(result, ['done', 'failed', 'failed', 'failed', 'failed']);
  for (const secret of [ADMIN_KEY, '3141592653', 'NotRegistered']) assert.ok(!logged.includes(secret), `로그에 ${secret}이 남았다`);
});

test('kakaoUnlinkApi: 연결이 안 되거나 시간 안에 답이 없으면 failed이고, 기다리는 시간에는 제한이 있다', async () => {
  const down = kakaoUnlinkApi(ADMIN_KEY, {
    fetch: (async () => {
      throw new TypeError(`fetch failed ${ADMIN_KEY}`);
    }) as typeof globalThis.fetch,
  });
  // 답을 주지 않는 카카오: 신호(signal)로 끊길 때까지 기다린다
  const slow = kakaoUnlinkApi(ADMIN_KEY, {
    timeoutMs: 50,
    fetch: ((_url: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)))) as typeof globalThis.fetch,
  });
  const started = Date.now();
  const { result, logged } = await capturingConsole(async () => [await down('3141592653'), await slow('3141592653')]);
  assert.deepEqual(result, ['failed', 'failed']);
  assert.ok(Date.now() - started < 2000, '시간 제한에서 끊긴다');
  assert.ok(!logged.includes(ADMIN_KEY), '오류 글에 섞인 키도 남기지 않는다');
  assert.ok(!logged.includes('3141592653'));
});

test('계정 삭제: 카카오가 이어진 사용자를 지우면 끊기를 그 sub로 한 번 부르고 기다림 표가 빈다', async () => {
  const { db, close } = await testDb();
  try {
    const fake = fakeUnlink(() => 'done');
    const { handler, unlinks } = await world(db, fake.unlink);
    // 구글과 카카오를 둘 다 이은 사람: 카카오 끊기는 한 번 (Review Focus 3).
    // 12-02부터 새로 둘 다 잇지는 않지만(409 already_linked) 그 전에 둘 다 이은 기록이 있을 수 있어 표에 바로 넣는다
    const both = await userWith(db, handler, [['kakao', '3141592653']]);
    await db.insert(userIdentitiesTable).values({ userId: both.userId, provider: 'google', subject: 'google-sub-1', createdAt: new Date(START), lastUsedAt: new Date(START) });
    const res = await call(handler, 'DELETE', '/v2/me', { token: both.token });
    assert.deepEqual([res.status, res.body], [200, { deleted: true }]);
    await unlinks.settled();
    assert.deepEqual(fake.calls, ['3141592653']);
    assert.deepEqual(await waiting(db), []);
    assert.deepEqual(await actions(db), [], '잘 끊겼으면 운영 기록을 남기지 않는다');

    // 카카오를 잇지 않은 사람(손님, 구글만)을 지우면 부르지 않는다
    for (const links of [[], [['google', 'google-sub-2']]] as Array<Array<['google' | 'kakao', string]>>) {
      const other = await userWith(db, handler, links);
      assert.equal((await call(handler, 'DELETE', '/v2/me', { token: other.token })).status, 200);
      await unlinks.settled();
    }
    assert.deepEqual(fake.calls, ['3141592653']);
    assert.deepEqual(await tablesContaining(db, ['3141592653']), [], '끊은 뒤에는 회원번호가 어디에도 남지 않는다');
  } finally {
    await close();
  }
});

test('계정 삭제: 끊기가 실패해도 삭제는 끝나고 기다림 표에 attempts 1로 남는다. 다음 삭제 때 다시 해 본다', async () => {
  const { db, close } = await testDb();
  try {
    let kakaoUp = false;
    const fake = fakeUnlink(() => (kakaoUp ? 'done' : 'failed'));
    const { handler, unlinks, clock } = await world(db, fake.unlink);
    const me = await userWith(db, handler, [['kakao', '3141592653']]);
    const res = await call(handler, 'DELETE', '/v2/me', { token: me.token });
    assert.deepEqual([res.status, res.body], [200, { deleted: true }], '카카오가 실패해도 삭제는 끝난다');
    await unlinks.settled();
    assert.deepEqual(await waiting(db), [{ subject: '3141592653', attempts: 1 }]);
    assert.equal((await call(handler, 'GET', '/v2/me', { token: me.token })).status, 401, '계정은 지워졌다');

    // 곧바로 이어진 다른 삭제는 다시 해 보지 않는다 (카카오가 막힌 동안 횟수를 한꺼번에 쓰지 않게 10분을 둔다)
    const soon = await userWith(db, handler, []);
    await call(handler, 'DELETE', '/v2/me', { token: soon.token });
    await unlinks.settled();
    assert.equal(fake.calls.length, 1);

    // 10분 뒤의 다음 삭제가 남은 것을 다시 해 본다
    kakaoUp = true;
    clock.advance(LATER_MS);
    const next = await userWith(db, handler, []);
    await call(handler, 'DELETE', '/v2/me', { token: next.token });
    await unlinks.settled();
    assert.deepEqual(fake.calls, ['3141592653', '3141592653']);
    assert.deepEqual(await waiting(db), []);
  } finally {
    await close();
  }
});

test('계정 삭제: 5번 실패하면 더 부르지 않고 운영 기록에 남긴다', async () => {
  const { db, close } = await testDb();
  try {
    const fake = fakeUnlink(() => 'failed');
    const { handler, unlinks, clock } = await world(db, fake.unlink);
    const me = await userWith(db, handler, [['kakao', '3141592653']]);
    await call(handler, 'DELETE', '/v2/me', { token: me.token });
    await unlinks.settled();
    // 삭제가 이어질 때마다(10분 넘게 떨어져) 다시 해 본다
    for (let i = 0; i < 6; i++) {
      clock.advance(LATER_MS);
      const other = await userWith(db, handler, []);
      await call(handler, 'DELETE', '/v2/me', { token: other.token });
      await unlinks.settled();
    }
    assert.equal(MAX_UNLINK_ATTEMPTS, 5);
    assert.equal(fake.calls.length, 5, '5번에서 멈춘다');
    assert.deepEqual(await waiting(db), [{ subject: '3141592653', attempts: 5 }], '명령으로 다시 해 볼 수 있게 남겨 둔다');

    const rows = await actions(db);
    assert.deepEqual(
      rows.map((r) => [r.actor, r.action, r.targetUserId, r.targetRef, r.params]),
      [['server', 'account.kakao_unlink_gave_up', null, sha256Hex('3141592653'), { attempts: 5 }]],
    );
    assert.match(rows[0].reason, /카카오 연결 끊기 5번 실패/);
    // 운영 기록에는 회원번호 대신 해시만 있다
    assert.ok(!JSON.stringify(rows).includes('3141592653'));
  } finally {
    await close();
  }
});

test('어드민 키가 없으면 끊기를 부르지 않고 기다림 표에 남긴다 (키 값은 어디에도 찍히지 않는다)', async () => {
  const { db, close } = await testDb();
  try {
    // 어드민 키가 없는 설정: 조립이 끊기를 만들지 않는다
    assert.equal(testConfig.kakaoAdminKey, null);
    const { handler, unlinks } = await world(db, null);
    const me = await userWith(db, handler, [['kakao', '3141592653']]);
    assert.equal((await call(handler, 'DELETE', '/v2/me', { token: me.token })).status, 200);
    await unlinks.settled();
    assert.deepEqual(await waiting(db), [{ subject: '3141592653', attempts: 0 }], '부르지 않았으니 실패한 횟수도 0이다');
    const rows = await actions(db);
    assert.deepEqual(
      rows.map((r) => [r.actor, r.action, r.targetRef]),
      [['server', 'account.kakao_unlink_no_admin_key', sha256Hex('3141592653')]],
    );
    assert.match(rows[0].reason, /KAKAO_ADMIN_KEY/);

    // 운영자가 키를 넣은 뒤 명령으로 끊는다
    const fake = fakeUnlink(() => 'done');
    const io = fakeIo();
    assert.equal(await runCli(['account', 'kakao-unlink-retry', '--reason', '어드민 키를 넣음', '--yes'], [kakaoUnlinkRetryCommand(db, 'ops-kim', kakaoUnlinks(db, testConfig, fake.unlink))], io), 0, io.text());
    assert.deepEqual(fake.calls, ['3141592653']);
    assert.deepEqual(await waiting(db), []);
  } finally {
    await close();
  }
});

test('계정 삭제는 카카오의 답을 기다리지 않는다 (답이 오지 않아도 바로 끝난다)', { timeout: 10_000 }, async () => {
  const { db, close } = await testDb();
  try {
    const calls: string[] = [];
    const never: KakaoUnlink = (sub) => {
      calls.push(sub);
      return new Promise(() => {});
    };
    const { handler } = await world(db, never);
    const me = await userWith(db, handler, [['kakao', '3141592653']]);
    const res = await call(handler, 'DELETE', '/v2/me', { token: me.token });
    assert.deepEqual([res.status, res.body], [200, { deleted: true }]);
    assert.deepEqual(calls, ['3141592653'], '끊기는 불렀다');
    assert.deepEqual(await waiting(db), [{ subject: '3141592653', attempts: 0 }], '끝나기 전까지는 기다림 표에 있다');
  } finally {
    await close();
  }
});

test('끊기를 기다리는 카카오 계정을 다시 이으면 기다림 표에서 빠진다 (새 연결을 끊지 않는다)', async () => {
  const { db, close } = await testDb();
  try {
    const fake = fakeUnlink(() => 'failed');
    const { handler, unlinks } = await world(db, fake.unlink);
    const first = await userWith(db, handler, [['kakao', '3141592653']]);
    await call(handler, 'DELETE', '/v2/me', { token: first.token });
    await unlinks.settled();
    assert.deepEqual(await waiting(db), [{ subject: '3141592653', attempts: 1 }]);
    await userWith(db, handler, [['kakao', '3141592653']]);
    assert.deepEqual(await waiting(db), []);
  } finally {
    await close();
  }
});

test('다시 해 보는 사이에 그 카카오를 다시 이었으면 끊지 않는다 (표를 읽은 뒤 이은 연결)', async () => {
  const { db, close } = await testDb();
  try {
    const failing = fakeUnlink(() => 'failed');
    const { handler, unlinks } = await world(db, failing.unlink);
    for (const sub of ['1000000001', '1000000002']) {
      const u = await userWith(db, handler, [['kakao', sub]]);
      await call(handler, 'DELETE', '/v2/me', { token: u.token });
      await unlinks.settled();
    }
    assert.deepEqual((await waiting(db)).map((r) => r.subject), ['1000000001', '1000000002']);

    // 명령이 표를 읽은 뒤, 첫 번째를 끊는 동안 누군가 두 번째 카카오로 다시 잇는다
    const racing = fakeUnlink(() => 'done');
    const unlink: KakaoUnlink = async (sub) => {
      if (sub === '1000000001') await userWith(db, handler, [['kakao', '1000000002']]);
      return racing.unlink(sub);
    };
    const io = fakeIo();
    assert.equal(await runCli(['account', 'kakao-unlink-retry', '--reason', '다시', '--yes'], [kakaoUnlinkRetryCommand(db, 'ops-kim', kakaoUnlinks(db, testConfig, unlink))], io), 0, io.text());
    assert.deepEqual(racing.calls, ['1000000001'], '다시 이은 1000000002는 끊지 않는다');
    assert.deepEqual(await waiting(db), []);
  } finally {
    await close();
  }
});

test('기다림 표에 남아 있어도 그 카카오가 지금 이어져 있으면 끊지 않고 표에서 뺀다', async () => {
  const { db, close } = await testDb();
  try {
    const fake = fakeUnlink(() => 'done');
    const { handler, unlinks, clock } = await world(db, fake.unlink);
    // 지금 이어져 있는 카카오인데 (어떤 까닭으로든) 기다림 표에도 있다
    await userWith(db, handler, [['kakao', '3141592653']]);
    await db.insert(kakaoUnlinksTable).values({ subject: '3141592653', createdAt: new Date(START) });
    clock.advance(LATER_MS);
    const other = await userWith(db, handler, []);
    await call(handler, 'DELETE', '/v2/me', { token: other.token });
    await unlinks.settled();
    assert.deepEqual(fake.calls, [], '이어진 연결은 끊지 않는다');
    assert.deepEqual(await waiting(db), []);
  } finally {
    await close();
  }
});

test('account kakao-unlink-retry: 남은 끊기를 (5번 실패해 멈춘 것도) 다시 해 보고 운영 기록을 남긴다', async () => {
  const { db, close } = await testDb();
  try {
    const failing = fakeUnlink(() => 'failed');
    const { handler, unlinks, clock } = await world(db, failing.unlink);
    for (const sub of ['1000000001', '1000000002']) {
      const u = await userWith(db, handler, [['kakao', sub]]);
      await call(handler, 'DELETE', '/v2/me', { token: u.token });
      await unlinks.settled();
    }
    // 1000000001은 5번 실패해 멈추게 한다
    await db.update(kakaoUnlinksTable).set({ attempts: 5 }).where(eq(kakaoUnlinksTable.subject, '1000000001'));
    assert.deepEqual(await waiting(db), [
      { subject: '1000000001', attempts: 5 },
      { subject: '1000000002', attempts: 1 },
    ]);

    // 까닭이 없으면 거절하고, 확인에 아니오라고 하면 아무것도 하지 않는다
    const answers = fakeUnlink((sub) => (sub === '1000000001' ? 'done' : 'failed'));
    const command = [kakaoUnlinkRetryCommand(db, 'ops-kim', kakaoUnlinks(db, testConfig, answers.unlink))];
    assert.equal(await runCli(['account', 'kakao-unlink-retry', '--yes'], command, fakeIo()), 1);
    const no = fakeIo(false);
    assert.equal(await runCli(['account', 'kakao-unlink-retry', '--reason', '카카오 장애 끝'], command, no), 1);
    assert.match(no.text(), /2개/);
    assert.deepEqual(answers.calls, []);

    // 10분이 지나지 않았어도 명령은 바로 다시 해 본다
    clock.advance(1000);
    const io = fakeIo();
    assert.equal(await runCli(['account', 'kakao-unlink-retry', '--reason', '카카오 장애 끝', '--yes'], command, io), 0, io.text());
    assert.deepEqual(answers.calls.sort(), ['1000000001', '1000000002']);
    assert.match(io.text(), /끊음 1/);
    assert.match(io.text(), /실패 1/);
    assert.deepEqual(await waiting(db), [{ subject: '1000000002', attempts: 2 }]);
    const rows = await actions(db);
    assert.deepEqual(
      rows.map((r) => [r.actor, r.action, r.reason]),
      [['ops-kim', 'account.kakao_unlink_retry', '카카오 장애 끝']],
    );
    assert.ok(!JSON.stringify(rows).includes('100000000'), '운영 기록에 회원번호가 없다');

    // 어드민 키가 없으면 명령도 거절한다 (키를 넣으라고 알려 준다)
    const nokey = fakeIo();
    assert.equal(await runCli(['account', 'kakao-unlink-retry', '--reason', '시험', '--yes'], [kakaoUnlinkRetryCommand(db, 'ops-kim', kakaoUnlinks(db, testConfig, null))], nokey), 1);
    assert.match(nokey.text(), /KAKAO_ADMIN_KEY/);
  } finally {
    await close();
  }
});

test('어드민 키는 로그·응답·DB·운영 기록·명령 출력 어디에도 찍히지 않는다 (진짜 끊기 구현, 가짜 카카오)', async () => {
  const { db, close } = await testDb();
  try {
    // 카카오가 늘 401과 함께 받은 머리글을 되돌려 준다고 친다
    const fetch = (async (_url: string | URL | Request, init?: RequestInit) =>
      new Response(`{"msg":"${new Headers(init?.headers).get('authorization')}","code":-401}`, { status: 401 })) as typeof globalThis.fetch;
    const unlink = kakaoUnlinkApi(ADMIN_KEY, { fetch });
    const { handler, unlinks, clock } = await world(db, unlink);
    const config = { ...testConfig, kakaoAdminKey: ADMIN_KEY };
    const { result, logged } = await capturingConsole(async () => {
      const out: string[] = [];
      const me = await userWith(db, handler, [['kakao', '3141592653']]);
      const res = await call(handler, 'DELETE', '/v2/me', { token: me.token });
      out.push(res.raw.toString('utf8'));
      await unlinks.settled();
      for (let i = 0; i < 5; i++) {
        clock.advance(LATER_MS);
        const other = await userWith(db, handler, []);
        out.push((await call(handler, 'DELETE', '/v2/me', { token: other.token })).raw.toString('utf8'));
        await unlinks.settled();
      }
      const io = fakeIo();
      await runCli(['account', 'kakao-unlink-retry', '--reason', '다시', '--yes'], [kakaoUnlinkRetryCommand(db, 'ops-kim', kakaoUnlinks(db, config, unlink))], io);
      out.push(io.text());
      return out.join('\n');
    });
    assert.deepEqual(await waiting(db), [{ subject: '3141592653', attempts: 6 }], '모두 실패했다');
    assert.ok(!result.includes(ADMIN_KEY), '응답과 명령 출력');
    assert.ok(!logged.includes(ADMIN_KEY), '로그');
    assert.ok(!JSON.stringify(await dumpAppSchema(db)).includes(ADMIN_KEY), 'DB (운영 기록 포함)');
  } finally {
    await close();
  }
});

test('account kakao-unlink-forget: 끊을 수 없는 기다림(카카오 계정을 탈퇴함 등)을 운영 기록의 해시로 골라 빼고 운영 기록을 남긴다', async () => {
  const { db, close } = await testDb();
  try {
    const failing = fakeUnlink(() => 'failed');
    const { handler, unlinks } = await world(db, failing.unlink);
    for (const sub of ['1000000001', '1000000002']) {
      const u = await userWith(db, handler, [['kakao', sub]]);
      await call(handler, 'DELETE', '/v2/me', { token: u.token });
      await unlinks.settled();
    }
    // 어드민 키가 없어도 쓸 수 있다 (카카오를 부르지 않는다)
    const command = [kakaoUnlinkForgetCommand(db, 'ops-kim')];
    const hash = sha256Hex('1000000001');

    // 까닭이나 해시가 없으면, 모르는 해시면 거절하고 아무것도 바꾸지 않는다
    assert.equal(await runCli(['account', 'kakao-unlink-forget', '--hash', hash, '--yes'], command, fakeIo()), 1);
    assert.equal(await runCli(['account', 'kakao-unlink-forget', '--reason', '카카오 탈퇴', '--yes'], command, fakeIo()), 1);
    const unknown = fakeIo();
    assert.equal(await runCli(['account', 'kakao-unlink-forget', '--hash', sha256Hex('9999999999'), '--reason', '카카오 탈퇴', '--yes'], command, unknown), 1);
    assert.match(unknown.text(), /기다리는 끊기가 없어요/);
    // 확인에 아니오라고 하면 그대로다
    assert.equal(await runCli(['account', 'kakao-unlink-forget', '--hash', hash, '--reason', '카카오 탈퇴'], command, fakeIo(false)), 1);
    assert.equal((await waiting(db)).length, 2);

    const io = fakeIo();
    assert.equal(await runCli(['account', 'kakao-unlink-forget', '--hash', hash, '--reason', '카카오 계정을 탈퇴해 끊을 수 없음', '--yes'], command, io), 0, io.text());
    assert.deepEqual((await waiting(db)).map((r) => r.subject), ['1000000002'], '그 행만 빠진다');
    const rows = await actions(db);
    assert.deepEqual(
      rows.map((r) => [r.actor, r.action, r.targetRef, r.reason]),
      [['ops-kim', 'account.kakao_unlink_forget', hash, '카카오 계정을 탈퇴해 끊을 수 없음']],
    );
    assert.ok(!io.text().includes('1000000001') && !JSON.stringify(rows).includes('1000000001'), '회원번호는 출력·운영 기록에 없다');
    assert.deepEqual(failing.calls, ['1000000001', '1000000002'], '카카오를 더 부르지 않는다');
  } finally {
    await close();
  }
});
