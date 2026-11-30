/**
 * 작은 저장소 — 값 하나를 들고, 바뀌면 구독자에게 알린다. React를 모른다(node --test로 확인한다).
 * 화면은 useStore(ui/useStore.ts)로 읽는다.
 */
export interface Store<T> {
  get(): T;
  /** 다음 값, 또는 지금 값을 받아 다음 값을 만드는 함수. 같은 값(Object.is)이면 알리지 않는다 */
  set(next: T | ((prev: T) => T)): void;
  /** 바뀔 때마다 부른다. 구독을 끊는 함수를 돌려준다 */
  subscribe(listener: () => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      const resolved = typeof next === 'function' ? (next as (prev: T) => T)(value) : next;
      if (Object.is(resolved, value)) return;
      value = resolved;
      // 알리는 도중에 끊긴 구독자는 건너뛰고, 도중에 더한 구독자는 이번에는 부르지 않는다
      for (const listener of [...listeners]) if (listeners.has(listener)) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
