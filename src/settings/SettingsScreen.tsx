import { useCallback, useEffect, useRef, useState } from 'react';
import { AccountSection, RESTART_NOTICE } from '../account/AccountSection.tsx';
import { accountStore, isLinked, type AccountProgress, type AccountResult, type LinkProvider, type LinkResult, type SignInChoices } from '../account/index.ts';
import { LinkConflictDialog } from '../account/LinkConflictDialog.tsx';
import { LogoutDialog } from '../account/LogoutDialog.tsx';
import { platform } from '../platform';
import type { QueueOp } from '../sync/index.ts';
import { haptic } from '../ui/haptic';
import { ChevronLeft, ChevronRight } from '../ui/icons/icons';
import { playSfx } from '../ui/sound/engine';
import { useStore } from '../ui/useStore';
import { NAV_BAR_OFFSET, useSafeArea } from '../ui/useSafeArea';
import { AdPrivacyRow, type AdPrivacyOptions } from './AdPrivacyRow.tsx';
import { EraseDialog } from './EraseDialog.tsx';
import { settingsStore, updateSettings } from './store.ts';
import { SYNC_LABEL, type SyncStatus } from './sync-status.ts';
import '../ui/styles/arcade.css';
import '../ui/styles/game-dialog.css';
import './SettingsScreen.css';

/** 고객 문의처 — 설정 화면에 그대로 보여 준다 */
const SUPPORT_EMAIL = 'leegeondev@gmail.com';

// 기록이 서버와 맞춰졌는지 (못 보낸 것, 연결, 마지막 요청이 서버에 닿았는지): 정하는 규칙과 글은 sync-status.ts (node --test로 확인한다)

/** 설정 화면이 계정 묶음에 넘기는 것 (App이 켤 때 만든 서버·세션·대기열로 만든다) */
export interface AccountActions {
  /** 쓸 수 있는 로그인 수단 (구글: 로그인 창이 있음, 카카오: platform.kakao가 있고 서버 스위치가 켜짐). 없는 쪽의 버튼은 숨긴다 */
  canSignIn: SignInChoices;
  /** progress('sending'): 못 보낸 판을 판 사이 간격을 두며 보내는 중 */
  link(provider: LinkProvider, progress?: (p: AccountProgress) => void): Promise<LinkResult>;
  logout(progress?: (p: AccountProgress) => void): Promise<AccountResult>;
}

/** 빈 손님이라 묻지 않고 그 계정 기록으로 이어 했을 때 처음 화면에 잠깐 보여 주는 글 */
const CONTINUED: Record<LinkProvider, string> = { google: 'Google 계정 기록으로 이어 해요', kakao: '카카오 계정 기록으로 이어 해요' };

/** 지금 떠 있는 창. 하나만 뜬다 */
type Dialog = { kind: 'erase' } | { kind: 'logout' } | { kind: 'conflict'; provider: LinkProvider; result: Extract<LinkResult, { kind: 'conflict' }> } | null;

/**
 * 설정 (스펙 5.6, 시안 ④⑤⑥): 맨 위 계정 묶음, 효과음·진동, 도움말과 데이터 저장 안내, 내 기록 지우기(연결한 사람은 계정 삭제).
 * 효과음·진동은 끄면 바로 꺼지고 켜면 한 번 들려주며, 값은 대기열로 서버에도 보낸다 (표 K3).
 * 뒤로 버튼 (표 K2): 창(충돌, 로그아웃·삭제 확인)이 떠 있으면 창만 닫고, 아니면 메인으로. 하는 중(로그인, 창의 일)에는 아무것도 닫지 않는다.
 */
