import { onLocalReset, onMe } from '../sync/index.ts';
import { createStore, type Store } from '../ui/store.ts';

/** 설정 화면에 보여 줄 계정: 서버의 사용자 ID(문의할 때 알려 주는 값)와 로그인 수단 (스펙 5.6) */
export interface AccountState {
  userId: string | null;
  providers: string[];
}

const INITIAL: AccountState = { userId: null, providers: [] };

export const accountStore: Store<AccountState> = createStore<AccountState>(INITIAL);

export function bindAccount(): () => void {
  const offs = [onMe((me) => accountStore.set({ userId: me.userId, providers: me.providers })), onLocalReset(() => accountStore.set(INITIAL))];
  return () => {
    for (const off of offs) off();
  };
}

/** 계정 수단(구글, 카카오, 애플)이 붙어 있는지. 손님뿐이면 거짓 (로그아웃은 계정이 연결된 사람만 보인다) */
export function isLinked(state: AccountState): boolean {
  return state.providers.some((p) => p === 'google' || p === 'kakao' || p === 'apple');
}
