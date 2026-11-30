import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BIG_DATA_FILES, LEGACY, MAX_LINES } from './layers.ts';
import { oversizedFiles, readSources, SRC_DIR } from './scan.ts';

test('600줄을 넘는 소스 파일이 없다 (BIG_DATA_FILES와 LEGACY는 뺀다)', () => {
  const real = readSources(SRC_DIR);
  assert.ok(Object.keys(real).length > 20, '소스 파일을 읽지 못했다');
  assert.deepEqual(oversizedFiles(real, { max: MAX_LINES, allowed: BIG_DATA_FILES, legacy: LEGACY }), []);
});

test('BIG_DATA_FILES에 적은 파일은 모두 있고 까닭이 적혀 있다', () => {
  const real = readSources(SRC_DIR);
  for (const [path, why] of Object.entries(BIG_DATA_FILES)) {
    assert.ok(path in real, `${path}가 없다`);
    assert.ok(why.trim().length > 0, `${path}의 까닭이 비었다`);
  }
});

test('줄 수 검사 자체: 601줄 파일을 잡고, 600줄·예외·LEGACY 파일은 넘긴다 (가짜 파일 목록으로)', () => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `const a${i} = ${i};`).join('\n');
  const found = oversizedFiles(
    {
      'wallet/big.ts': lines(601),
      'wallet/ok.ts': lines(600),
      'ui/styles/big.css': lines(700),
      'games/pinball/art.ts': lines(900),
      'pinball/engine.ts': lines(1200),
    },
    { max: 600, allowed: { 'games/pinball/art.ts': '칸 그림 자료뿐이다' }, legacy: ['pinball'] },
  );
  assert.deepEqual(found, ['wallet/big.ts: 601줄', 'ui/styles/big.css: 700줄']);
});
