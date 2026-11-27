import type { RunAnswer } from '../api/index.ts';
import { onLocalReset, onMe, onQueueChange, onSent, type QueueState } from '../sync/index.ts';
import { createStore, type Store } from '../ui/store.ts';

/**
 * 지갑 (스펙 5.7). 보이는 숫자(`confirmed`)는 서버가 확인한 잔액이고, 아직 못 보낸 판의 코인(`pending`)은 따로 든다.
 * 숫자를 미리 올려 두지 않는 까닭은 하루 상한 때문에 서버가 덜 줄 수 있어서다.
 * `today`는 서버가 알려 준 오늘(서버 날짜)의 판 코인과 상한이다. 기기 시계로 날짜를 정하지 않는다.
 */
export interface WalletState {
  confirmed: number;
  pending: number;
  /** 못 보낸 판을 지금 보내는 중 ("+65 보내는 중") */
  sending: boolean;
  /** 연결 문제로 기다리는 중이 아님 (거짓이면 "연결되면 +65") */
  online: boolean;
  today: { earned: number; limit: number | null; date: string | null };
}

export const INITIAL_WALLET: WalletState = { confirmed: 0, pending: 0, sending: false, online: true, today: { earned: 0, limit: null, date: null } };

export const walletStore: Store<WalletState> = createStore<WalletState>(INITIAL_WALLET);

function applyQueue(s: QueueState): void {
  walletStore.set((w) => (w.pending === s.pendingCoins && w.sending === s.sending && w.online === !s.waiting ? w : { ...w, pending: s.pendingCoins, sending: s.sending, online: !s.waiting }));
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 판의 답으로 잔액과 오늘 번 코인을 맞춘다. 모양이 틀린 답은 무시한다 */
function applyRunAnswer(answer: Partial<RunAnswer> | null): void {
  if (!answer || !isNum(answer.balance) || !(answer.coinsLeftToday === null || isNum(answer.coinsLeftToday))) return;
  const { balance, coinsLeftToday } = answer;
  walletStore.set((w) => {
    const limit = coinsLeftToday === null ? null : w.today.limit;
    const earned = limit === null || coinsLeftToday === null ? w.today.earned : Math.max(0, limit - coinsLeftToday);
    return { ...w, confirmed: balance, today: { ...w.today, earned, limit } };
  });
}

/** 지갑을 내 상태·대기열·판의 답에 잇는다 (켤 때 한 번). 끊는 함수를 돌려준다 */
export function bindWallet(): () => void {
  const offs = [
    onMe((me) =>
      walletStore.set((w) => ({ ...w, confirmed: me.balance, today: { earned: me.runCoins.earnedToday, limit: me.runCoins.limit, date: me.serverDate } })),
    ),
    onQueueChange(applyQueue),
    onSent((op, answer) => {
      if (op.kind === 'run') applyRunAnswer(answer as Partial<RunAnswer> | null);
    }),
    onLocalReset(() => walletStore.set(INITIAL_WALLET)),
  ];
  return () => {
    for (const off of offs) off();
  };
}
