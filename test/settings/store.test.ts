import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMe, emitLocalReset, type QueueOp } from '../../src/sync/index.ts';
import { bindSettings, settingsStore, updateSettings } from '../../src/settings/index.ts';
import { sampleMe } from '../helpers/sample-me.ts';

test('설정은 내 상태에서 온다. 처음에는 둘 다 켜져 있다', (t) => {
  const off = bindSettings();
  t.after(off);
  assert.deepEqual(settingsStore.get(), { sound: true, haptic: true });
  applyMe(sampleMe({ settings: { sound: false, haptic: true } }));
  assert.deepEqual(settingsStore.get(), { sound: false, haptic: true });
  // 계정이 바뀌어도 이 기기의 소리·진동 설정은 그대로 둔다 (새 계정의 내 상태가 오면 그 값으로 바뀐다)
  emitLocalReset();
  assert.deepEqual(settingsStore.get(), { sound: false, haptic: true });
});

test('updateSettings({ sound: false }): 바로 꺼지고 대기열에 settings 하나가 들어간다', (t) => {
  const off = bindSettings();
  t.after(off);
  settingsStore.set({ sound: true, haptic: true });
  const seen: Array<{ sound: boolean; haptic: boolean }> = [];
  t.after(settingsStore.subscribe(() => seen.push(settingsStore.get())));
  const ops: QueueOp[] = [];
  updateSettings({ sound: false }, { enqueue: (op) => ops.push(op) });
  // 저장소를 바로 바꾼다 (소리 엔진은 이 알림을 받아 그 자리에서 끈다)
  assert.deepEqual(seen, [{ sound: false, haptic: true }]);
  assert.deepEqual(ops, [{ kind: 'settings', patch: { sound: false } }]);
  // 같은 값이면 아무것도 하지 않는다
  updateSettings({ sound: false }, { enqueue: (op) => ops.push(op) });
  assert.equal(ops.length, 1);
});
