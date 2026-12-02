import { useEffect, useRef, useState } from 'react';
import { ChevronRight } from '../ui/icons/icons';
import { useStore } from '../ui/useStore';
import { linkButtons, linkedLabels, type SignInChoices } from './buttons.ts';
import googleG from './google-g.svg';
import kakaoSymbol from './kakao-symbol.svg';
import type { AccountProgress, LinkProvider, LinkResult } from './link.ts';
import { linkNotice } from './notice.ts';
import { accountStore, isLinked } from './store.ts';
import './AccountSection.css';

// 로그인 결과의 글은 notice.ts에 있다 (node --test로 확인한다). 설정 화면이 RESTART_NOTICE를 여기서 가져간다
export { RESTART_NOTICE } from './notice.ts';

/** 로그인 전에 못 보낸 판을 판 사이 간격을 두며 보내는 동안 버튼 아래에 보여 주는 글 */
const SENDING = '못 보낸 기록을 먼저 보내는 중이에요';

const COPIED_MS = 2000;

/**
 * 설정 맨 위의 "계정" 묶음 (스펙 5.6, 시안 ④⑤, 광고·카카오 설계 5.2).
 * 손님: "손님으로 하는 중" + 설명 + [Google로 로그인] [카카오로 로그인] + 사용자 번호.
 * 연결됨: "Google 연동 완료" 또는 "카카오 연동 완료" + 로그아웃 + 사용자 번호. 계정은 하나만 잇는다 (다른 쪽 연결 버튼이 없다, buttons.ts).
 * 구글 버튼은 구글의 버튼 지침(흰 바탕, 구글 로고), 카카오 버튼은 카카오 로그인 디자인 가이드(노란 바탕 #FEE500, 검은 말풍선 심볼)를 따른다.
 * 쓸 수 없는 수단(로그인 창이 없음, 카카오 스위치가 꺼짐)의 버튼은 그리지 않는다 (buttons.ts).
 * 버튼을 두 번 눌러도 로그인은 한 번이다 (어느 버튼이든 하나가 하는 동안 모두 막는다). 충돌 창과 로그아웃 확인 창은 설정 화면이 띄운다 (뒤로 버튼이 창만 닫게).
 */
export function AccountSection({
  canSignIn,
  onLink,
  onLogout,
  onBusyChange,
  notice: outsideNotice,
}: {
  /** 쓸 수 있는 로그인 수단 (account의 signInChoices) */
  canSignIn: SignInChoices;
  /** 그 공급자로 로그인을 끝까지 한다. 충돌이면 설정 화면이 창을 띄운다. 못 보낸 판을 기다리며 보내는 중이면 progress('sending') */
  onLink: (provider: LinkProvider, progress: (p: AccountProgress) => void) => Promise<LinkResult>;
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

  const buttons = linkButtons(account.providers, canSignIn);

  const link = async (provider: LinkProvider) => {
    if (busy.current) return;
    busy.current = true;
    setLinking(true);
    onBusyChange?.(true);
    setNotice(null);
    try {
      const result = await onLink(provider, (p) => setSending(p === 'sending'));
      setNotice(linkNotice(result.kind, provider));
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
        <div className="settings-row">
          <span className="settings-row-text">
            {linkedLabels(account.providers).map((label) => (
              <span key={label} className="settings-row-label">
                {label}
              </span>
            ))}
            <span className="settings-row-desc">폰을 바꾸거나 앱을 다시 깔아도 같은 계정으로 로그인하면 이어져요.</span>
          </span>
        </div>
      ) : (
        <div className="settings-row">
          <span className="settings-row-text">
            <span className="settings-row-label">손님으로 하는 중</span>
            <span className="settings-row-desc">지금은 이 폰에서만 이어져요. 로그인해 두면 폰을 바꾸거나 앱을 다시 깔아도 코인과 게임이 그대로예요.</span>
          </span>
        </div>
      )}
      {buttons.map(({ provider, label }) => (
        <button key={provider} type="button" className={provider === 'kakao' ? 'acct-kakao' : 'acct-google'} onClick={() => void link(provider)} disabled={linking} aria-busy={linking}>
          {provider === 'kakao' ? <img src={kakaoSymbol} alt="" width={15} height={15} /> : <img src={googleG} alt="" width={20} height={20} />}
          {label}
        </button>
      ))}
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
      {linked && (
        <button type="button" className="settings-row is-link" onClick={onLogout}>
          <span className="settings-row-text">
            <span className="settings-row-label">로그아웃</span>
            <span className="settings-row-desc">이 폰에서만 로그아웃해요. 기록은 계정에 남아 있어요.</span>
          </span>
          <span className="settings-chevron">
            <ChevronRight size={20} />
          </span>
        </button>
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
