import { onMe } from '../sync/index.ts';
import { createStore, type Store } from '../ui/store.ts';

/**
 * 효과음·진동 설정 (표 K3). 서버에 저장된 값이 내 상태로 온다 (못 보낸 변경은 sync가 얹어서 준다).
 * 바꾸기(updateSettings: 바로 반영하고 대기열에 넣기)는 설정 화면과 함께 Task 13에서 더한다.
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
