/**
 * 알림 하나를 여러 곳에 나눠 주는 작은 틀. sync는 도메인을 모르므로, 도메인이 여기에 자기 저장소를 등록한다 (스펙 5.5).
 * 등록한 쪽이 던져도 다른 쪽은 계속 받는다.
 */
export interface Hub<A extends unknown[]> {
  on(listener: (...args: A) => void): () => void;
  emit(...args: A): void;
}

export function createHub<A extends unknown[]>(): Hub<A> {
  const listeners = new Set<(...args: A) => void>();
  return {
    on(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(...args) {
      for (const listener of [...listeners]) {
        try {
          listener(...args);
        } catch {
          // 한 도메인의 실수가 다른 도메인의 반영을 막지 않게 한다
        }
      }
    },
  };
}