export function SettingsScreen({
  onExit,
  enqueue,
  syncStatus,
  account,
  erase,
  onErased,
  adPrivacy,
}: {
  onExit: () => void;
  enqueue: (op: QueueOp) => void;
  syncStatus: SyncStatus;
  account: AccountActions;
  /** 내 기록 지우기·계정 삭제 (서버에서 같은 일) */
  erase: () => Promise<AccountResult>;
  /** 계정이 바뀐 뒤(지움, 로그아웃, 다른 계정으로 이어 하기) 처음 화면으로. notice는 처음 화면에 잠깐 보여 줄 글 */
  onErased: (notice?: string) => void;
  /** 광고 개인정보 설정 (광고를 쓰는 동안만, 없으면 null). 줄은 동의가 필요한 곳에서만 보인다 */
  adPrivacy: AdPrivacyOptions | null;
}) {
  const insets = useSafeArea();
  const settings = useStore(settingsStore);
  const linked = useStore(accountStore, isLinked);
  const [dialog, setDialog] = useState<Dialog>(null);
  const closeDialog = useCallback(() => setDialog(null), []);
  /** 창이 하는 중에는 뒤로 버튼이 창을 닫지 않는다 (끝난 뒤 처음 화면으로 넘어가는 것이 창 없이 일어나지 않게) */
  const working = useRef(false);
  const onWorking = useCallback((busy: boolean) => {
    working.current = busy;
  }, []);
  const { link } = account;
  /** 설정 화면이 계정 묶음에 넘기는 글 (충돌 창이 다시 로그인하라며 닫혔을 때). 다시 로그인하면 지운다 */
  const [accountNotice, setAccountNotice] = useState<string | null>(null);
  const linkAndAsk = useCallback(async (provider: LinkProvider, progress: (p: AccountProgress) => void) => {
    setAccountNotice(null);
    const result = await link(provider, progress);
    // 빈 손님이라 묻지 않고 이어 했다: 처음 화면으로 가며 알린다
    if (result.kind === 'continued') onErased(CONTINUED[provider]);
    // 이미 기록이 있는 계정: 고를 때까지 아무것도 바뀌지 않는다. 창을 닫으면(취소) 손님 그대로다
    if (result.kind === 'conflict') setDialog({ kind: 'conflict', provider, result });
    return result;
  }, [link, onErased]);

  useEffect(
    () =>
      platform.onBack(() => {
        // 하는 중(로그인, 창의 일)에는 닫지 않는다: 로그인 결과(충돌 창)를 띄울 화면이 남아 있어야 한다
        if (working.current) return;
        if (!dialog) onExit();
        else closeDialog();
      }),
    [dialog, closeDialog, onExit],
  );

  return (
    <main className="settings ab-page" style={{ paddingTop: insets.top + NAV_BAR_OFFSET, paddingBottom: insets.bottom + 24 }}>
      <div className="ab-head">
        <button type="button" className="ab-icon-btn" aria-label="홈으로" onClick={onExit}>
          <ChevronLeft size={22} />
        </button>
        <h1 className="ab-plate">
          <span className="ab-stripe ab-stripe--pink">설정</span>
        </h1>
      </div>

      <AccountSection canSignIn={account.canSignIn} onLink={linkAndAsk} onLogout={() => setDialog({ kind: 'logout' })} onBusyChange={onWorking} notice={accountNotice} />

      <section className="settings-group" aria-labelledby="settings-sound">
        <h2 id="settings-sound" className="settings-group-title">
          소리와 진동
        </h2>
        <ToggleRow
          label="효과음"
          description="공이 튀거나 칸을 열 때 소리를 내요"
          checked={settings.sound}
          onChange={(sound) => {
            updateSettings({ sound }, { enqueue });
            if (sound) playSfx('coin');
          }}
        />
        <ToggleRow
          label="진동"
          description="게임 중에 짧은 진동으로 알려 줘요. 휴대폰 설정에서도 진동이 켜져 있어야 해요"
          checked={settings.haptic}
          onChange={(on) => {
            updateSettings({ haptic: on }, { enqueue });
            if (on) haptic('basicMedium', 0);
          }}
        />
      </section>

      <section className="settings-group" aria-labelledby="settings-help">
        <h2 id="settings-help" className="settings-group-title">
          도움말
        </h2>
        <div className="settings-row">
          <span className="settings-row-text">
            <span className="settings-row-label">고객 문의</span>
            <span className="settings-row-desc settings-selectable">{SUPPORT_EMAIL}</span>
          </span>
        </div>
        <div className="settings-row">
          <span className="settings-row-text">
            <span className="settings-row-label">기록 저장</span>
            <span className="settings-row-desc">{SYNC_LABEL[syncStatus]}</span>
          </span>
        </div>
        {adPrivacy && <AdPrivacyRow options={adPrivacy} />}
        <div className="settings-info">
          <p className="settings-info-title">데이터 저장 안내</p>
          <ul className="settings-info-list">
            <li>코인, 기록, 산 게임과 아이템은 서버에 저장돼요.</li>
            {!linked && <li>손님일 때는 앱을 지우면 이어 할 수 없어요. 로그인해 두면 이어져요.</li>}
            <li>연결이 끊겨도 이 폰에 먼저 저장했다가, 다시 연결되면 서버에 보내요.</li>
          </ul>
        </div>
      </section>

      <section className="settings-group" aria-labelledby="settings-records">
        <h2 id="settings-records" className="settings-group-title">
          {linked ? '내 계정' : '내 기록'}
        </h2>
        <button type="button" className="settings-row is-link is-danger" onClick={() => setDialog({ kind: 'erase' })}>
          <span className="settings-row-text">
            <span className="settings-row-label">{linked ? '계정 삭제' : '내 기록 지우기'}</span>
            <span className="settings-row-desc">{linked ? '계정과 코인, 기록, 산 게임과 아이템을 모두 지워요' : '서버와 이 폰에 저장된 코인, 기록, 산 게임과 아이템을 모두 지워요'}</span>
          </span>
          <span className="settings-chevron">
            <ChevronRight size={20} />
          </span>
        </button>
      </section>

      <button type="button" className="ab-btn ab-btn--ghost ab-btn--block settings-home-button" onClick={onExit}>
        홈으로
      </button>

      {dialog?.kind === 'erase' && <EraseDialog linked={linked} erase={erase} onClose={closeDialog} onErased={() => onErased()} onBusyChange={onWorking} />}
      {dialog?.kind === 'logout' && <LogoutDialog logout={account.logout} onClose={closeDialog} onDone={() => onErased()} onBusyChange={onWorking} />}
      {dialog?.kind === 'conflict' && (
        <LinkConflictDialog
          provider={dialog.provider}
          mine={dialog.result.mine}
          theirs={dialog.result.theirs}
          continueWithAccount={dialog.result.useTheirs}
          onClose={closeDialog}
          onDone={() => onErased()}
          onRestart={() => {
            setDialog(null);
            setAccountNotice(RESTART_NOTICE);
          }}
          onBusyChange={onWorking}
        />
      )}
    </main>
  );
}

function ToggleRow({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="settings-row is-link" onClick={() => onChange(!checked)}>
      <span className="settings-row-text">
        <span className="settings-row-label">{label}</span>
        <span className="settings-row-desc">{description}</span>
      </span>
      <span className={checked ? 'settings-switch is-on' : 'settings-switch'} aria-hidden="true">
        <span className="settings-switch-knob" />
      </span>
    </button>
  );
}
