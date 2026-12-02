import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkNotice } from '../../src/account/notice.ts';

/**
 * 로그인 결과마다 설정의 계정 묶음에 보여 주는 글 (스펙 5.6). 사용자가 창을 닫은 것은 조용하고,
 * 로그인 창이 그 밖의 까닭으로 실패한 것(설정 오류가 취소로 온 것 포함)은 짧은 안내 글이 나온다.
 */

test('로그인 창을 사용자가 닫았거나(canceled) 연결·이어 하기가 됐으면 글이 없다', () => {
  for (const provider of ['google', 'kakao'] as const) {
    for (const kind of ['canceled', 'linked', 'continued'] as const) assert.equal(linkNotice(kind, provider), null, kind);
  }
});

test('로그인 창이 사용자가 닫지 않았는데 실패하면(googleFailed) 안내 글이 나온다', () => {
  assert.equal(linkNotice('googleFailed', 'google'), 'Google 로그인을 하지 못했어요. 잠시 뒤 다시 해 주세요.');
  assert.equal(linkNotice('kakaoFailed', 'kakao'), '카카오 로그인을 하지 못했어요. 잠시 뒤 다시 해 주세요.');
});

test('그 밖의 실패에도 저마다 글이 있다 (아무 말 없이 버튼으로 돌아가지 않는다)', () => {
  for (const kind of ['offline', 'elsewhere', 'unavailable', 'noAccount', 'error', 'slow', 'restart', 'googleFailed'] as const) {
    assert.ok((linkNotice(kind, 'google') ?? '').length > 0, kind);
  }
  for (const kind of ['offline', 'elsewhere', 'unavailable', 'error', 'slow', 'restart', 'kakaoFailed', 'off'] as const) {
    const text = linkNotice(kind, 'kakao') ?? '';
    assert.ok(text.length > 0, kind);
    assert.ok(!text.includes('Google'), `카카오로 로그인할 때 Google을 말하지 않는다: ${kind}`);
  }
});
