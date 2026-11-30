import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickKind } from '../../src/platform/pick.ts';

// Capacitor.getPlatform()이 주는 값으로 플랫폼 구현을 고른다: 폰이면 native, 그 밖은 브라우저
for (const [input, kind] of [
  ['android', 'android'],
  ['ios', 'ios'],
  ['web', 'web'],
  ['electron', 'web'],
  ['', 'web'],
] as const)
  test(`pickKind('${input}')는 ${kind}`, () => assert.equal(pickKind(input), kind));
