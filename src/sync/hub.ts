/**
 * 알림 하나를 여러 곳에 나눠 주는 작은 틀. sync는 도메인을 모르므로, 도메인이 여기에 자기 저장소를 등록한다 (스펙 5.5).
 * 등록한 쪽이 던져도 다른 쪽은 계속 받는다 (한 도메인의 실수가 대기열이나 다른 도메인의 반영을 막지 않게).
 * 던진 오류는 onListenerError로 등록한 곳에 알린다: 앱이 개발 빌드에서 로그로 남긴다 (바깥으로 보내지 않는다).
 */
export interface Hub<A extends unknown[]> {
  on(listener: (...args: A) => void): () => void;
  emit(...args: A): void;
}

const errorHandlers = new Set<(error: unknown) => void>();

/** 알림을 받는 쪽이 던진 오류를 받는다. 끊는 함수를 돌려준다 */
export function onListenerError(handler: (error: unknown) => void): () => void {
  errorHandlers.add(handler);
  return () => {
    errorHandlers.delete(handler);
  };
}

function report(error: unknown): void {
  for (const handler of [...errorHandlers]) {
    try {
      handler(error);
    } catch {
      // 오류를 알리는 쪽의 실수는 더 알리지 않는다
    }
  }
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
        } catch (error) {
          report(error);
        }
      }
    },
  };
}
