import { useEffect, useRef, useState, type ReactNode } from 'react';
import { haptic } from '../ui/haptic';
import { playSfx } from '../ui/sound/engine';
import { UnlockCelebration } from '../ui/UnlockCelebration';
import { useStore } from '../ui/useStore';
import { walletStore, type WalletState } from '../wallet/index.ts';
import { PurchaseDialog, type PurchaseStep } from './PurchaseDialog.tsx';
import { purchase, type PurchaseDeps } from './purchase.ts';
import { purchasePreview } from './rules.ts';

/** 사는 것 하나 (게임 상품이나 아이템) */
export interface PurchaseTarget {
  productId: string;
  name: string;
  /** 서버 목록의 코인 가격 */
  price: number;
  /** open: 게임 열기 (되면 열림 연출), buy: 아이템 사기 */
  verb: 'open' | 'buy';
  /** 열림 연출의 그림 (게임의 16×16 아이콘) */
  icon?: readonly string[];
  picture?: ReactNode;
  notes?: string[];
}

const selectConfirmed = (w: WalletState) => w.confirmed;

/**
 * 사기 한 번 (스펙 5.8): 살지 묻는 창 → 대기열 비우기 → 사기 → 내 상태 다시 받기 → (게임이면) 열림 연출 (표 K11).
 * 요청 키는 창을 열 때 한 번 만들고, 답을 못 받아 다시 누르면 같은 키로 보낸다 (서버가 한 번만 판다).
 * 창을 열 때 코인이 모자라 보여도 못 보낸 코인이 있으면 대기열을 먼저 비우고 다시 본다.
 */
export function PurchaseFlow({
  target,
  deps,
  newKey,
  onDone,
  onClose,
  onBusyChange,
}: {
  target: PurchaseTarget;
  deps: PurchaseDeps;
  newKey: () => string;
  /** 샀다 (열림 연출이 있으면 그것까지 본 뒤) */
  onDone: () => void;
  onClose: () => void;
  /** 사는 중인지 (부르는 쪽의 뒤로 버튼이 그동안 창을 닫지 않게) */
  onBusyChange?: (busy: boolean) => void;
}) {
  const balance = useStore(walletStore, selectConfirmed);
  const [key] = useState(newKey);
  const [step, setStep] = useState<PurchaseStep | 'checking' | 'celebrate'>('checking');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // 창을 열 때: 모자라 보이면 못 보낸 코인을 먼저 보내 보고 다시 셈한다
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const w = walletStore.get();
      if (!purchasePreview(w.confirmed, target.price).ok && w.pending > 0) await deps.queue.flush();
      if (cancelled) return;
      const preview = purchasePreview(walletStore.get().confirmed, target.price);
      setStep(preview.ok ? { kind: 'confirm', busy: false } : { kind: 'short', shortBy: preview.shortBy });
    })();
    return () => {
      cancelled = true;
    };
  }, [deps, target.price]);

  const busy = typeof step === 'object' && step.kind === 'confirm' && step.busy;
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  const confirm = async () => {
    setStep({ kind: 'confirm', busy: true });
    const result = await purchase({ productId: target.productId, price: target.price, key }, deps);
    if (!alive.current) return;
    if (result.kind === 'done') {
      if (target.verb === 'open') {
        setStep('celebrate');
      } else {
        haptic('success', 0);
        playSfx('buy');
        onDone();
      }
      return;
    }
    if (result.kind === 'short') setStep({ kind: 'short', shortBy: result.shortBy });
    else setStep({ kind: result.kind });
  };

  if (step === 'checking') return null;
  if (step === 'celebrate') {
    return <UnlockCelebration notices={[{ icon: target.icon ?? [], name: target.name, headline: '이제 바로 할 수 있어요' }]} onDone={onDone} />;
  }
  return (
    <PurchaseDialog
      verb={target.verb}
      name={target.name}
      price={target.price}
      balance={balance}
      step={step}
      picture={target.picture}
      notes={target.notes}
      onConfirm={confirm}
      onClose={onClose}
    />
  );
}
