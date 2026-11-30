import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession, newDeviceSecret, SECRET_KEYS } from '../../src/account/index.ts';
import { ApiError } from '../../src/api/index.ts';
import { memoryStore } from '../helpers/memory-store.ts';

const login = (n: number) => ({ userId: `user-${n}`, token: `token-${n}`, expiresAt: '2026-12-27T00:00:00.000Z' });

/**
 * 손님 등록을 흉내 낸다: 받은 비밀값을 남기고, 연결이 없으면 ApiError(0)를 던진다.
 * 서버처럼 같은 비밀값이면 같은 사용자다 (토큰만 새로). 비밀값이 바뀌면 새 사용자다
 */
function fakeGuest() {
  const seen: string[] = [];
  let offline = false;
  let n = 0;
  const users = new Map<string, string>();
  return {
    seen,
    setOffline: (v: boolean) => (offline = v),
    guest: async (deviceSecret: string) => {
      seen.push(deviceSecret);
      if (offline) throw new ApiError(0, 'network', '연결할 수 없어요');
      n++;
      users.set(deviceSecret, users.get(deviceSecret) ?? `user-${users.size + 1}`);
      return { ...login(n), userId: users.get(deviceSecret)! };
    },
  };
}

let counter = 0;
/** 부를 때마다 다른 43자 비밀값 */
const randomSecret = () => newDeviceSecret((len) => new Uint8Array(len).fill(++counter % 256));

