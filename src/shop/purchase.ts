import { ApiError, type ApiClient, type PurchaseAnswer } from '../api/index.ts';
import { entitlementStore } from '../entitlement/index.ts';
import { noteServerWrite, writeEpoch } from '../sync/index.ts';
import { walletStore } from '../wallet/index.ts';
import { purchasePreview } from './rules.ts';

/**
 * 코인으로 사기 (스펙 5.8). 대기열에 넣지 않고 연결돼 있을 때만 된다:
 *   대기열 비우기(방금 번 코인이 반영되게) → POST /v2/shop/purchase → 내 상태 다시 받기
 * 키는 살지 묻는 창을 열 때 만들어 넘긴다. 답을 못 받고 다시 눌러도 같은 키라 서버는 한 번만 판다.
 * 되면 산 것을 바로 반영한다 (내 상태를 다시 받지 못해도 산 게임이 열려 보이게). 잔액은 다른 쓰기와 차례가 어긋나지 않는
 * 처음 반영의 답일 때만 바로 쓰고, 아니면 다시 받은 내 상태가 정한다 (화면의 코인이 올랐다가 줄지 않게).
 */
export type PurchaseResult = { kind: 'done'; balance: number } | { kind: 'short'; shortBy: number } | { kind: 'offline' } | { kind: 'unavailable' } | { kind: 'error' };

export interface PurchaseDeps {
  api: ApiClient;
  queue: { flush(): Promise<boolean> };
  refreshMe: () => Promise<boolean>;
  /** 지금 확인된 잔액 (내 상태를 다시 받은 뒤의 값) */
  balance: () => number;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function gotIt(productId: string, balance: number | null): void {
  entitlementStore.set((s) => (s.owned.includes(productId) ? s : { ...s, owned: [...s.owned, productId] }));
  if (balance !== null) walletStore.set((w) => (w.confirmed === balance ? w : { ...w, confirmed: balance }));
}

export async function purchase(input: { productId: string; price: number; key: string }, deps: PurchaseDeps): Promise<PurchaseResult> {
  // 연결이 없어 비우지 못했어도 사기는 해 본다: 되고 안 되고는 서버가 정한다
  await deps.queue.flush();
  const startedAt = writeEpoch();
  try {
    const answer = await deps.api.post<Partial<PurchaseAnswer> | null>('/v2/shop/purchase', { productId: input.productId, idempotencyKey: input.key }, { auth: true });
    if (!answer || !isNum(answer.balance)) return { kind: 'error' };
    // 잔액은 그사이 다른 쓰기가 없었고 처음 반영의 답일 때만 바로 쓴다 (아니면 아래에서 다시 받은 내 상태가 정한다)
    const usable = noteServerWrite(startedAt) && answer.replayed !== true;
    gotIt(input.productId, usable ? answer.balance : null);
    await deps.refreshMe().catch(() => false);
    return { kind: 'done', balance: usable ? answer.balance : deps.balance() };
  } catch (error) {
    if (!(error instanceof ApiError)) return { kind: 'error' };
    if (error.code === 'network' || error.code === 'bad_response') return { kind: 'offline' };
    if (error.status === 409 && error.code === 'insufficient_coins') {
      await deps.refreshMe().catch(() => false);
      const preview = purchasePreview(deps.balance(), input.price);
      // 다시 받은 잔액으로는 넉넉하면(그사이 코인이 들어옴) 모자란 만큼을 1로 둔다: 다시 눌러 보게
      return { kind: 'short', shortBy: preview.ok ? 1 : preview.shortBy };
    }
    if (error.status === 409 && error.code === 'already_owned') {
      gotIt(input.productId, null);
      await deps.refreshMe().catch(() => false);
      return { kind: 'done', balance: deps.balance() };
    }
    if ((error.status === 409 && error.code === 'not_for_sale') || error.status === 404) return { kind: 'unavailable' };
    return { kind: 'error' };
  }
}
