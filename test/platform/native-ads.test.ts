import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rewardedAdsWith, type AdMobPlugin, type ConsentInfo } from '../../src/platform/admob.ts';

/**
 * 폰의 보상형 광고 (광고·카카오 설계 5.1, 계획 Task 6). 애드몹 부품(`@capacitor-community/admob`)은 `native/ads.ts`가 이 틀에 넣어 준다.
 * 여기는 가짜 부품으로 본다: 동의(UMP) → 광고 준비 → 보여 주기, 그리고 부품이 알린 것을 earned·dismissed·unavailable로 옮기기.
 * 보상은 부품이 "보상을 줘도 된다"(earned reward)고 알린 때만 earned다.
 */

const UNIT = 'ca-app-pub-3940256099942544/5224354917';

type Show = 'reward' | 'reward-stay' | 'cancel' | 'fail-show' | 'not-ready' | 'dismiss-only' | 'reward-then-dismiss-only';

function fakeAdMob(opts: { consent?: ConsentInfo | (() => ConsentInfo); afterForm?: ConsentInfo; load?: Array<'ok' | 'fail'>; show?: Show[]; init?: Array<'ok' | 'fail'>; consentFails?: boolean } = {}) {
  const calls: string[] = [];
  const listeners = { rewarded: new Set<() => void>(), dismissed: new Set<() => void>() };
  const load = [...(opts.load ?? [])];
  const show = [...(opts.show ?? [])];
  const init = [...(opts.init ?? [])];
  const handle = (set: Set<() => void>, fn: () => void) => {
    set.add(fn);
    return Promise.resolve({ remove: async () => void set.delete(fn) });
  };
  const fire = (set: Set<() => void>) => {
    for (const fn of [...set]) fn();
  };
  const plugin: AdMobPlugin = {
    async initialize() {
      calls.push('initialize');
      if ((init.shift() ?? 'ok') === 'fail') throw new Error('잠깐 실패');
    },
    async requestConsentInfo() {
      calls.push('requestConsentInfo');
      if (opts.consentFails) throw new Error('UMP 실패');
      const consent = typeof opts.consent === 'function' ? opts.consent() : opts.consent;
      return consent ?? { status: 'NOT_REQUIRED', isConsentFormAvailable: false, canRequestAds: true, privacyOptionsRequirementStatus: 'NOT_REQUIRED' };
    },
    async showConsentForm() {
      calls.push('showConsentForm');
      return opts.afterForm ?? { status: 'OBTAINED', canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' };
    },
    async showPrivacyOptionsForm() {
      calls.push('showPrivacyOptionsForm');
    },
    async prepareRewardVideoAd(options) {
      calls.push(`prepare ${options.adId}`);
      if ((load.shift() ?? 'ok') === 'fail') throw Object.assign(new Error('No fill.'), { code: '3' });
      return { adUnitId: options.adId };
    },
    showRewardVideoAd() {
      calls.push('show');
      const kind = show.shift() ?? 'reward';
      // 8.4.1의 순서: 보상이면 보상 이벤트 → 약속이 풀림 (광고는 아직 화면에 있다) → 사용자가 닫으면 닫힘 이벤트.
      // 끝까지 안 보고 닫으면 약속이 REWARDED_AD_CANCELLED로 거절 → 닫힘 이벤트
      if (kind === 'reward' || kind === 'reward-stay') {
        fire(listeners.rewarded);
        if (kind === 'reward') setTimeout(() => fire(listeners.dismissed), 5);
        return Promise.resolve({ type: 'coins', amount: 1 });
      }
      if (kind === 'cancel') {
        const p = Promise.reject(Object.assign(new Error('Rewarded ad dismissed before earning a reward.'), { code: 'REWARDED_AD_CANCELLED' }));
        void p.catch(() => undefined).then(() => fire(listeners.dismissed));
        return p;
      }
      if (kind === 'fail-show') return Promise.reject(Object.assign(new Error('The ad has already been shown.'), { code: '1' }));
      if (kind === 'not-ready') return Promise.reject(new Error('No Reward Video Ad can be shown. It was not prepared or maybe it failed to be prepared.'));
      // 약속이 풀리지 않고 이벤트만 오는 부품 (8.3.x처럼): 닫힘 이벤트로 끝을 안다
      if (kind === 'reward-then-dismiss-only') fire(listeners.rewarded);
      queueMicrotask(() => fire(listeners.dismissed));
      return new Promise(() => undefined);
    },
    onRewarded: (fn) => handle(listeners.rewarded, fn),
    onDismissed: (fn) => handle(listeners.dismissed, fn),
  };
  /** 사용자가 광고 화면을 닫는다 (닫힘 이벤트) */
  const close = () => fire(listeners.dismissed);
  return { plugin, calls, listeners, close };
}

/** 시간을 손으로 돌리는 시계 (after로 건 일은 tick이 그 시간을 넘길 때 돈다) */
function fakeClock() {
  let t = 0;
  const timers: Array<{ at: number; fn: () => void }> = [];
  return {
    now: () => t,
    after(ms: number, fn: () => void) {
      const timer = { at: t + ms, fn };
      timers.push(timer);
      return () => {
        const i = timers.indexOf(timer);
        if (i >= 0) timers.splice(i, 1);
      };
    },
    tick(ms: number) {
      t += ms;
      for (const timer of timers.splice(0)) {
        if (timer.at <= t) timer.fn();
        else timers.push(timer);
      }
    },
  };
}

const settled = async <T,>(p: Promise<T>) => {
  let done = false;
  void p.then(() => (done = true));
  await new Promise((r) => setTimeout(r, 20));
  return done;
};

test('nativeAds: 부품이 없거나(2.0.0 껍데기) 보상형 단위 ID가 비면 null', () => {
  assert.equal(rewardedAdsWith(null, UNIT), null);
  assert.equal(rewardedAdsWith(fakeAdMob().plugin, ''), null);
  assert.equal(rewardedAdsWith(fakeAdMob().plugin, '  '), null);
  assert.notEqual(rewardedAdsWith(fakeAdMob().plugin, UNIT), null);
});

test('prepare: 동의(UMP)를 먼저 확인하고, 광고를 불러도 되면(canRequestAds) 부품을 켠 뒤 그 단위로 광고를 불러 둔다. 동의가 필요 없는 곳(한국)은 창을 띄우지 않는다', async () => {
  const { plugin, calls } = fakeAdMob();
  const ads = rewardedAdsWith(plugin, UNIT)!;
  await ads.prepare();
  assert.deepEqual(calls, ['requestConsentInfo', 'initialize', `prepare ${UNIT}`]);
  // 이미 불러 둔 광고가 있으면 다시 부르지 않는다 (메인 화면이 여러 번 불러도)
  await ads.prepare();
  assert.deepEqual(calls, ['requestConsentInfo', 'initialize', `prepare ${UNIT}`]);
});

test('prepare: 동의가 필요하고 창이 있으면 동의 창을 띄우고, 동의를 받은 뒤에 부품을 켜고 광고를 불러 둔다', async () => {
  const { plugin, calls } = fakeAdMob({ consent: { status: 'REQUIRED', isConsentFormAvailable: true, canRequestAds: false } });
  await rewardedAdsWith(plugin, UNIT)!.prepare();
  assert.deepEqual(calls, ['requestConsentInfo', 'showConsentForm', 'initialize', `prepare ${UNIT}`]);
});

test('동의 창 뒤에도 광고를 부를 수 없으면(canRequestAds false) 광고를 불러오지 않는다: prepare는 실패하고 showRewarded는 unavailable', async () => {
  const { plugin, calls } = fakeAdMob({
    consent: { status: 'REQUIRED', isConsentFormAvailable: true, canRequestAds: false },
    afterForm: { status: 'REQUIRED', canRequestAds: false },
  });
  const ads = rewardedAdsWith(plugin, UNIT)!;
  await assert.rejects(ads.prepare());
  assert.equal(await ads.showRewarded(), 'unavailable');
  assert.ok(!calls.some((c) => c.startsWith('prepare ') || c === 'show' || c === 'initialize'), `동의 없이는 부품도 켜지 않는다: ${calls.join(', ')}`);
});

test('showRewarded: 보상 이벤트가 오고 부품의 약속이 풀리면 earned', async () => {
  const { plugin } = fakeAdMob({ show: ['reward'] });
  const ads = rewardedAdsWith(plugin, UNIT)!;
  await ads.prepare();
  assert.equal(await ads.showRewarded(), 'earned');
});

test('showRewarded: 보상을 받아도 광고 화면이 닫힌 뒤에 earned를 돌려준다 (보상 창 "+100"이 광고 뒤에서 떴다 사라지지 않게)', async () => {
  const { plugin, close } = fakeAdMob({ show: ['reward-stay'] });
  const ads = rewardedAdsWith(plugin, UNIT, fakeClock())!;
  const shown = ads.showRewarded();
  // 부품은 보상 시점(광고가 아직 화면에 있다)에 약속을 풀지만, 사용자가 닫기 전에는 끝나지 않는다
  assert.equal(await settled(shown), false);
  close();
  assert.equal(await shown, 'earned');
});

test('showRewarded: 보상을 받은 뒤 닫힘 알림이 오지 않으면 60초 뒤 earned로 끝난다 (본 광고의 보상을 잃지 않게)', async () => {
  const clock = fakeClock();
  const { plugin } = fakeAdMob({ show: ['reward-stay'] });
  const shown = rewardedAdsWith(plugin, UNIT, clock)!.showRewarded();
  assert.equal(await settled(shown), false);
  clock.tick(59_000);
  assert.equal(await settled(shown), false);
  clock.tick(1_000);
  assert.equal(await shown, 'earned');
});

test('showRewarded: 끝까지 안 보고 닫으면(REWARDED_AD_CANCELLED) dismissed', async () => {
  const { plugin } = fakeAdMob({ show: ['cancel'] });
  const ads = rewardedAdsWith(plugin, UNIT)!;
  await ads.prepare();
  assert.equal(await ads.showRewarded(), 'dismissed');
});

test('showRewarded: 부품의 약속이 풀리지 않아도 닫힘 이벤트로 끝난다 (보상 이벤트가 먼저 왔으면 earned, 아니면 dismissed)', async () => {
  const { plugin } = fakeAdMob({ show: ['dismiss-only', 'reward-then-dismiss-only'] });
  const ads = rewardedAdsWith(plugin, UNIT)!;
  assert.equal(await ads.showRewarded(), 'dismissed');
  assert.equal(await ads.showRewarded(), 'earned');
});

test('showRewarded: 불러오기 실패면 unavailable이고, 다음에 누르면 다시 불러온다', async () => {
  const { plugin, calls } = fakeAdMob({ load: ['fail', 'fail', 'ok'], show: ['reward'] });
  const ads = rewardedAdsWith(plugin, UNIT)!;
  await assert.rejects(ads.prepare());
  assert.equal(await ads.showRewarded(), 'unavailable');
  assert.equal(await ads.showRewarded(), 'earned');
  assert.equal(calls.filter((c) => c.startsWith('prepare ')).length, 3);
  assert.equal(calls.filter((c) => c === 'show').length, 1, '불러오지 못한 광고는 보여 주려 하지 않는다');
});

test('showRewarded: 보여 주기 실패(부품의 오류 코드, 준비 안 됨)는 unavailable이다', async () => {
  const { plugin } = fakeAdMob({ show: ['fail-show', 'not-ready'] });
  const ads = rewardedAdsWith(plugin, UNIT)!;
  assert.equal(await ads.showRewarded(), 'unavailable');
  assert.equal(await ads.showRewarded(), 'unavailable');
});

test('한 광고는 한 번만 보여 준다: 본 뒤에는 다시 불러오고, 준비 전에 눌러도 동의·준비부터 한다', async () => {
  const { plugin, calls } = fakeAdMob({ show: ['reward', 'cancel'] });
  const ads = rewardedAdsWith(plugin, UNIT)!;
  assert.equal(await ads.showRewarded(), 'earned');
  assert.equal(await ads.showRewarded(), 'dismissed');
  assert.deepEqual(calls, ['requestConsentInfo', 'initialize', `prepare ${UNIT}`, 'show', `prepare ${UNIT}`, 'show']);
});

test('불러 둔 지 50분이 넘은 광고는 보여 주기 전에 다시 불러온다 (보상형 광고는 한 시간 뒤 쓸 수 없다)', async () => {
  const clock = fakeClock();
  const { plugin, calls } = fakeAdMob({ show: ['reward'] });
  const ads = rewardedAdsWith(plugin, UNIT, clock)!;
  await ads.prepare();
  clock.tick(50 * 60_000 + 1);
  assert.equal(await ads.showRewarded(), 'earned');
  assert.deepEqual(calls.slice(-3), [`prepare ${UNIT}`, `prepare ${UNIT}`, 'show']);
});

test('부품을 켜는 데 실패하면 다음 prepare에서 다시 켠다', async () => {
  const { plugin, calls } = fakeAdMob({ init: ['fail', 'ok'] });
  const ads = rewardedAdsWith(plugin, UNIT)!;
  await assert.rejects(ads.prepare());
  await ads.prepare();
  assert.deepEqual(calls, ['requestConsentInfo', 'initialize', 'requestConsentInfo', 'initialize', `prepare ${UNIT}`]);
});

test('광고 개인정보 설정: 개인정보 옵션이 필요한 곳(UMP의 REQUIRED, 유럽 등)에서만 required가 참이고, 한국(NOT_REQUIRED)은 거짓이다', async () => {
  const korea = rewardedAdsWith(fakeAdMob().plugin, UNIT)!;
  assert.ok(korea.privacyOptions, '2.1.0 부품이 있으면 자리가 있다');
  assert.equal(await korea.privacyOptions.required(), false);

  const europe = fakeAdMob({ consent: { status: 'OBTAINED', canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' } });
  const ads = rewardedAdsWith(europe.plugin, UNIT)!;
  assert.equal(await ads.privacyOptions?.required(), true);
  // 동의를 확인하는 것은 한 번이다 (광고 준비와 함께 쓴다)
  await ads.prepare();
  assert.equal(europe.calls.filter((c) => c === 'requestConsentInfo').length, 1);
});

test('광고 개인정보 설정: 동의 창에서 거절해 광고를 부를 수 없어도 입구는 보인다 (동의를 바꿀 수 있게)', async () => {
  const { plugin } = fakeAdMob({
    consent: { status: 'REQUIRED', isConsentFormAvailable: true, canRequestAds: false, privacyOptionsRequirementStatus: 'REQUIRED' },
    afterForm: { status: 'OBTAINED', canRequestAds: false, privacyOptionsRequirementStatus: 'REQUIRED' },
  });
  const ads = rewardedAdsWith(plugin, UNIT)!;
  await assert.rejects(ads.prepare());
  assert.equal(await ads.privacyOptions?.required(), true);
});

test('광고 개인정보 설정: show는 개인정보 옵션 창을 띄우고, 그 뒤에는 동의를 다시 확인해 광고를 새로 불러온다', async () => {
  let consent: ConsentInfo = { status: 'OBTAINED', canRequestAds: true, privacyOptionsRequirementStatus: 'REQUIRED' };
  const { plugin, calls } = fakeAdMob({ consent: () => consent, show: ['reward'] });
  const ads = rewardedAdsWith(plugin, UNIT)!;
  await ads.prepare();
  await ads.privacyOptions?.show();
  assert.equal(calls.at(-1), 'showPrivacyOptionsForm');
  // 사용자가 동의를 거뒀다: 다음 광고는 부르지 않는다
  consent = { status: 'OBTAINED', canRequestAds: false, privacyOptionsRequirementStatus: 'REQUIRED' };
  assert.equal(await ads.showRewarded(), 'unavailable');
  assert.deepEqual(calls.slice(-1), ['requestConsentInfo'], '동의를 다시 확인했고 광고를 보여 주지 않았다');
});

test('광고 개인정보 설정: 동의 상태를 받지 못하면 required는 거짓이다 (던지지 않는다)', async () => {
  const ads = rewardedAdsWith(fakeAdMob({ consentFails: true }).plugin, UNIT)!;
  assert.equal(await ads.privacyOptions?.required(), false);
});

test('광고 하나를 보는 동안만 이벤트를 듣고, 끝나면 지운다', async () => {
  const { plugin, listeners } = fakeAdMob({ show: ['reward', 'cancel', 'fail-show'] });
  const ads = rewardedAdsWith(plugin, UNIT)!;
  for (let i = 0; i < 3; i++) await ads.showRewarded();
  // 닫힘 이벤트는 거절 뒤에 온다: 한 바퀴 기다린 뒤 센다
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(listeners.rewarded.size, 0);
  assert.equal(listeners.dismissed.size, 0);
});
