import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commands, CONFIG_DEFAULTS, getNumber, isFeatureOn, setNumber, type ConfigKey } from '../../src/admin/index.ts';
import { adminActions, appConfig } from '../../src/admin/schema.ts';
import { runCli } from '../../src/shared/cli/index.ts';
import { RuleError } from '../../src/shared/errors.ts';
import { fakeIo } from '../helpers/cli.ts';
import { testDb } from '../helpers/db.ts';

test('config get은 처음에 50, 100, 3, 1500, 2와 꺼진 스위치 둘(0, 0)을 보여 준다', async () => {
  const { db, close } = await testDb();
  try {
    assert.deepEqual(CONFIG_DEFAULTS, {
      attendance_coins: 50,
      ad_reward_coins: 100,
      ad_rewards_per_day: 3,
      run_coins_per_day: 1500,
      min_supported_shell_api: 2,
      ads_enabled: 0,
      kakao_login_enabled: 0,
    });
    const io = fakeIo();
    assert.equal(await runCli(['config', 'get'], commands(db, 'ops-kim'), io), 0);
    assert.deepEqual(io.lines, [
      'attendance_coins = 50',
      'ad_reward_coins = 100',
      'ad_rewards_per_day = 3',
      'run_coins_per_day = 1500',
      'min_supported_shell_api = 2',
      'ads_enabled = 0',
      'kakao_login_enabled = 0',
    ]);

    const one = fakeIo();
    assert.equal(await runCli(['config', 'get', 'ad_rewards_per_day'], commands(db, 'ops-kim'), one), 0);
    assert.deepEqual(one.lines, ['ad_rewards_per_day = 3']);

    assert.equal(await getNumber(db, 'attendance_coins'), 50);
    assert.equal(await getNumber(db, 'ad_reward_coins'), 100);
    assert.equal(await getNumber(db, 'ad_rewards_per_day'), 3);
    assert.equal(await getNumber(db, 'run_coins_per_day'), 1500);
    assert.equal(await getNumber(db, 'min_supported_shell_api'), 2);
    // 읽기만 하는 명령은 까닭을 받지 않고 운영 기록도 남기지 않는다
    assert.deepEqual(io.questions, []);
    assert.deepEqual(await db.select().from(adminActions), []);
  } finally {
    await close();
  }
});

test('config set attendance_coins 70 뒤에 getNumber가 70을 준다', async () => {
  const { db, close } = await testDb();
  try {
    const cmds = commands(db, 'ops-kim');
    const io = fakeIo();
    assert.equal(await runCli(['config', 'set', 'attendance_coins', '70', '--reason', '이벤트', '--yes'], cmds, io), 0);
    assert.equal(await getNumber(db, 'attendance_coins'), 70);
    assert.equal(await getNumber(db, 'ad_reward_coins'), 100, '다른 설정은 그대로다');
    assert.ok(io.text().includes('50 → 70'), '바뀌기 전과 뒤를 보여 준다');

    // 다시 바꾸면 덮어쓴다
    assert.equal(await runCli(['config', 'set', 'attendance_coins', '0', '--reason', '이벤트 끝', '--yes'], cmds, fakeIo()), 0);
    assert.equal(await getNumber(db, 'attendance_coins'), 0);
    const shown = fakeIo();
    await runCli(['config', 'get'], cmds, shown);
    assert.deepEqual(shown.lines, [
      'attendance_coins = 0',
      'ad_reward_coins = 100',
      'ad_rewards_per_day = 3',
      'run_coins_per_day = 1500',
      'min_supported_shell_api = 2',
      'ads_enabled = 0',
      'kakao_login_enabled = 0',
    ]);

    const rows = await db.select().from(adminActions).orderBy(adminActions.id);
    assert.deepEqual(
      rows.map((r) => [r.actor, r.action, r.targetRef, r.reason, r.params]),
      [
        ['ops-kim', 'config.set', 'attendance_coins', '이벤트', { positional: ['attendance_coins', '70'], flags: {} }],
        ['ops-kim', 'config.set', 'attendance_coins', '이벤트 끝', { positional: ['attendance_coins', '0'], flags: {} }],
      ],
    );
  } finally {
    await close();
  }
});

