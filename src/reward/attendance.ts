import { ApiError, type ApiClient, type AttendanceAnswer } from '../api/index.ts';
import { noteServerWrite, onLocalReset, onMe, writeEpoch } from '../sync/index.ts';
import { walletStore } from '../wallet/index.ts';
import { bindRewardStore, rewardStore, type RewardState } from './store.ts';

/**
 * 출석 보상 (스펙 5.8, 표 K8). 대기열에 넣지 않고 연결돼 있을 때만 받는다: 연결이 없으면 그 자리에서 알린다.
 * 받았는지는 서버가 준 값(`attendanceClaimedToday`)으로만 정한다. 기기 시계를 보지 않는다 (Review Focus 5).
 * 받은 뒤의 잔액은 다른 쓰기와 차례가 어긋나지 않을 때만 바로 쓰고, 부르는 쪽(App)이 내 상태를 다시 받는다.
 * 받을 게임을 고르는 창은 없다: 통일 지갑으로 받는다 (표 D7).
 */

/** 서버의 처음 설정값 `attendance_coins` (화면의 안내 글). 실제로 받은 코인은 서버의 답이다 */
export const ATTENDANCE_COINS = 50;

export type ClaimResult = { kind: 'done'; coins: number } | { kind: 'already' } | { kind: 'offline' } | { kind: 'error' };

/**
 * 답을 받지 못한 누름의 요청 키. 다시 누르면 같은 키로 보내서 서버가 한 번만 준다.
 * 받았거나(이미 받음 포함) 서버의 날이 바뀌었거나 계정이 바뀌면 버린다.
 */
let pendingKey: string | null = null;
let pendingDay: string | null = null;

export function canClaimAttendance(state: RewardState): boolean {
  return !state.attendanceClaimedToday;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export async function claimAttendance(deps: { api: ApiClient; newKey: () => string }): Promise<ClaimResult> {
  pendingKey ??= deps.newKey();
  const key = pendingKey;
  const startedAt = writeEpoch();
  try {
    const answer = await deps.api.post<Partial<AttendanceAnswer> | null>('/v2/me/attendance', { idempotencyKey: key }, { auth: true });
    if (!answer || !isNum(answer.coins) || !isNum(answer.balance)) return { kind: 'error' };
    const { coins, balance } = answer;
    // 잔액은 그사이 다른 쓰기가 없었고 처음 반영의 답일 때만 쓴다 (다시 보낸 답은 그때의 잔액이다). 아니면 부르는 쪽이 내 상태를 다시 받는다
    const fresh = noteServerWrite(startedAt);
    if (pendingKey === key) pendingKey = null;
    rewardStore.set((s) => ({ ...s, attendanceClaimedToday: true }));
    if (fresh && answer.replayed !== true) walletStore.set((w) => (w.confirmed === balance ? w : { ...w, confirmed: balance }));
    return { kind: 'done', coins };
  } catch (error) {
    if (error instanceof ApiError && error.status === 409 && error.code === 'already_claimed') {
      // 이미 받음도 서버의 지금 상태를 알려 준 답이다: 쓰기 번호를 올려서, 먼저 출발해 늦게 오는 내 상태(아직 안 받음)를 펴지 않게 한다
      noteServerWrite(startedAt);
      if (pendingKey === key) pendingKey = null;
      rewardStore.set((s) => ({ ...s, attendanceClaimedToday: true }));
      return { kind: 'already' };
    }
    if (error instanceof ApiError && (error.code === 'network' || error.code === 'bad_response')) return { kind: 'offline' };
    return { kind: 'error' };
  }
}

/** 보상의 오늘 상태를 내 상태에 잇는다 (켤 때 한 번). 날이 바뀌거나 계정이 바뀌면 남은 출석 요청 키를 버린다 */
export function bindReward(): () => void {
  const offs = [
    bindRewardStore(),
    onMe((me, meta) => {
      if (meta.cached) return;
      if (pendingDay !== null && pendingDay !== me.serverDate) pendingKey = null;
      pendingDay = me.serverDate;
    }),
    onLocalReset(() => {
      pendingKey = null;
      pendingDay = null;
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
