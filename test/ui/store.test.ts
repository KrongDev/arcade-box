import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../../src/ui/store.ts';

test('createStore: set은 구독자를 한 번 부르고, 같은 값이면 부르지 않는다. 구독을 끊으면 더 부르지 않는다', () => {
  const store = createStore({ coins: 0 });
  let calls = 0;
  const off = store.subscribe(() => calls++);

  const next = { coins: 5 };
  store.set(next);
  assert.equal(calls, 1);
  assert.equal(store.get(), next);

  store.set(next); // 같은 값
  assert.equal(calls, 1);

  off();
  store.set({ coins: 9 });
  assert.equal(calls, 1);
  assert.deepEqual(store.get(), { coins: 9 });
});

test('createStore: set에 함수를 주면 지금 값을 받아 다음 값을 만든다', () => {
  const store = createStore(1);
  store.set((prev) => prev + 2);
  assert.equal(store.get(), 3);
  // 함수가 같은 값을 돌려주면 구독자를 부르지 않는다
  let calls = 0;
  store.subscribe(() => calls++);
  store.set((prev) => prev);
  assert.equal(calls, 0);
});

test('createStore: 구독자 둘이 모두 불리고, 하나를 끊어도 다른 하나는 남는다', () => {
  const store = createStore('a');
  const seen: string[] = [];
  const offA = store.subscribe(() => seen.push(`A:${store.get()}`));
  store.subscribe(() => seen.push(`B:${store.get()}`));
  store.set('b');
  offA();
  store.set('c');
  assert.deepEqual(seen, ['A:b', 'B:b', 'B:c']);
});