test('config set은 까닭이 없으면 실패하고, 확인에 아니오라고 하면 바뀌지 않는다', async () => {
  const { db, close } = await testDb();
  try {
    const cmds = commands(db, 'ops-kim');
    assert.equal(await runCli(['config', 'set', 'attendance_coins', '70', '--yes'], cmds, fakeIo()), 1);
    const no = fakeIo(false);
    assert.equal(await runCli(['config', 'set', 'attendance_coins', '70', '--reason', '이벤트'], cmds, no), 1);
    assert.equal(no.questions.length, 1);
    assert.equal(await getNumber(db, 'attendance_coins'), 50);
    assert.deepEqual(await db.select().from(adminActions), []);
  } finally {
    await close();
  }
});

test('모르는 설정 이름과 범위를 벗어난 값은 거절한다', async () => {
  const { db, close } = await testDb();
  try {
    const cmds = commands(db, 'ops-kim');
    for (const rest of [
      ['nope', '70'],
      ['attendance_coins', '-1'],
      ['attendance_coins', '100001'],
      ['attendance_coins', '1.5'],
      ['attendance_coins', 'abc'],
      ['attendance_coins', '1e3'],
      ['attendance_coins', ''],
      ['attendance_coins'],
      ['attendance_coins', '70', '80'],
      [],
    ]) {
      const io = fakeIo();
      assert.equal(await runCli(['config', 'set', ...rest, '--reason', '시험', '--yes'], cmds, io), 1, rest.join(' '));
      assert.equal(io.lines.length, 1, `스택 없이 메시지 한 줄: ${io.text()}`);
    }
    const unknown = fakeIo();
    assert.equal(await runCli(['config', 'get', 'nope'], cmds, unknown), 1);
    assert.ok(unknown.text().includes('attendance_coins'), '쓸 수 있는 이름을 알려 준다');
    assert.equal(await getNumber(db, 'attendance_coins'), 50);
    assert.deepEqual(await db.select().from(adminActions), []);

    // 명령줄을 거치지 않고 함수를 바로 불러도 막는다
    const bad = (key: string, value: number) => db.transaction((tx) => setNumber(tx, key as ConfigKey, value));
    await assert.rejects(bad('nope', 1), RuleError);
    await assert.rejects(bad('__proto__', 1), RuleError);
    for (const value of [-1, 100_001, 1.5, NaN, Infinity]) await assert.rejects(bad('attendance_coins', value), RuleError, String(value));
    await assert.rejects(getNumber(db, 'nope' as ConfigKey), RuleError);
    await bad('ad_rewards_per_day', 100_000);
    assert.equal(await getNumber(db, 'ad_rewards_per_day'), 100_000);
    await bad('ad_rewards_per_day', 0);
    assert.equal(await getNumber(db, 'ad_rewards_per_day'), 0);
  } finally {
    await close();
  }
});

test('설정을 바꾼 트랜잭션이 실패하면 값이 그대로다', async () => {
  const { db, close } = await testDb();
  try {
    await assert.rejects(
      db.transaction(async (tx) => {
        await setNumber(tx, 'ad_reward_coins', 99);
        assert.equal(await getNumber(tx, 'ad_reward_coins'), 99, '같은 트랜잭션 안에서는 바뀐 값이 보인다');
        throw new Error('되돌려요');
      }),
      /되돌려요/,
    );
    assert.equal(await getNumber(db, 'ad_reward_coins'), 100);
  } finally {
    await close();
  }
});

