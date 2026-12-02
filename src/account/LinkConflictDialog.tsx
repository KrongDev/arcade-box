import { useEffect, useRef, useState } from 'react';
import type { LinkProvider, ResolveResult, Summary } from './link.ts';
import { PROVIDER_NAME } from './notice.ts';
import '../ui/styles/game-dialog.css';
import './LinkConflictDialog.css';

type State = 'choose' | 'working' | 'failed' | 'done';

const summary = (s: Summary) => `코인 ${s.coins.toLocaleString('ko-KR')} · 게임 ${s.games.toLocaleString('ko-KR')}개`;

/**
 * 그 Google·카카오 계정에 이미 기록이 있을 때의 창 (스펙 5.6, 시안 ⑥, 광고·카카오 설계 5.2). 글의 계정 이름은 로그인한 공급자의 것이다. 두 기록은 합치지 않는다: 계정 기록으로 이어 하거나 취소한다.
 * 고르기 전에는 아무것도 바뀌지 않고, 취소하면 손님 그대로다. 이어 하기를 두 번 눌러도 요청은 한 번이다.
 * 연결 문제면 다시 해 볼 수 있고, 다시 해도 소용없는 거절(로그인이 끝남 등)이면 창을 닫고 onRestart로 알린다 (같은 토큰으로 다시 보내지 않는다).
 * 이어 하면 잠깐 알리고 처음 화면으로 간다 (화면의 코인·가진 것·기록이 그 계정의 것으로 바뀐다).
 */
export function LinkConflictDialog({
  provider,
  mine,
  theirs,
  continueWithAccount,
  onClose,
  onDone,
  onRestart,
  onBusyChange,
}: {
  /** 로그인한 공급자 (글에 "Google 계정"·"카카오 계정"으로 쓴다) */
  provider: LinkProvider;
  mine: Summary;
  theirs: Summary;
  /** 이어 하기 (LinkResult의 useTheirs) */
  continueWithAccount: () => Promise<ResolveResult>;
  onClose: () => void;
  onDone: () => void;
  /** 다시 해도 소용없는 거절로 끝났다: 창을 닫고 처음부터 다시 로그인하라고 알린다 */
  onRestart: () => void;
  /** 이어 하는 중인지 (설정 화면의 뒤로 버튼이 그동안 창을 닫지 않게) */
  onBusyChange?: (busy: boolean) => void;
}) {
  const [state, setState] = useState<State>('choose');
  const name = PROVIDER_NAME[provider];
  const busy = state === 'working' || state === 'done';
  /** 두 번 눌러도 한 번 (상태가 화면에 반영되기 전의 두 번째 누름도 막는다) */
  const started = useRef(false);
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);

  const choose = async () => {
    if (started.current) return;
    started.current = true;
    setState('working');
    const result = await continueWithAccount();
    if (result === 'restart') {
      // 토큰을 놓았다: 이 창으로는 더 할 것이 없다
      onRestart();
      return;
    }
    if (result !== 'done') {
      // 연결 문제·서버 오류: 같은 토큰으로 다시 해 볼 수 있다
      started.current = false;
      setState('failed');
      return;
    }
    setState('done');
    window.setTimeout(onDone, 900);
  };

  return (
    <div className="settings-overlay" onClick={busy ? undefined : onClose}>
      <section className="game-dialog" role="dialog" aria-modal="true" aria-labelledby="link-title" onClick={(ev) => ev.stopPropagation()}>
        <h2 id="link-title" className="dialog-title">
          {state === 'done' ? `${name} 계정 기록으로 이어 해요` : `이 ${name} 계정에 하던 기록이 있어요`}
        </h2>
        {state === 'done' ? (
          <p className="dialog-body">처음 화면으로 돌아가요.</p>
        ) : (
          <div className="dialog-body">
            <p style={{ margin: 0 }}>어느 기록으로 할지 골라 주세요. 두 기록은 합쳐지지 않아요.</p>
            <div className="link-sides">
              <div className="link-side is-keep">
                <div className="who">{name} 계정에 있는 기록</div>
                <div className="what">{summary(theirs)}</div>
              </div>
              <div className="link-side is-drop">
                <div className="who">이 폰에서 손님으로 한 기록</div>
                <div className="what">{summary(mine)}</div>
              </div>
            </div>
            <p className="link-warn">{name} 계정 기록으로 이어 하면 이 폰에서 손님으로 모은 것은 지워져요.</p>
          </div>
        )}
        {state === 'failed' && (
          <p className="dialog-error link-error" role="alert">
            지금은 이어 할 수 없어요. 연결을 확인하고 다시 해 주세요.
          </p>
        )}
        {state !== 'done' && (
          <div className="dialog-actions">
            <button type="button" className="btn btn-primary" onClick={choose} disabled={busy}>
              {state === 'working' ? '이어 하는 중이에요' : `${name} 계정 기록으로 이어 하기`}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
              취소하고 손님으로 계속
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
