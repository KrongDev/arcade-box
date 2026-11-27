import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMe, emitLocalReset } from '../../src/sync/index.ts';
import { bindSettings, settingsStore } from '../../src/settings/index.ts';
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
