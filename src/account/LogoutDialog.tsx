import { useEffect, useRef, useState } from 'react';
import type { AccountResult } from './link.ts';
import '../ui/styles/game-dialog.css';

type State = 'confirm' | 'working' | 'offline' | 'error' | 'done';

/**
 * 로그아웃 확인 창 (스펙 5.6). 못 보낸 판을 먼저 보내고 로그아웃한다: 보내지 못하면(연결 없음) 로그아웃하지 않고 알린다.
 * 로그아웃하면 이 폰은 새 손님으로 처음 화면부터 시작한다. 두 번 눌러도 요청은 한 번이다.
 */
export function LogoutDialog({
  logout,
  onClose,
  onDone,
  onBusyChange,
}: {
  logout: () => Promise<AccountResult>;
  onClose: () => void;
  onDone: () => void;
  /** 로그아웃하는 중인지 (설정 화면의 뒤로 버튼이 그동안 창을 닫지 않게) */
  onBusyChange?: (busy: boolean) => void;
}) {
  const [state, setState] = useState<State>('confirm');
  const busy = state === 'working' || state === 'done';
  /** 두 번 눌러도 한 번 (상태가 화면에 반영되기 전의 두 번째 누름도 막는다) */
  const started = useRef(false);
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  const run = async () => {
    if (started.current) return;
    started.current = true;
    setState('working');
    const result = await logout();
    if (result !== 'done') {
      started.current = false;
      setState(result);
      return;
    }
    setState('done');
    window.setTimeout(onDone, 900);
  };

  return (
    <div className="settings-overlay" onClick={busy ? undefined : onClose}>
      <section className="game-dialog" role="alertdialog" aria-modal="true" aria-labelledby="logout-title" aria-describedby="logout-body" onClick={(ev) => ev.stopPropagation()}>
        <h2 id="logout-title" className="dialog-title">
          {state === 'done' ? '로그아웃했어요' : '로그아웃할까요?'}
        </h2>
        <p id="logout-body" className="dialog-body">
          {state === 'done' ? '처음 화면으로 돌아가요.' : '로그아웃하면 이 폰은 새 손님으로 시작해요. 기록은 Google 계정에 남아 있어요.'}
        </p>
        {(state === 'offline' || state === 'error') && (
          <p className="dialog-error settings-erase-error" role="alert">
            {state === 'offline' ? '연결된 뒤에 로그아웃할 수 있어요' : '지금은 로그아웃할 수 없어요. 잠시 뒤에 다시 시도해 주세요.'}
          </p>
        )}
        {state !== 'done' && (
          <div className="dialog-actions">
            <button type="button" className="btn btn-primary" onClick={onClose} disabled={busy}>
              취소
            </button>
            <button type="button" className="btn btn-secondary" onClick={run} disabled={busy}>
              {state === 'working' ? '로그아웃하는 중이에요' : state === 'confirm' ? '로그아웃' : '다시 시도'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
