import { useEffect, useState } from 'react';
import type { EraseResult } from './erase.ts';
import '../ui/styles/game-dialog.css';
import './EraseDialog.css';

type EraseState = 'confirm' | 'erasing' | 'offline' | 'error' | 'done';

/**
 * 내 기록 지우기 확인 창 (표 K13). 지우면 새 손님으로 처음 화면부터 시작한다.
 * 연결이 없으면 "연결된 뒤에 지울 수 있어요"라고 알리고 아무것도 지우지 않는다.
 */
export function EraseDialog({
  erase,
  onClose,
  onErased,
  onBusyChange,
}: {
  erase: () => Promise<EraseResult>;
  onClose: () => void;
  onErased: () => void;
  /** 지우는 중인지 (설정 화면의 뒤로 버튼이 그동안 창을 닫지 않게) */
  onBusyChange?: (busy: boolean) => void;
}) {
  const [state, setState] = useState<EraseState>('confirm');
  const busy = state === 'erasing' || state === 'done';
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  const run = async () => {
    setState('erasing');
    const result = await erase();
    if (result !== 'done') {
      setState(result);
      return;
    }
    setState('done');
    // 처음 화면으로 돌아간다
    window.setTimeout(onErased, 900);
  };

  return (
    <div className="settings-overlay" onClick={busy ? undefined : onClose}>
      <section className="game-dialog" role="alertdialog" aria-modal="true" aria-labelledby="erase-title" aria-describedby="erase-body" onClick={(ev) => ev.stopPropagation()}>
        <h2 id="erase-title" className="dialog-title">
          {state === 'done' ? '기록을 지웠어요' : '기록을 모두 지울까요?'}
        </h2>
        {state === 'done' ? (
          <p id="erase-body" className="dialog-body">
            처음 화면으로 돌아가요.
          </p>
        ) : (
          <div id="erase-body" className="dialog-body settings-erase-body">
            <p>코인, 점수, 깬 단계, 산 게임과 아이템이 모두 사라져요. 산 게임은 다시 잠겨요.</p>
            <p>순위표에서도 내 기록이 빠져요.</p>
            <p className="settings-erase-warn">지운 기록은 되돌릴 수 없어요.</p>
          </div>
        )}
        {(state === 'offline' || state === 'error') && (
          <p className="dialog-error settings-erase-error" role="alert">
            {state === 'offline' ? '연결된 뒤에 지울 수 있어요' : '지금은 지울 수 없어요. 잠시 뒤에 다시 시도해 주세요.'}
          </p>
        )}
        {state !== 'done' && (
          <div className="dialog-actions">
            <button type="button" className="btn btn-primary" onClick={onClose} disabled={busy}>
              취소
            </button>
            <button type="button" className="btn btn-secondary settings-erase-button" onClick={run} disabled={busy}>
              {state === 'erasing' ? '지우는 중이에요' : state === 'confirm' ? '기록 지우기' : '다시 시도'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
