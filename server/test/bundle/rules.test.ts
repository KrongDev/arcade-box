import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundleRelPath, manifestText } from '../../src/bundle/index.ts';
import { keysMatch, parseBundleFile, parseFailed } from '../../src/bundle/rules.ts';

test('manifestText는 arcade-box-bundle, app, 버전, sha256, 크기, min_shell_api를 한 줄씩 적고 끝에 줄바꿈을 둔다', () => {
  assert.equal(
    manifestText({ version: 26112701, sha256: 'ab'.repeat(32), sizeBytes: 1234, minShellApi: 2 }),
    `arcade-box-bundle\napp\n26112701\n${'ab'.repeat(32)}\n1234\n2\n`,
  );
});

test('묶음 파일은 bundles/app/<버전>.zip에 놓인다', () => {
  assert.equal(bundleRelPath(26112701), 'bundles/app/26112701.zip');
});

test('내려받기 주소의 파일 이름: 0 없이 시작하는 자연수와 .zip만 받는다', () => {
  assert.equal(parseBundleFile('1.zip'), 1);
  assert.equal(parseBundleFile('26112701.zip'), 26112701);
  assert.equal(parseBundleFile('2147483647.zip'), 2147483647);
  for (const bad of ['../1.zip', '01.zip', '1.zip.zip', 'abc.zip', '1', '1.tar', '0.zip', '-1.zip', '1.5.zip', '2147483648.zip', '99999999999.zip', '1.ZIP', ' 1.zip', '', '1e3.zip']) {
    assert.equal(parseBundleFile(bad), null, JSON.stringify(bad));
  }
});

test('?failed=의 값: 모양이 맞는 버전만 숫자로 주고 그 밖은 null', () => {
  assert.equal(parseFailed('26112701'), 26112701);
  assert.equal(parseFailed('2147483647'), 2147483647);
  for (const bad of [null, '', '0', '-1', '1.5', 'abc', '99999999999', '9999999999', '2147483648', '01', ' 1', '1e3']) {
    assert.equal(parseFailed(bad), null, JSON.stringify(bad));
  }
});

test('열쇠 비교: 같은 글만 맞고, 없거나 길이가 달라도 던지지 않는다', () => {
  assert.equal(keysMatch('abc-key', 'abc-key'), true);
  assert.equal(keysMatch('abc-key', 'abc-kez'), false);
  assert.equal(keysMatch('abc-key', 'abc'), false);
  assert.equal(keysMatch('abc-key', ''), false);
  assert.equal(keysMatch('abc-key', null), false);
  assert.equal(keysMatch('abc-key', 'abc-key'.repeat(1000)), false);
});
