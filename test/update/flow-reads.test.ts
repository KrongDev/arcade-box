import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Updater } from '../../src/platform/types.ts';
import { APPLIED_KEY, BUILTIN_KEY, RECORD_KEY, runStartup, type FlowDeps, type FlowState } from '../../src/update/flow.ts';
import { memoryStore } from '../helpers/memory-store.ts';

/**
 * 켤 때 지금 버전을 묻기 전의 읽기 다섯(지금 묶음, 받은 묶음들, 들어 있던 묶음의 버전, 갈아 끼운 묶음의 기록, 갱신 기록)은
 * 서로를 기다리지 않고 함께 시작한다 (느린 기기에서 하나씩 기다리면 약 1.5초가 걸렸다, shell 확인 1차 지적 3).
 * 결과를 쓰는 차례와 쓰기는 그대로다. 읽기 하나가 던지면 지금처럼 지금 묶음으로 열고 켜졌다고 알리지 않는다.
 */

const HEAD_KEYS = [BUILTIN_KEY, APPLIED_KEY, RECORD_KEY];

/** 읽기 다섯이 모두 시작돼야 그 가운데 하나라도 끝난다. 하나씩 기다리면 첫 읽기에서 멈춘다 */
function barrier() {
  const started: string[] = [];
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  const enter = async (name: string) => {
    started.push(name);
    if (started.length >= 5) open();
    await opened;
  };
  return { started, enter };
}

function deps(over: { updater: Updater; storage: ReturnType<typeof memoryStore> }): FlowDeps {
  return {
    updater: over.updater,
    storage: over.storage,
    fetchRelease: async () => ({ version: null, minSupportedShellApi: 2 }),
    publicKey: '',
    apiBase: 'http://localhost',
    native: '2.0.0',
    nativeBuild: '1',
    builtin: 100,
    now: () => 0,
    sleep: () => new Promise<void>(() => undefined),
    elapsed: () => 0,
  };
}

function updaterWith(over: Partial<Updater>, log: string[]): Updater {
  return {
    currentBundleId: async () => null,
    downloadedBundleIds: async () => [],
    download: async () => undefined,
    setNext: async () => undefined,
    reload: async () => undefined,
    ready: async () => void log.push('ready'),
    remove: async () => undefined,
    ...over,
  };
}

const within = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${ms}ms 안에 끝나지 않았다 (읽기가 서로를 기다린다)`)), ms))]);

test('읽기 다섯이 서로를 기다리지 않는다: 다섯이 모두 시작된 뒤에야 하나가 끝나도 흐름이 끝까지 간다', async () => {
  const gate = barrier();
  const storage = memoryStore();
  const getItem = storage.getItem.bind(storage);
  storage.getItem = async (key) => {
    if (HEAD_KEYS.includes(key) && gate.started.length < 5) await gate.enter(key);
    return getItem(key);
  };
  const log: string[] = [];
  const updater = updaterWith(
    {
      currentBundleId: async () => {
        await gate.enter('currentBundleId');
        return null;
      },
      downloadedBundleIds: async () => {
        await gate.enter('downloadedBundleIds');
        return [];
      },
    },
    log,
  );
  const states: FlowState[] = [];
  const result = await within(runStartup(deps({ updater, storage }), (s) => states.push(s)), 500);
  assert.equal(result, 'enter');
  assert.deepEqual([...gate.started].sort(), [...HEAD_KEYS, 'currentBundleId', 'downloadedBundleIds'].sort());
  assert.ok(log.includes('ready'));
});

for (const which of ['currentBundleId', 'downloadedBundleIds'] as const) {
  test(`${which}가 던지면 지금처럼 지금 묶음으로 열고(offline) 켜졌다고 알리지 않으며, 처리되지 않은 거부가 남지 않는다`, async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      const log: string[] = [];
      const updater = updaterWith({ [which]: async () => Promise.reject(new Error('부품 오류')) }, log);
      const states: FlowState[] = [];
      const result = await within(runStartup(deps({ updater, storage: memoryStore() }), (s) => states.push(s)), 500);
      assert.equal(result, 'enter');
      assert.equal(states.at(-1)?.phase, 'offline');
      assert.ok(!log.includes('ready'));
      // 거부가 처리되지 않았으면 다음 차례에 알려진다
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setTimeout(r, 10));
      assert.deepEqual(unhandled, []);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
}
