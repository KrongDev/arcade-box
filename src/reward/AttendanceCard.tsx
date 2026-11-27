import { useState } from 'react';
import { Coin } from '../ui/icons/gameIcons';
import { Check } from '../ui/icons/icons';
import { useStore } from '../ui/useStore';
import { ATTENDANCE_COINS, canClaimAttendance, type ClaimResult } from './attendance.ts';
import { rewardStore } from './store.ts';
import './AttendanceCard.css';

/**
 * 출석 보상 — 동전 넣는 문 (표 K8, 스펙 5.8). 하루 한 번, 통일 지갑으로 받는다 (받을 게임을 고르지 않는다, 표 D7).
 * 받았는지는 서버가 준 값으로만 정한다. 연결이 없으면 그 자리에서 "연결되면 받을 수 있어요"라고 알린다.
 * 받으면 onReward로 받은 코인을 알린다 (메인 화면이 보상 팝업을 띄운다).
 */
export function AttendanceCard({ claim, onReward }: { claim: () => Promise<ClaimResult>; onReward: (coins: number) => void }) {
  const reward = useStore(rewardStore);
  const canClaim = canClaimAttendance(reward);
  const [busy, setBusy] = useState(false);
  /** 이번에 받은 코인 (받은 직후 카드에 보여 준다) */
  const [got, setGot] = useState<number | null>(null);
  const [problem, setProblem] = useState<'offline' | 'error' | null>(null);

  const onClaim = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const result = await claim();
    setBusy(false);
    if (result.kind === 'done') {
      setGot(result.coins);
      onReward(result.coins);
    } else if (result.kind === 'offline' || result.kind === 'error') {
      setProblem(result.kind);
    }
  };

  return (
    <section className={canClaim ? 'coin-door ab-card' : 'coin-door ab-card is-done'} aria-label="출석 보상">
      <span className="coin-door-slot" aria-hidden="true">
        <i />
        <b />
      </span>
      <div className="coin-door-text">
        <p className="coin-door-title">출석 보상</p>
        <p className="coin-door-desc" role={problem ? 'alert' : undefined}>
          {canClaim ? (
            problem === 'offline' ? (
              '연결되면 받을 수 있어요'
            ) : problem === 'error' ? (
              '지금은 받을 수 없어요. 잠시 뒤에 다시 눌러 주세요'
            ) : (
              `하루 한 번 코인 ${ATTENDANCE_COINS}개를 받을 수 있어요`
            )
          ) : got !== null ? (
            <>
              <strong className="coin-door-got">
                <Coin size={14} /> 코인 +{got.toLocaleString('ko-KR')}
              </strong>{' '}
              받았어요. 내일 또 받을 수 있어요
            </>
          ) : (
            '오늘 보상을 받았어요. 내일 또 받을 수 있어요'
          )}
        </p>
      </div>
      <button type="button" className="ab-btn ab-btn--sm ab-btn--ghost coin-door-button" onClick={onClaim} disabled={!canClaim || busy} aria-busy={busy}>
        {canClaim ? (
          '받기'
        ) : (
          <>
            <Check size={16} /> 받음
          </>
        )}
      </button>
    </section>
  );
}
