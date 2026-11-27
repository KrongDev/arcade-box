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
