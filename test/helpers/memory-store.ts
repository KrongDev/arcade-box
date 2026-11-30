import type { KeyValueStore } from '../../src/platform/types.ts';

/**
 * 메모리 안의 키-값 저장소 (platform.storage·platform.secrets 자리). 쓴 것을 차례로 남겨서,
 * 어느 저장소에 무엇이 들어갔는지 테스트가 볼 수 있다. 읽기·쓰기를 일부러 실패하게 할 수도 있다.
 */
export function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const writes: Array<{ key: string; value: string | null }> = [];
  let readsFail = false;
  let writesFail = false;
  const store: KeyValueStore & {
    data: Map<string, string>;
    writes: typeof writes;
    failReads(v: boolean): void;
    failWrites(v: boolean): void;
    /** 저장된 값을 모두 이은 글 (비밀값이 들어 있지 않은지 볼 때) */
    dump(): string;
  } = {
    data,
    writes,
    async getItem(key) {
      if (readsFail) throw new Error('읽기 실패');
      return data.get(key) ?? null;
    },
    async setItem(key, value) {
      if (writesFail) throw new Error('쓰기 실패');
      writes.push({ key, value });
      data.set(key, value);
    },
    async removeItem(key) {
      if (writesFail) throw new Error('쓰기 실패');
      writes.push({ key, value: null });
      data.delete(key);
    },
    failReads: (v) => (readsFail = v),
    failWrites: (v) => (writesFail = v),
    dump: () => [...data.entries()].map(([k, v]) => `${k}=${v}`).join('\n') + '\n' + writes.map((w) => `${w.key}=${w.value}`).join('\n'),
  };
  return store;
}
