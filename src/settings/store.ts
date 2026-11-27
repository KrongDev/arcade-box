import { onMe, type QueueOp } from '../sync/index.ts';
import { createStore, type Store } from '../ui/store.ts';

/**
 * 효과음·진동 설정 (표 K3). 서버에 저장된 값이 내 상태로 온다 (못 보낸 변경은 sync가 얹어서 준다).
 * 바꾸기(updateSettings)는 바로 반영하고 대기열에 넣어 서버에도 보낸다. 소리 엔진과 진동은 이 저장소를 구독해 그 자리에서 따른다.
 * 계정이 바뀌어도 이 기기의 값은 그대로 두고, 새 계정의 내 상태가 오면 그 값으로 바뀐다.
 */
export interface SettingsState {
  sound: boolean;
  haptic: boolean;
}

export const settingsStore: Store<SettingsState> = createStore<SettingsState>({ sound: true, haptic: true });

export function bindSettings(): () => void {
  return onMe((me) => settingsStore.set((s) => (s.sound === me.settings.sound && s.haptic === me.settings.haptic ? s : { ...me.settings })));
}

/**
 * 설정을 바꾼다 (표 K3): 저장소를 바로 바꾸고(끄면 그 자리에서 꺼진다) 대기열에 넣어 서버에도 보낸다.
 * 바뀐 것이 없으면 아무것도 하지 않는다. 켤 때 한 번 들려주는 것은 화면이 한다.
 */
export function updateSettings(patch: Partial<SettingsState>, deps: { enqueue(op: QueueOp): void }): void {
  const now = settingsStore.get();
  const changed: Partial<SettingsState> = {};
  if (patch.sound !== undefined && patch.sound !== now.sound) changed.sound = patch.sound;
  if (patch.haptic !== undefined && patch.haptic !== now.haptic) changed.haptic = patch.haptic;
  if (Object.keys(changed).length === 0) return;
  settingsStore.set({ ...now, ...changed });
  deps.enqueue({ kind: 'settings', patch: changed });
}
