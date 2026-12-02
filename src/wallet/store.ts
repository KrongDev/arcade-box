import type { AdRewardAnswer, RunAnswer } from '../api/index.ts';
import { markMeStale, onLocalReset, onMe, onQueueChange, onReach, onSent, type QueueOp, type QueueState } from '../sync/index.ts';
import { createStore, type Store } from '../ui/store.ts';

/**
 * 지갑 (스펙 5.7). 보이는 숫자(`confirmed`)는 서버가 확인한 잔액이고, 아직 못 보낸 판의 코인(`pending`)은 따로 든다.
 * 숫자를 미리 올려 두지 않는 까닭은 하루 상한 때문에 서버가 덜 줄 수 있어서다.
 *
 * `today`는 서버의 오늘에 판으로 번 코인과 상한이다. 기기 시계로 날짜를 정하지 않는다 (Review Focus 5).
 * `known`이 참일 때만 하루 상한을 미리 셈한다: 이번 실행에서 서버에게 받은 값(내 상태, 다시 보낸 것이 아닌 판의 답)이어야 한다.
 * 켤 때 저장값으로 편 것은 그 뒤로 날이 바뀌었을 수 있어 모르는 것으로 본다 ("다 벌었어요"를 잘못 알리지 않게).
 * `date`는 그 값이 어느 서버 날짜의 것인지이고, 모르면 null이다.
 */
export interface WalletState {
  confirmed: number;
  pending: number;
  /** 못 보낸 판을 지금 보내는 중 ("+65 보내는 중") */
  sending: boolean;
  /** 연결 문제로 기다리는 중이 아님 (대기열의 waiting. 거짓이면 "연결되면 +65") */
  online: boolean;
  /**
   * 마지막 요청이 서버에 닿았음 (sync의 onReach). 거짓이면 연결 실패나 서버가 아닌 답이었다.
   * 보낼 것이 없을 때도 알 수 있어서 설정의 '기록 저장'이 본다. 처음(아직 아무것도 묻지 않음)에는 참이다
   */
  reached: boolean;
  today: { earned: number; limit: number | null; date: string | null; known: boolean };
}

export const INITIAL_WALLET: WalletState = { confirmed: 0, pending: 0, sending: false, online: true, reached: true, today: { earned: 0, limit: null, date: null, known: false } };

export const walletStore: Store<WalletState> = createStore<WalletState>(INITIAL_WALLET);

function applyQueue(s: QueueState): void {
  walletStore.set((w) => (w.pending === s.pendingCoins && w.sending === s.sending && w.online === !s.waiting ? w : { ...w, pending: s.pendingCoins, sending: s.sending, online: !s.waiting }));
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * 판의 답으로 잔액과 오늘 번 코인을 맞춘다. 모양이 틀린 답은 무시한다.
 * - 다시 보낸 판의 답(replayed)은 처음 반영 때의 값이라 쓰지 않는다 (sync가 대기열을 비운 뒤 내 상태를 다시 받는다)
 * - 보내는 사이 다른 쓰기의 답이 왔으면(fresh 거짓) 쓰지 않고 내 상태를 다시 받게 한다
 * - 판의 날짜가 지갑의 날짜와 다르면 남은 양을 쓰지 않는다
 * - 남은 양이 지갑이 아는 것보다 많으면 서버의 날이 바뀐 것이다: 날짜를 모름으로 두고 내 상태를 다시 받게 한다
 */
function applyRunAnswer(op: Extract<QueueOp, { kind: 'run' }>, answer: Partial<RunAnswer> | null, fresh: boolean): void {
  if (!answer || answer.replayed === true || !isNum(answer.balance) || !(answer.coinsLeftToday === null || isNum(answer.coinsLeftToday))) return;
  // 보내는 사이 다른 쓰기(출석·구매)의 답이 먼저 왔으면 이 잔액은 서버가 반영한 차례로 낡았을 수 있다: 대기열이 비면 내 상태를 다시 받는다
  if (!fresh) {
    markMeStale();
    return;
  }
  const { balance, coinsLeftToday } = answer;
  walletStore.set((w) => {
    const next = { ...w, confirmed: balance };
    if (op.day !== w.today.date) return next;
    if (coinsLeftToday === null) return { ...next, today: { ...w.today, limit: null, known: true } };
    const limit = w.today.limit;
    if (limit === null) return next;
    const earned = Math.max(0, limit - coinsLeftToday);
    if (w.today.known && coinsLeftToday > limit - w.today.earned) {
      markMeStale();
      return { ...next, today: { earned, limit, date: null, known: true } };
    }
    return { ...next, today: { ...w.today, earned, known: true } };
  });
}

/**
 * 광고 보상의 답으로 잔액을 맞춘다 (보내기 대기열로 보낸 것). 다시 보낸 답(replayed)은 처음 반영 때의 잔액이라 쓰지 않고
 * (대기열이 비면 내 상태를 다시 받는다), 그사이 다른 쓰기의 답이 왔으면 내 상태를 다시 받게 한다
 */
function applyAdRewardAnswer(answer: Partial<AdRewardAnswer> | null, fresh: boolean): void {
  if (!answer || answer.replayed === true || !isNum(answer.balance)) return;
  if (!fresh) {
    markMeStale();
    return;
  }
  const balance = answer.balance;
  walletStore.set((w) => (w.confirmed === balance ? w : { ...w, confirmed: balance }));
}

/** 지갑을 내 상태·대기열·판과 광고 보상의 답에 잇는다 (켤 때 한 번). 끊는 함수를 돌려준다 */
export function bindWallet(): () => void {
  const offs = [
    onMe((me, meta) =>
      walletStore.set((w) => ({
        ...w,
        confirmed: me.balance,
        today: { earned: me.runCoins.earnedToday, limit: me.runCoins.limit, date: meta.cached ? null : me.serverDate, known: !meta.cached },
      })),
    ),
    onQueueChange(applyQueue),
    onReach((reached) => walletStore.set((w) => (w.reached === reached ? w : { ...w, reached }))),
    onSent((op, answer, meta) => {
      if (op.kind === 'run') applyRunAnswer(op, answer as Partial<RunAnswer> | null, meta?.fresh !== false);
      else if (op.kind === 'ad_reward') applyAdRewardAnswer(answer as Partial<AdRewardAnswer> | null, meta?.fresh !== false);
    }),
    onLocalReset(() => walletStore.set(INITIAL_WALLET)),
  ];
  return () => {
    for (const off of offs) off();
  };
}
