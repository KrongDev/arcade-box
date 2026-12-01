/**
 * 설정의 '기록 저장' (스펙 5.7). 메인 화면의 코인 표시와 같은 지갑 상태(WalletState)에서 정한다:
 * online·pending·sending은 대기열에서(sync의 onQueueChange), reached는 서버 부르기에서(sync의 onReach) 온다.
 * 보낼 것이 없어도 마지막 요청이 서버에 닿지 못했으면 맞춰져 있다고 하지 않는다. 서버 답을 다시 받으면 맞춰져 있다.
 */
export type SyncStatus = 'synced' | 'sending' | 'offline' | 'unreachable';

export const SYNC_LABEL: Record<SyncStatus, string> = {
  synced: '서버와 맞춰져 있어요',
  sending: '서버에 보내는 중이에요',
  offline: '서버에 연결되지 않았어요 · 연결되면 이어서 저장해요',
  unreachable: '서버에 연결되지 않았어요 · 연결되면 맞춰요',
};

/** 지갑 상태 가운데 보는 것 (settings는 wallet을 가져오지 않는다: 모양으로만 받는다) */
export interface SyncInputs {
  /** 연결 문제로 기다리는 중이 아님 (대기열) */
  online: boolean;
  /** 못 보낸 판의 코인 */
  pending: number;
  /** 지금 보내는 중 */
  sending: boolean;
  /** 마지막 요청이 서버에 닿았음 */
  reached: boolean;
}

export function syncStatusOf(w: SyncInputs): SyncStatus {
  if (!w.online) return 'offline';
  if (w.pending > 0 || w.sending) return 'sending';
  return w.reached ? 'synced' : 'unreachable';
}
