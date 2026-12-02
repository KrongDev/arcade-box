import { useEffect, useState } from 'react';
import { Coin } from '../ui/icons/gameIcons';
import { useStore } from '../ui/useStore';
import { walletStore } from '../wallet/index.ts';
import { adRewardLines, canWatchAd, type AdRewardResult } from './ad.ts';
import { rewardStore } from './store.ts';
import './AdRewardCard.css';

/**
 * 광고 보고 코인 받기 — 출석 카드 바로 아래의 작은 광고 화면 (광고·카카오 설계 5.1, 계획 Task 4).
 * 카드 전체가 버튼이다 ("광고 보고 100코인", 그 아래 "오늘 3번 남았어요"). 부품이 없거나(브라우저, 2.0.0) 서버 스위치가 꺼져 있으면 그리지 않는다.
 * 오늘 다 받았거나 연결이 없으면 누를 수 없고 그 까닭을 보여 준다. 누른 결과의 안내(못 불러옴, 오늘 다 받음, 연결되면 들어감)는 평소 줄 대신 보인다.
 * 받으면 onReward로 받은 코인을 알린다 (메인 화면이 출석처럼 보상 창을 띄운다).
 * 연결은 지갑의 것을 본다: 대기열이 연결을 기다리는 중이 아니고 마지막 요청이 서버에 닿았을 때 연결된 것이다.
 */
export function AdRewardCard({
  featureOn,
  watch,
  prepare,
  onReward,
}: {
  /** 서버의 광고 스위치 (목록의 features.ads) */
  featureOn: boolean;
  /** 광고를 보여 주고 끝까지 봤으면 보상을 보낸다 (reward의 watchAdForCoins). 광고 부품이 없으면(platform.ads가 null) null */
  watch: (() => Promise<AdRewardResult>) | null;
  /** 광고를 미리 불러 둔다 (카드가 처음 보일 때 한 번. 두 번 불러도 부르는 쪽이 한 번만 한다) */
  prepare: () => void;
  onReward: (coins: number) => void;
}) {
  const reward = useStore(rewardStore);
  const wallet = useStore(walletStore);
  const online = wallet.online && wallet.reached;
  const view = canWatchAd({ featureOn, hasAds: watch !== null, online, left: reward.adRewardsLeft });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AdRewardResult | null>(null);
  const hidden = view === 'hidden';

  useEffect(() => {
    if (!hidden) prepare();
  }, [hidden, prepare]);


  if (view === 'hidden' || watch === null) return null;
  // "연결되면 100코인이 들어가요"는 연결이 돌아왔거나 못 보낸 코인이 없어지면(보냈음) 보이지 않는다 (그다음은 코인 숫자가 오른다)
  const shown = notice?.kind === 'queued' && (online || wallet.pending === 0) ? null : notice;
  const lines = adRewardLines(view, { left: reward.adRewardsLeft, coins: reward.adRewardCoins }, shown);
  const canPress = view === 'show' && !busy;

  const onPress = async () => {
    if (!canPress) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await watch();
      if (result.kind === 'done') onReward(result.coins);
      else setNotice(result);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={view === 'show' ? 'ad-reward' : 'ad-reward is-off'} aria-label="광고 보상">
      <button type="button" className="ad-reward-button ab-card" onClick={onPress} disabled={!canPress} aria-busy={busy}>
        <span className="ad-reward-screen" aria-hidden="true">
          <svg viewBox="0 0 12 12" width="18" height="18" fill="currentColor">
            <path d="M3 2h2v1h2v1h2v1h1v2H9v1H7v1H5v1H3z" />
          </svg>
        </span>
        <span className="ad-reward-text">
          <span className="ad-reward-title">{lines.title}</span>
          <span className="ad-reward-desc">{lines.desc}</span>
        </span>
        <span className="ad-reward-pill" aria-hidden="true">
          <Coin size={16} />+{reward.adRewardCoins.toLocaleString('ko-KR')}
        </span>
      </button>
      {/* 실패 안내는 읽어 준다 (버튼 안의 글은 버튼 이름이라 따로 알린다) */}
      <p className="ad-reward-live" role="alert">
        {lines.alert ? lines.desc : ''}
      </p>
    </section>
  );
}
