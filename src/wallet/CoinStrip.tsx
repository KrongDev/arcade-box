import { useEffect, useRef, useState } from 'react';
import { Coin } from '../ui/icons/gameIcons';
import { useStore } from '../ui/useStore';
import { pendingNote } from './rules.ts';
import { walletStore, type WalletState } from './store.ts';
import './CoinStrip.css';

const selectConfirmed = (w: WalletState) => w.confirmed;
const selectPending = (w: WalletState) => w.pending;
const selectOnline = (w: WalletState) => w.online;

/**
 * 메인 화면 맨 위의 "내 코인" (스펙 5.7, 시안 `screens.html` 3번).
 * 검은 액정의 숫자는 서버가 확인한 코인뿐이라 올랐다가 줄지 않는다. 아직 보내지 못한 판의 코인은 액정 앞의 알약으로 따로 보여 준다.
 * 확인된 코인이 늘면(판이 보내짐, 출석) 액정이 튀고 "+N"이 떠오른다 (표 K8).
 */
export function CoinStrip() {
  const confirmed = useStore(walletStore, selectConfirmed);
  const pending = useStore(walletStore, selectPending);
  const online = useStore(walletStore, selectOnline);
  const note = pendingNote({ pending, online });

  /** 액정의 "+N" 연출 (key가 바뀌면 다시 재생) */
  const [bump, setBump] = useState<{ key: number; amount: number } | null>(null);
  const last = useRef(confirmed);
  useEffect(() => {
    const before = last.current;
    last.current = confirmed;
    if (confirmed > before) setBump((b) => ({ key: (b?.key ?? 0) + 1, amount: confirmed - before }));
  }, [confirmed]);

  return (
    <section className="home-coin ab-card" aria-label="내 코인">
      <Coin size={16} />
      <span className="home-coin-name">내 코인</span>
      {note && (
        <span className={note.offline ? 'home-coin-wait is-off' : 'home-coin-wait'} role="status">
          {note.text}
        </span>
      )}
      <span key={bump?.key ?? 0} className={bump ? 'ab-lcd home-coin-lcd is-bump' : 'ab-lcd home-coin-lcd'}>
        <Coin size={16} /> {confirmed.toLocaleString('ko-KR')}
      </span>
      {bump && (
        <span key={`plus-${bump.key}`} className="home-coin-plus" aria-hidden="true">
          +{bump.amount.toLocaleString('ko-KR')}
        </span>
      )}
    </section>
  );
}
