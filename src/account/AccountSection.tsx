import { useEffect, useRef, useState } from 'react';
import { ChevronRight } from '../ui/icons/icons';
import { useStore } from '../ui/useStore';
import googleG from './google-g.svg';
import type { AccountProgress, LinkResult } from './link.ts';
import { accountStore, isLinked } from './store.ts';
import './AccountSection.css';

/** 다시 해도 소용없는 거절로 끝났을 때 (로그인이 끝남 등). 충돌 창에서 끝났을 때도 설정 화면이 이 글을 넘긴다 */
export const RESTART_NOTICE = '시간이 지나 다시 로그인해야 해요. 처음부터 다시 해 주세요';

/** 로그인 결과마다 버튼 아래에 보여 주는 글. 창을 닫은 것(canceled)과 연결된 것(linked)은 글이 없다 */
const LINK_NOTICE: Partial<Record<LinkResult['kind'], string>> = {
  offline: '연결된 뒤에 로그인할 수 있어요',
  elsewhere: '이 Google 계정은 다른 기록에 연결돼 있어요.',
  unavailable: '이 앱에서는 아직 Google 로그인을 쓸 수 없어요',
  noAccount: '이 폰에 Google 계정을 추가한 뒤 다시 해 주세요',
  error: '지금은 로그인할 수 없어요. 잠시 뒤에 다시 시도해 주세요.',
  slow: '아직 못 보낸 기록을 보내는 중이에요. 잠시 뒤에 다시 해 주세요.',
  restart: RESTART_NOTICE,
};

/** 로그인 전에 못 보낸 판을 판 사이 간격을 두며 보내는 동안 버튼 아래에 보여 주는 글 */
const SENDING = '못 보낸 기록을 먼저 보내는 중이에요';

const COPIED_MS = 2000;

/**
 * 설정 맨 위의 "계정" 묶음 (스펙 5.6, 시안 ④⑤).
 * 손님: "손님으로 하는 중" + 설명 + [Google로 로그인] + 사용자 번호. 연결됨: "Google 계정으로 로그인했어요" + 로그아웃 + 사용자 번호.
 * 로그인 버튼은 구글의 버튼 지침을 따른다 (흰 바탕, 구글 로고, "Google로 로그인"). 로그인 기능이 없는 곳(canSignIn이 거짓)에서는 숨긴다.
 * 버튼을 두 번 눌러도 로그인은 한 번이다. 충돌 창과 로그아웃 확인 창은 설정 화면이 띄운다 (뒤로 버튼이 창만 닫게).
 */
export function AccountSection({
  canSignIn,
  onLink,
  onLogout,
  onBusyChange,
  notice: outsideNotice,
}: {
  canSignIn: boolean;
  /** 로그인을 끝까지 한다. 충돌이면 설정 화면이 창을 띄운다. 못 보낸 판을 기다리며 보내는 중이면 progress('sending') */
  onLink: (progress: (p: AccountProgress) => void) => Promise<LinkResult>;
  /** 로그아웃 확인 창을 연다 */
  onLogout: () => void;
  /** 로그인하는 중인지 (그동안 설정 화면의 뒤로 버튼이 화면을 닫지 않게: 충돌 창을 띄울 화면이 남아 있어야 한다) */
  onBusyChange?: (busy: boolean) => void;
  /** 설정 화면이 넘기는 글 (충돌 창이 다시 로그인하라며 닫혔을 때). 있으면 로그인 결과의 글 대신 보인다 */
  notice?: string | null;
}) {
  const account = useStore(accountStore);
  const linked = isLinked(account);
  const [linking, setLinking] = useState(false);
  const busy = useRef(false);
  const [ownNotice, setNotice] = useState<string | null>(null);
  // 설정 화면이 넘긴 글이 먼저다 (설정 화면은 다시 로그인할 때 그 글을 지운다)
  const notice = outsideNotice ?? ownNotice;
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(t);
  }, [copied]);

  const link = async () => {
    if (busy.current) return;
    busy.current = true;
    setLinking(true);
    onBusyChange?.(true);
    setNotice(null);
    try {
      const result = await onLink((p) => setSending(p === 'sending'));
      setNotice(LINK_NOTICE[result.kind] ?? null);
    } finally {
      busy.current = false;
      setLinking(false);
      setSending(false);
      onBusyChange?.(false);
    }
  };

  const copyUserId = () => {
    if (!account.userId) return;
    void navigator.clipboard?.writeText(account.userId).then(
      () => setCopied(true),
      () => undefined,
    );
  };

  return (
    <section className="settings-group" aria-labelledby="settings-account">
      <h2 id="settings-account" className="settings-group-title">
        계정
      </h2>
      {linked ? (
        <>
          <div className="settings-row">
            <span className="settings-row-text">
              <span className="settings-row-label">Google 계정으로 로그인했어요</span>
              <span className="settings-row-desc">폰을 바꾸거나 앱을 다시 깔아도 같은 계정으로 로그인하면 이어져요.</span>
            </span>
          </div>
          <button type="button" className="settings-row is-link" onClick={onLogout}>
            <span className="settings-row-text">
              <span className="settings-row-label">로그아웃</span>
              <span className="settings-row-desc">이 폰에서만 로그아웃해요. 기록은 계정에 남아 있어요.</span>
            </span>
            <span className="settings-chevron">
              <ChevronRight size={20} />
            </span>
          </button>
        </>
      ) : (
        <>
          <div className="settings-row">
            <span className="settings-row-text">
              <span className="settings-row-label">손님으로 하는 중</span>
              <span className="settings-row-desc">지금은 이 폰에서만 이어져요. 로그인해 두면 폰을 바꾸거나 앱을 다시 깔아도 코인과 게임이 그대로예요.</span>
            </span>
          </div>
          {canSignIn && (
            <button type="button" className="acct-google" onClick={link} disabled={linking} aria-busy={linking}>
              <img src={googleG} alt="" width={20} height={20} />
              Google로 로그인
            </button>
          )}
          {sending && (
            <p className="acct-status" role="status">
              {SENDING}
            </p>
          )}
          {!sending && notice && (
            <p className="acct-notice" role="alert">
              {notice}
            </p>
          )}
        </>
      )}
      <button type="button" className="settings-row acct-user" onClick={copyUserId} disabled={!account.userId} aria-label={account.userId ? `사용자 번호 ${account.userId} 복사하기` : undefined}>
        <span className="settings-row-text">
          <span className="settings-row-label">사용자 번호{copied ? ' · 복사했어요' : ''}</span>
          <span className="settings-row-desc settings-selectable">{account.userId ?? '연결되면 생겨요'}</span>
        </span>
      </button>
    </section>
  );
}
