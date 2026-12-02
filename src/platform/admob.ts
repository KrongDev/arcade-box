import type { RewardedAds } from './types.ts';

/**
 * 폰의 보상형 광고를 애드몹 부품(`@capacitor-community/admob` 8.4.1)에 잇는 틀 (광고·카카오 설계 5.1).
 * 부품은 `native/ads.ts`가 넣어 준다 (부품을 가져오는 곳은 그 파일 하나다). 여기는 부품을 모르고 모양만 안다 (node --test로 확인한다).
 *
 * - 처음 준비할 때 한 번 동의(UMP)를 먼저 확인한다. 동의가 필요한 곳(유럽 등)이면 구글의 동의 창을 띄우고,
 *   광고를 불러도 될 때(canRequestAds)만 부품을 켜고(initialize) 광고를 불러온다 (구글 UMP 안내의 차례). 한국은 동의가 필요 없어 창이 뜨지 않는다
 * - 광고 개인정보 설정(privacyOptions): UMP가 개인정보 옵션을 요구하는 곳(REQUIRED)에서만 설정에 입구를 둔다. 동의를 거절했어도 보인다(바꿀 수 있게).
 *   옵션 창을 닫은 뒤에는 동의를 다시 확인하고 광고를 새로 불러온다
 * - 광고는 미리 하나 불러 둔다. 한 광고는 한 번만 보여 주고, 불러 둔 지 50분이 넘었으면 다시 불러온다 (보상형 광고는 한 시간 뒤 쓸 수 없다)
 * - 결과는 부품이 알린 것만 따른다: 보상 이벤트(earned reward)가 왔거나 보여 주기의 약속이 풀리면 earned,
 *   끝까지 안 보고 닫으면(REWARDED_AD_CANCELLED, 또는 보상 없이 닫힘 이벤트) dismissed, 불러오기·보여 주기 실패는 unavailable
 * - earned는 광고 화면이 닫힌 뒤에 돌려준다: 부품은 보상 시점(광고가 아직 화면에 있다)에 약속을 풀어서, 바로 돌려주면 보상 창("+100")이
 *   광고 뒤에서 떴다가 저절로 닫힌다 (12-01 에뮬레이터에서 봄). 닫힘 알림이 끝내 오지 않아도 보상을 잃지 않게 60초 뒤에는 돌려준다
 * - 부품의 오류 글은 싣지 않는다 (광고 SDK의 글이라 화면에 낼 것이 아니다)
 */

/** 동의(UMP) 상태에서 쓰는 만큼 */
export interface ConsentInfo {
  /** 'REQUIRED' | 'NOT_REQUIRED' | 'OBTAINED' | 'UNKNOWN' */
  status: string;
  isConsentFormAvailable?: boolean;
  /** 광고를 불러도 되는지 (동의를 받았거나 필요 없음) */
  canRequestAds: boolean;
  /** 'REQUIRED' | 'NOT_REQUIRED' | 'UNKNOWN'. REQUIRED면 동의를 바꿀 입구(개인정보 옵션)를 보여 줘야 한다 */
  privacyOptionsRequirementStatus?: string;
}

interface Handle {
  remove(): Promise<void>;
}

/** 부품에서 쓰는 만큼의 모양. 이벤트 둘은 `native/ads.ts`가 부품의 addListener로 잇는다 */
export interface AdMobPlugin {
  initialize(): Promise<void>;
  requestConsentInfo(): Promise<ConsentInfo>;
  showConsentForm(): Promise<ConsentInfo>;
  /** 개인정보 옵션 창 (동의를 바꾸거나 거둔다) */
  showPrivacyOptionsForm(): Promise<void>;
  prepareRewardVideoAd(options: { adId: string }): Promise<unknown>;
  /** 보상을 받을 수 있게 되면 풀리고, 끝까지 안 보고 닫으면 code REWARDED_AD_CANCELLED로, 보여 주지 못하면 다른 code로 거절된다 */
  showRewardVideoAd(): Promise<unknown>;
  /** 보상 이벤트 (onRewardedVideoAdReward) */
  onRewarded(listener: () => void): Promise<Handle>;
  /** 광고 화면이 닫힘 (onRewardedVideoAdDismissed) */
  onDismissed(listener: () => void): Promise<Handle>;
}