test('min_supported_shell_api는 1 이상만 받는다 (껍데기 약속은 1부터)', async () => {
  const { db, close } = await testDb();
  try {
    await assert.rejects(db.transaction((tx) => setNumber(tx, 'min_supported_shell_api', 0)), (err) => err instanceof RuleError && err.code === 'invalid_value');
    const io = fakeIo();
    assert.equal(await runCli(['config', 'set', 'min_supported_shell_api', '0', '--reason', '시험', '--yes'], commands(db, 'ops-kim'), io), 1);
    assert.match(io.text(), /1~100,000/);
    assert.equal(await getNumber(db, 'min_supported_shell_api'), 2);
    assert.deepEqual(await db.select().from(adminActions), []);
    await db.transaction((tx) => setNumber(tx, 'min_supported_shell_api', 3));
    assert.equal(await getNumber(db, 'min_supported_shell_api'), 3);
    // 다른 설정은 0을 그대로 받는다
    await db.transaction((tx) => setNumber(tx, 'attendance_coins', 0));
    assert.equal(await getNumber(db, 'attendance_coins'), 0);
  } finally {
    await close();
  }
});

test('config set: ads_enabled는 0과 1만 받는다 (2는 거절)', async () => {
  const { db, close } = await testDb();
  try {
    const cmds = commands(db, 'ops-kim');
    for (const key of ['ads_enabled', 'kakao_login_enabled'] as const) {
      for (const value of ['2', '10', '100000', '-1', 'on']) {
        const io = fakeIo();
        assert.equal(await runCli(['config', 'set', key, value, '--reason', '시험', '--yes'], cmds, io), 1, `${key} ${value}`);
        assert.equal(io.lines.length, 1, `스택 없이 메시지 한 줄: ${io.text()}`);
      }
      const io = fakeIo();
      await runCli(['config', 'set', key, '2', '--reason', '시험', '--yes'], cmds, io);
      assert.match(io.text(), /0\(끔\) 또는 1\(켬\)/, '켜고 끄는 값이라고 알려 준다');
      await assert.rejects(
        db.transaction((tx) => setNumber(tx, key, 2)),
        (err) => err instanceof RuleError && err.code === 'invalid_value',
      );
      assert.equal(await getNumber(db, key), 0);
    }
    assert.deepEqual(await db.select().from(adminActions), [], '거절된 설정은 운영 기록도 남기지 않는다');

    // 0과 1은 받는다. 켜고 다시 끌 수 있다
    assert.equal(await runCli(['config', 'set', 'ads_enabled', '1', '--reason', '공개 출시', '--yes'], cmds, fakeIo()), 0);
    assert.equal(await getNumber(db, 'ads_enabled'), 1);
    assert.equal(await runCli(['config', 'set', 'ads_enabled', '0', '--reason', '애드몹 문제', '--yes'], cmds, fakeIo()), 0);
    assert.equal(await getNumber(db, 'ads_enabled'), 0);
    // 손으로 넣은 엉뚱한 값(2)은 기본값(꺼짐)으로 읽는다
    await db.insert(appConfig).values({ key: 'kakao_login_enabled', value: 2 });
    assert.equal(await getNumber(db, 'kakao_login_enabled'), 0);
  } finally {
    await close();
  }
});

test('isFeatureOn: 스위치가 1일 때만 켜져 있다 (처음에는 둘 다 꺼짐)', async () => {
  const { db, close } = await testDb();
  try {
    assert.equal(await isFeatureOn(db, 'ads'), false);
    assert.equal(await isFeatureOn(db, 'kakaoLogin'), false);
    await db.transaction((tx) => setNumber(tx, 'ads_enabled', 1));
    assert.equal(await isFeatureOn(db, 'ads'), true);
    assert.equal(await isFeatureOn(db, 'kakaoLogin'), false, '스위치는 따로다');
    await db.transaction((tx) => setNumber(tx, 'kakao_login_enabled', 1));
    assert.equal(await isFeatureOn(db, 'kakaoLogin'), true);
  } finally {
    await close();
  }
});
