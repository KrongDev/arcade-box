import { useEffect, useRef, useState } from 'react';
import type { AccountResult } from '../account/index.ts';
import '../ui/styles/game-dialog.css';
import './EraseDialog.css';

type EraseState = 'confirm' | 'erasing' | 'offline' | 'error' | 'done';

/** 손님의 "내 기록 지우기"와 연결한 사람의 "계정 삭제"에서 다른 글 */
const TEXT = {
  guest: { title: '기록을 모두 지울까요?', done: '기록을 지웠어요', lead: '코인, 점수, 깬 단계, 산 게임과 아이템이 모두 사라져요. 산 게임은 다시 잠겨요.', action: '기록 지우기', working: '지우는 중이에요', offline: '연결된 뒤에 지울 수 있어요' },
  linked: { title: '계정을 삭제할까요?', done: '계정을 삭제했어요', lead: '계정과 코인, 점수, 깬 단계, 산 게임과 아이템이 모두 사라져요. 산 게임은 다시 잠겨요.', action: '계정 삭제', working: '삭제하는 중이에요', offline: '연결된 뒤에 삭제할 수 있어요' },
} as const;

/**
 * 내 기록 지우기(손님)·계정 삭제(연결한 사람) 확인 창 (표 K13, 스펙 5.6). 지우면 새 손님으로 처음 화면부터 시작한다.
 * 연결이 없으면 "연결된 뒤에 지울 수 있어요"라고 알리고 아무것도 지우지 않는다. 두 번 눌러도 요청은 한 번이다.
 */
export function EraseDialog({
  linked = false,
  erase,
  onClose,
  onErased,
  onBusyChange,
}: {
  linked?: boolean;
  erase: () => Promise<AccountResult>;
  onClose: () => void;
  onErased: () => void;
  /** 지우는 중인지 (설정 화면의 뒤로 버튼이 그동안 창을 닫지 않게) */
  onBusyChange?: (busy: boolean) => void;
}) {
  const [state, setState] = useState<EraseState>('confirm');
  const busy = state === 'erasing' || state === 'done';
  const text = linked ? TEXT.linked : TEXT.guest;
  const started = useRef(false);
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  const run = async () => {
    if (started.current) return;
    started.current = true;
    setState('erasing');
    const result = await erase();
    if (result !== 'done') {
      started.current = false;
      // 삭제는 대기열을 보내지 않아 'slow'가 오지 않는다. 와도 "지금은 지울 수 없어요"로 보인다
      setState(result === 'slow' ? 'error' : result);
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
          {state === 'done' ? text.done : text.title}
        </h2>
        {state === 'done' ? (
          <p id="erase-body" className="dialog-body">
            처음 화면으로 돌아가요.
          </p>
        ) : (
          <div id="erase-body" className="dialog-body settings-erase-body">
            <p>{text.lead}</p>
            <p>순위표에서도 내 기록이 빠져요.</p>
            <p className="settings-erase-warn">지운 기록은 되돌릴 수 없어요.</p>
          </div>
        )}
        {(state === 'offline' || state === 'error') && (
          <p className="dialog-error settings-erase-error" role="alert">
            {state === 'offline' ? text.offline : '지금은 지울 수 없어요. 잠시 뒤에 다시 시도해 주세요.'}
          </p>
        )}
        {state !== 'done' && (
          <div className="dialog-actions">
            <button type="button" className="btn btn-primary" onClick={onClose} disabled={busy}>
              취소
            </button>
            <button type="button" className="btn btn-secondary settings-erase-button" onClick={run} disabled={busy}>
              {state === 'erasing' ? text.working : state === 'confirm' ? text.action : '다시 시도'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