/** 부품이 "보상 없이 닫음"에 주는 코드 (8.4.1 RewardedAdShowCallback) */
const CANCELLED = 'REWARDED_AD_CANCELLED';
/** 불러 둔 광고를 이보다 오래되면 다시 불러온다 (애드몹: 보상형 광고는 불러온 지 한 시간 뒤 보여 줄 수 없다) */
const MAX_AGE_MS = 50 * 60_000;
/** 보상을 받은 뒤 광고 화면이 닫히기를 이만큼까지 기다린다 */
const CLOSE_WAIT_MS = 60_000;

type Shown = 'earned' | 'dismissed' | 'unavailable';

/** 시계 (테스트가 바꿔 끼운다). after는 건 일을 지우는 함수를 돌려준다 */
export interface AdClock {
  now(): number;
  after(ms: number, fn: () => void): () => void;
}

const systemClock: AdClock = {
  now: () => Date.now(),
  after(ms, fn) {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  },
};

export function rewardedAdsWith(plugin: AdMobPlugin | null, unitId: string, clock: AdClock = systemClock): RewardedAds | null {
  if (plugin === null || unitId.trim() === '') return null;

  /** 동의를 확인하고 (되면) 켠 결과: 광고를 불러도 되는지. 실패하면 다음에 다시 한다 */
  let started: Promise<boolean> | null = null;
  /** 마지막으로 확인한 동의 상태가 개인정보 옵션을 요구하는지 */
  let privacyRequired = false;
  /** 불러 둔 광고 (불러온 때). 실패하면 다음에 다시 부른다 */
  let loaded: Promise<number> | null = null;

  const start = () =>
    (started ??= (async () => {
      const asked = await plugin.requestConsentInfo();
      const info = asked.status === 'REQUIRED' && asked.isConsentFormAvailable ? await plugin.showConsentForm() : asked;
      privacyRequired = (info.privacyOptionsRequirementStatus ?? asked.privacyOptionsRequirementStatus) === 'REQUIRED';
      // 동의를 받기 전에는 광고 SDK를 켜지 않는다
      if (!info.canRequestAds) return false;
      await plugin.initialize();
      return true;
    })().catch((error: unknown) => {
      started = null;
      throw error;
    }));

  const load = () =>
    (loaded ??= (async () => {
      if (!(await start())) throw new Error('광고 동의를 받지 못했어요');
      await plugin.prepareRewardVideoAd({ adId: unitId });
      return clock.now();
    })().catch(() => {
      loaded = null;
      throw new Error('광고를 불러오지 못했어요');
    }));

  /** 쓸 수 있는 광고를 하나 준비한다 (오래된 것은 버리고 다시) */
  const ready = async (): Promise<void> => {
    const at = await load();
    if (clock.now() - at <= MAX_AGE_MS) return;
    loaded = null;
    await load();
  };

  return {
    prepare: ready,

    privacyOptions: {
      async required() {
        await start().catch(() => false);
        return privacyRequired;
      },
      async show() {
        await plugin.showPrivacyOptionsForm();
        // 동의를 바꿨을 수 있다: 다음 준비 때 동의를 다시 확인하고, 불러 둔 광고는 버린다
        started = null;
        loaded = null;
      },
    },

    async showRewarded() {
      try {
        await ready();
      } catch {
        return 'unavailable';
      }
      // 한 광고는 한 번만 보여 준다: 다음은 prepare나 다음 누름이 다시 불러온다
      loaded = null;
      let earned = false;
      let cancelWait = () => undefined as void;
      let finish: (shown: Shown) => void = () => undefined;
      const result = new Promise<Shown>((resolve) => (finish = resolve));
      // 보상을 받았다: 광고 화면이 닫히면(닫힘 이벤트) 돌려준다. 닫힘 알림이 오지 않아도 CLOSE_WAIT_MS 뒤에는 돌려준다
      const earn = () => {
        if (earned) return;
        earned = true;
        cancelWait = clock.after(CLOSE_WAIT_MS, () => finish('earned'));
      };
      const handles = await Promise.all([
        plugin.onRewarded(earn),
        // 약속이 풀리지 않는 부품이어도 닫히면 끝난다
        plugin.onDismissed(() => finish(earned ? 'earned' : 'dismissed')),
      ]);
      plugin.showRewardVideoAd().then(earn, (error: unknown) => {
        if (earned) return;
        const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
        finish(code === CANCELLED ? 'dismissed' : 'unavailable');
      });
      const shown = await result;
      cancelWait();
      for (const handle of handles) void handle.remove().catch(() => undefined);
      return shown;
    },
  };
}
