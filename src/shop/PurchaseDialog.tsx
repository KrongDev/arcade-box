import type { ReactNode } from 'react';
import { objectParticle } from '../ui/korean';
import '../ui/styles/game-dialog.css';
import './PurchaseDialog.css';

/**
 * 살지 묻는 창 (스펙 5.8, 시안 `screens.html` ②③). 게임은 "열기", 아이템은 "사기"다.
 * 검은 액정에 지금 코인 − 가격 = 남는 코인을 보여 주고 한 번 더 묻는다. 모자라면 얼마가 더 필요한지와 모으는 방법을 알린다.
 * 사기는 대기열에 넣지 않으므로 연결이 없으면 그 자리에서 알린다. 다시 시도는 같은 요청 키로 보낸다 (부르는 쪽이 키를 든다).
 */
export type PurchaseStep =
  | { kind: 'confirm'; busy: boolean }
  | { kind: 'short'; shortBy: number }
  | { kind: 'offline' }
  | { kind: 'unavailable' }
  | { kind: 'error' };

const n = (v: number) => v.toLocaleString('ko-KR');

export function PurchaseDialog({
  verb,
  name,
  price,
  balance,
  step,
  picture,
  notes,
  onConfirm,
  onClose,
}: {
  /** open: 게임 열기, buy: 아이템 사기 */
  verb: 'open' | 'buy';
  name: string;
  /** 서버 목록의 코인 가격 */
  price: number;
  /** 지금 확인된 코인 */
  balance: number;
  step: PurchaseStep;
  /** 아이템 미리보기 그림 (상점) */
  picture?: ReactNode;
  /** 아이템 능력 한 줄씩 (상점) */
  notes?: string[];
  /** 사기 (다시 시도도 같은 함수다) */
  onConfirm: () => void;
  onClose: () => void;
}) {
  const busy = step.kind === 'confirm' && step.busy;
  const thing = `${name}${objectParticle(name)}`;
  const want = verb === 'open' ? '열려면' : '사려면';

  let title: string;
  let body: ReactNode;
  let actions: ReactNode;
  if (step.kind === 'short') {
    title = '코인이 모자라요';
    body = (
      <>
        <p style={{ margin: 0 }}>
          {thing} {want} {n(step.shortBy)}개가 더 필요해요.
        </p>
        <div className="buy-sum">
          <div>
            <span>지금 코인</span>
            <b>{n(balance)}</b>
          </div>
          <div>
            <span>{name}</span>
            <b>{n(price)}</b>
          </div>
          <div className="line minus">
            <span>모자란 코인</span>
            <b>{n(step.shortBy)}</b>
          </div>
        </div>
        <p style={{ margin: '12px 0 0' }}>게임을 하거나 출석 보상을 받으면 코인이 모여요.</p>
      </>
    );
    actions = (
      <button type="button" className="btn btn-secondary" onClick={onClose}>
        확인
      </button>
    );
  } else if (step.kind === 'confirm') {
    title = verb === 'open' ? `${thing} 열까요?` : `${thing} 살까요?`;
    body = (
      <>
        <p style={{ margin: 0 }}>{verb === 'open' ? '한 번 열면 계속 할 수 있어요.' : '사면 바로 장착돼요.'}</p>
        {notes && notes.length > 0 && <p className="buy-notes">{notes.join(' · ')}</p>}
        <div className="buy-sum">
          <div>
            <span>지금 코인</span>
            <b>{n(balance)}</b>
          </div>
          <div className="minus">
            <span>{name}</span>
            <b>−{n(price)}</b>
          </div>
          <div className="line">
            <span>남는 코인</span>
            <b>{n(Math.max(0, balance - price))}</b>
          </div>
        </div>
      </>
    );
    actions = (
      <>
        <button type="button" className="btn btn-primary" onClick={onConfirm} disabled={busy} aria-busy={busy}>
          {busy ? (verb === 'open' ? '여는 중이에요' : '사는 중이에요') : `코인 ${n(price)}개로 ${verb === 'open' ? '열기' : '사기'}`}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
          취소
        </button>
      </>
    );
  } else {
    title = step.kind === 'offline' ? '연결된 뒤에 살 수 있어요' : step.kind === 'unavailable' ? '지금은 살 수 없어요' : '사지 못했어요';
    body = (
      <p style={{ margin: 0 }}>
        {step.kind === 'offline'
          ? '인터넷에 연결되면 다시 눌러 주세요.'
          : step.kind === 'unavailable'
            ? `${thing} 지금은 팔지 않아요.`
            : '잠시 뒤에 다시 눌러 주세요.'}
      </p>
    );
    actions =
      step.kind === 'unavailable' ? (
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          확인
        </button>
      ) : (
        <>
          <button type="button" className="btn btn-primary" onClick={onConfirm}>
            다시 시도
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            확인
          </button>
        </>
      );
  }

  return (
    <div className="exit-overlay" onClick={busy ? undefined : onClose}>
      <section className="game-dialog" role="dialog" aria-modal="true" aria-labelledby="buy-title" onClick={(ev) => ev.stopPropagation()}>
        {picture && <div className="buy-picture">{picture}</div>}
        <h2 id="buy-title" className="dialog-title">
          {title}
        </h2>
        <div className="dialog-body">{body}</div>
        <div className="dialog-actions">{actions}</div>
      </section>
    </div>
  );
}
