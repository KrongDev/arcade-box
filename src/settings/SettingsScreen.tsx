import { useCallback, useEffect, useRef, useState } from 'react';
import { platform } from '../platform';
import type { QueueOp } from '../sync/index.ts';
import { haptic } from '../ui/haptic';
import { ChevronLeft, ChevronRight } from '../ui/icons/icons';
import { playSfx } from '../ui/sound/engine';
import { useStore } from '../ui/useStore';
import { NAV_BAR_OFFSET, useSafeArea } from '../ui/useSafeArea';
import { EraseDialog } from './EraseDialog.tsx';
import type { EraseResult } from './erase.ts';
import { settingsStore, updateSettings } from './store.ts';
import '../ui/styles/arcade.css';
import '../ui/styles/game-dialog.css';
import './SettingsScreen.css';

/** 고객 문의처 — 설정 화면에 그대로 보여 준다 */
const SUPPORT_EMAIL = 'leegeondev@gmail.com';

/** 기록이 서버와 맞춰졌는지 (못 보낸 것이 있는지, 연결이 있는지) */
export type SyncStatus = 'synced' | 'sending' | 'offline';

const SYNC_LABEL: Record<SyncStatus, string> = {
  synced: '서버와 맞춰져 있어요',
  sending: '서버에 보내는 중이에요',
  offline: '서버에 연결되지 않았어요 · 연결되면 이어서 저장해요',
};

/**
 * 설정 (스펙 5.6, 시안 ④): 효과음·진동, 도움말과 데이터 저장 안내, 내 기록 지우기.
 * 효과음·진동은 끄면 바로 꺼지고 켜면 한 번 들려주며, 값은 대기열로 서버에도 보낸다 (표 K3).
 * 계정 묶음(구글 로그인, 사용자 번호)은 Task 14에서 맨 위에 더한다.
 * 뒤로 버튼 (표 K2): 창이 떠 있으면 창만 닫고, 아니면 메인으로.
 */
export function SettingsScreen({
  onExit,
  enqueue,
  syncStatus,
  erase,
  onErased,
}: {
  onExit: () => void;
  enqueue: (op: QueueOp) => void;
  syncStatus: SyncStatus;
  erase: () => Promise<EraseResult>;
  /** 지운 뒤 처음 화면으로 */
  onErased: () => void;
}) {
  const insets = useSafeArea();
  const settings = useStore(settingsStore);
  const [eraseOpen, setEraseOpen] = useState(false);
  const closeErase = useCallback(() => setEraseOpen(false), []);
  /** 지우는 중에는 뒤로 버튼이 창을 닫지 않는다 (지운 뒤 처음 화면으로 넘어가는 것이 창 없이 일어나지 않게) */
  const erasing = useRef(false);
  const onErasing = useCallback((busy: boolean) => {
    erasing.current = busy;
  }, []);

  useEffect(
    () =>
      platform.onBack(() => {
        if (!eraseOpen) onExit();
        else if (!erasing.current) closeErase();
      }),
    [eraseOpen, closeErase, onExit],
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
        <div className="settings-info">
          <p className="settings-info-title">데이터 저장 안내</p>
          <ul className="settings-info-list">
            <li>코인, 기록, 산 게임과 아이템은 서버에 저장돼요.</li>
            <li>손님일 때는 앱을 지우면 이어 할 수 없어요. 로그인해 두면 이어져요.</li>
            <li>연결이 끊겨도 이 폰에 먼저 저장했다가, 다시 연결되면 서버에 보내요.</li>
          </ul>
        </div>
      </section>

      <section className="settings-group" aria-labelledby="settings-records">
        <h2 id="settings-records" className="settings-group-title">
          내 기록
        </h2>
        <button type="button" className="settings-row is-link is-danger" onClick={() => setEraseOpen(true)}>
          <span className="settings-row-text">
            <span className="settings-row-label">내 기록 지우기</span>
            <span className="settings-row-desc">서버와 이 폰에 저장된 코인, 기록, 산 게임과 아이템을 모두 지워요</span>
          </span>
          <span className="settings-chevron">
            <ChevronRight size={20} />
          </span>
        </button>
      </section>

      <button type="button" className="ab-btn ab-btn--ghost ab-btn--block settings-home-button" onClick={onExit}>
        홈으로
      </button>

      {eraseOpen && <EraseDialog erase={erase} onClose={closeErase} onErased={onErased} onBusyChange={onErasing} />}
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
