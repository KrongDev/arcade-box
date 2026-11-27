import { useCallback, useSyncExternalStore } from 'react';
import type { Store } from './store.ts';

/**
 * 저장소의 값(또는 그 일부)을 읽고, 바뀌면 다시 그린다.
 * select는 같은 상태에 늘 같은 값을 돌려줘야 한다 (새 객체를 만들면 끝없이 다시 그린다).
 */
export function useStore<T, S = T>(store: Store<T>, select?: (state: T) => S): S {
  const read = useCallback(() => (select ? select(store.get()) : (store.get() as unknown as S)), [store, select]);
  return useSyncExternalStore(store.subscribe, read, read);
}