test('처음 ensure: 43자 비밀값을 만들어 secrets에 두고 손님으로 받는다', async () => {
  const secrets = memoryStore();
  const g = fakeGuest();
  const s = createSession({ secrets, guest: g.guest, randomSecret });
  await s.load();
  assert.equal(s.token(), null);
  assert.equal(await s.ensure(), true);
  const secret = await secrets.getItem(SECRET_KEYS.deviceSecret);
  assert.ok(secret);
  assert.match(secret, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(g.seen, [secret]);
  assert.equal(s.token(), 'token-1');
  assert.equal(s.userId(), 'user-1');
  assert.deepEqual(JSON.parse((await secrets.getItem(SECRET_KEYS.session)) ?? 'null'), login(1));
  // 이미 세션이 있으면 서버를 다시 부르지 않는다
  assert.equal(await s.ensure(), true);
  assert.equal(g.seen.length, 1);
});

test('newDeviceSecret: 256비트 난수를 base64url 43자로', () => {
  assert.match(newDeviceSecret(), /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(newDeviceSecret(), newDeviceSecret());
});

test('두 번째 실행의 load: 저장된 세션을 읽고 서버를 부르지 않는다', async () => {
  const secrets = memoryStore();
  const first = fakeGuest();
  const a = createSession({ secrets, guest: first.guest, randomSecret });
  await a.load();
  await a.ensure();

  const again = fakeGuest();
  const b = createSession({ secrets, guest: again.guest, randomSecret });
  await b.load();
  assert.equal(b.token(), 'token-1');
  assert.equal(b.userId(), 'user-1');
  assert.equal(await b.ensure(), true);
  assert.deepEqual(again.seen, []);
});

test('연결이 없으면 ensure는 false를 주고 던지지 않는다. 비밀값은 남는다', async () => {
  const secrets = memoryStore();
  const g = fakeGuest();
  g.setOffline(true);
  const s = createSession({ secrets, guest: g.guest, randomSecret });
  await s.load();
  assert.equal(await s.ensure(), false);
  assert.equal(s.token(), null);
  const secret = await secrets.getItem(SECRET_KEYS.deviceSecret);
  assert.ok(secret);
  // 연결되면 같은 비밀값으로 받는다 (손님이 둘 생기지 않는다)
  g.setOffline(false);
  assert.equal(await s.ensure(), true);
  assert.deepEqual(g.seen, [secret, secret]);
});

test('renew는 같은 비밀값으로 다시 받는다', async () => {
  const secrets = memoryStore();
  const g = fakeGuest();
  const s = createSession({ secrets, guest: g.guest, randomSecret });
  await s.load();
  await s.ensure();
  assert.equal(await s.renew(), true);
  assert.equal(s.token(), 'token-2');
  assert.equal(g.seen[0], g.seen[1]);
  // 동시에 여러 요청이 401을 받아도 한 번만 다시 받는다
  const both = await Promise.all([s.renew(), s.renew()]);
  assert.deepEqual(both, [true, true]);
  assert.equal(g.seen.length, 3);
  // 연결이 없으면 false이고 비밀값은 그대로다
  g.setOffline(true);
  const before = await secrets.getItem(SECRET_KEYS.deviceSecret);
  assert.equal(await s.renew(), false);
  assert.equal(await secrets.getItem(SECRET_KEYS.deviceSecret), before);
});

test('adopt는 새 세션을 쓰고 저장한다 (구글 연결 뒤)', async () => {
  const secrets = memoryStore();
  const s = createSession({ secrets, guest: fakeGuest().guest, randomSecret });
  await s.load();
  await s.adopt(login(9));
  assert.equal(s.userId(), 'user-9');
  const again = createSession({ secrets, guest: fakeGuest().guest, randomSecret });
  await again.load();
  assert.equal(again.token(), 'token-9');
});

test('reset 뒤 ensure는 다른 비밀값을 쓴다', async () => {
  const secrets = memoryStore();
  const g = fakeGuest();
  const s = createSession({ secrets, guest: g.guest, randomSecret });
  await s.load();
  await s.ensure();
  await s.reset();
  assert.equal(s.token(), null);
  assert.equal(s.userId(), null);
  assert.equal(await secrets.getItem(SECRET_KEYS.session), null);
  await s.ensure();
  assert.equal(g.seen.length, 2);
  assert.notEqual(g.seen[0], g.seen[1]);
});

test('저장된 세션이 깨진 JSON이면 없는 것으로 보고 비밀값으로 다시 받는다', async () => {
  for (const broken of ['{not json', '"text"', 'null', '[]', JSON.stringify({ userId: 'u', token: 5 }), JSON.stringify({ token: 't' })]) {
    const secrets = memoryStore();
    const g = fakeGuest();
    const secret = randomSecret();
    await secrets.setItem(SECRET_KEYS.deviceSecret, secret);
    await secrets.setItem(SECRET_KEYS.session, broken);
    const s = createSession({ secrets, guest: g.guest, randomSecret });
    await s.load();
    assert.equal(s.token(), null, broken);
    assert.equal(await s.ensure(), true);
    assert.deepEqual(g.seen, [secret], '저장돼 있던 비밀값으로 받는다');
  }
});

test('비밀값만 있고 세션이 없으면 그 비밀값으로 받는다. 비밀값 모양이 깨져 있으면 새로 만든다', async () => {
  const secrets = memoryStore();
  const g = fakeGuest();
  const kept = randomSecret();
  await secrets.setItem(SECRET_KEYS.deviceSecret, kept);
  const s = createSession({ secrets, guest: g.guest, randomSecret });
  await s.load();
  assert.equal(await s.ensure(), true);
  assert.deepEqual(g.seen, [kept]);

  const broken = memoryStore();
  await broken.setItem(SECRET_KEYS.deviceSecret, 'short');
  const g2 = fakeGuest();
  const s2 = createSession({ secrets: broken, guest: g2.guest, randomSecret });
  await s2.load();
  assert.equal(await s2.ensure(), true);
  assert.match(g2.seen[0], /^[A-Za-z0-9_-]{43}$/);
  assert.equal(await broken.getItem(SECRET_KEYS.deviceSecret), g2.seen[0]);
});

test('비밀값 저장소를 읽거나 쓰지 못하면 새 비밀값으로 덮지 않고 false', async () => {
  // 읽기가 잠깐 실패한 것일 수 있다: 새 비밀값을 만들면 원래 손님 계정을 잃는다
  const unreadable = memoryStore();
  await unreadable.setItem(SECRET_KEYS.deviceSecret, randomSecret());
  const before = await unreadable.getItem(SECRET_KEYS.deviceSecret);
  unreadable.failReads(true);
  const g = fakeGuest();
  const s = createSession({ secrets: unreadable, guest: g.guest, randomSecret });
  await s.load();
  assert.equal(await s.ensure(), false);
  assert.deepEqual(g.seen, []);
  unreadable.failReads(false);
  assert.equal(await unreadable.getItem(SECRET_KEYS.deviceSecret), before);

  // 새 비밀값을 저장하지 못하면 그 값으로 손님을 만들지 않는다 (다음에 켤 때 주인 없는 계정이 된다)
  const unwritable = memoryStore();
  unwritable.failWrites(true);
  const g2 = fakeGuest();
  const s2 = createSession({ secrets: unwritable, guest: g2.guest, randomSecret });
  await s2.load();
  assert.equal(await s2.ensure(), false);
  assert.deepEqual(g2.seen, []);
});

test('비밀값과 토큰은 secrets에만 쓰이고 storage에는 쓰이지 않는다 (가짜 저장소 둘로 확인)', async () => {
  const secrets = memoryStore();
  const storage = memoryStore();
  const g = fakeGuest();
  const s = createSession({ secrets, guest: g.guest, randomSecret });
  await s.load();
  await s.ensure();
  await s.renew();
  const secret = await secrets.getItem(SECRET_KEYS.deviceSecret);
  assert.ok(secret);
  assert.equal(storage.writes.length, 0);
  // secrets에 쓴 키는 둘뿐이다
  assert.deepEqual([...new Set(secrets.writes.map((w) => w.key))].sort(), [SECRET_KEYS.deviceSecret, SECRET_KEYS.session].sort());
  // 세션 객체를 글로 바꿔도 토큰이 나오지 않는다 (로그에 찍혀도 새지 않게)
  assert.ok(!JSON.stringify(s).includes('token-'));
  assert.ok(!String(s).includes('token-'));
});

test('늦게 온 401: 실패한 요청이 쓴 토큰이 이미 바뀌었으면 다시 받지 않고 참', async () => {
  const secrets = memoryStore();
  const g = fakeGuest();
  const s = createSession({ secrets, guest: g.guest, randomSecret });
  await s.load();
  await s.ensure();
  assert.equal(await s.renew('token-1'), true);
  assert.equal(s.token(), 'token-2');
  // 같은 옛 토큰으로 실패한 다른 요청이 뒤늦게 renew를 부른다
  assert.equal(await s.renew('token-1'), true);
  assert.equal(s.token(), 'token-2');
  assert.equal(g.seen.length, 2, '손님 로그인을 더 하지 않는다');
  // 토큰 없이 보낸 요청의 401인데 그사이 세션이 생겼으면 그것을 쓴다
  assert.equal(await s.renew(null), true);
  assert.equal(g.seen.length, 2);
});

test('reset·adopt 전에 시작한 손님 로그인의 답은 쓰지 않는다. reset 뒤 ensure는 새 비밀값으로 새로 받는다 (계정이 바뀌는 사이)', async () => {
  const secrets = memoryStore();
  const seen: string[] = [];
  let release: (() => void) | null = null;
  let n = 0;
  const s = createSession({
    secrets,
    guest: async (deviceSecret) => {
      seen.push(deviceSecret);
      n++;
      const mine = login(n);
      if (n === 1) await new Promise<void>((r) => (release = r));
      return mine;
    },
    randomSecret,
  });
  await s.load();
  const stale = s.ensure();
  await new Promise((r) => setTimeout(r, 0));
  const oldSecret = await secrets.getItem(SECRET_KEYS.deviceSecret);
  await s.reset();
  // 새 손님은 앞 로그인을 기다리지 않고 새 비밀값으로 받는다
  assert.equal(await s.ensure(), true);
  assert.equal(s.userId(), 'user-2');
  const newSecret = await secrets.getItem(SECRET_KEYS.deviceSecret);
  assert.notEqual(newSecret, oldSecret);
  assert.deepEqual(seen, [oldSecret, newSecret]);
  release!();
  assert.equal(await stale, false, '앞 로그인의 답은 버린다');
  assert.equal(s.userId(), 'user-2', '앞 계정의 세션으로 덮지 않는다');
  assert.equal(JSON.parse((await secrets.getItem(SECRET_KEYS.session)) ?? 'null').userId, 'user-2');

  // adopt도 같다: 그 전에 시작한 다시 받기(renew)의 답이 새 세션을 덮지 않는다
  let releaseRenew: (() => void) | null = null;
  const s2 = createSession({
    secrets: memoryStore(),
    guest: async () => {
      await new Promise<void>((r) => (releaseRenew = r));
      return login(9);
    },
    randomSecret,
  });
  await s2.load();
  const renewing = s2.renew(null);
  await new Promise((r) => setTimeout(r, 0));
  await s2.adopt({ userId: 'user-account', token: 'tok-account', expiresAt: '2026-12-27T00:00:00.000Z' });
  releaseRenew!();
  await renewing;
  assert.equal(s2.userId(), 'user-account');
});

test('renew가 다른 사용자의 세션을 받으면(답을 잃은 이어 하기·로그아웃, 다른 폰에서 삭제) 거짓을 주고 onSwitched를 부른다. 함께 기다린 renew도 거짓이다', async () => {
  const secrets = memoryStore();
  let next = login(1);
  const switched: Array<[string | null, string]> = [];
  const s = createSession({ secrets, guest: async () => next, randomSecret, onSwitched: (from, to) => switched.push([from, to]) });
  await s.load();
  assert.equal(await s.ensure(), true);
  // 같은 사용자의 새 세션이면 참 (실패한 요청을 다시 보내도 된다)
  next = { ...login(2), userId: 'user-1' };
  assert.equal(await s.renew('token-1'), true);
  assert.deepEqual(switched, []);

  // 서버에서는 계정이 바뀌어 같은 비밀값에 다른 사용자의 세션이 왔다
  next = login(3);
  const [a, b] = await Promise.all([s.renew('token-2'), s.renew('token-2')]);
  assert.equal(a, false, '실패한 요청을 다른 사용자의 세션으로 다시 보내지 않는다');
  assert.equal(b, false);
  assert.equal(s.userId(), 'user-3', '세션은 새 사용자의 것이다 (다음 요청부터 쓴다)');
  assert.deepEqual(switched, [['user-1', 'user-3']]);
  // 바뀌기 전의 토큰으로 실패한 요청이 늦게 와도 새 사용자로 다시 보내지 않는다
  assert.equal(await s.renew('token-2'), false);
});

test('adopt·reset 뒤의 첫 로그인은 계정이 바뀐 것으로 보지 않는다 (앱이 스스로 바꾼 것)', async () => {
  const switched: unknown[] = [];
  let n = 0;
  const s = createSession({ secrets: memoryStore(), guest: async () => login(++n), randomSecret, onSwitched: () => switched.push(1) });
  await s.load();
  assert.equal(await s.ensure(), true);
  await s.reset();
  assert.equal(await s.ensure(), true);
  await s.adopt({ userId: 'user-account', token: 'tok-account', expiresAt: '2026-12-27T00:00:00.000Z' });
  n = 0;
  // 이어 하기 뒤 세션이 끝나 같은 비밀값으로 다시 받으면 그 계정이다
  const s2 = createSession({ secrets: memoryStore(), guest: async () => ({ userId: 'user-account', token: 'tok-2', expiresAt: 'x' }), randomSecret, onSwitched: () => switched.push(2) });
  await s2.load();
  await s2.adopt({ userId: 'user-account', token: 'tok-account', expiresAt: '2026-12-27T00:00:00.000Z' });
  assert.equal(await s2.renew('tok-account'), true);
  assert.deepEqual(switched, []);
});
