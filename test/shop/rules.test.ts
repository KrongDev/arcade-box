import assert from 'node:assert/strict';
import { test } from 'node:test';
import { purchasePreview, tierOf } from '../../src/shop/index.ts';

/** 살지 묻는 창의 셈 (시안 ②③): 지금 코인 − 가격 = 남는 코인, 모자라면 모자란 코인 */

test('purchasePreview(4250, 3000) → { ok: true, after: 1250 }', () => {
  assert.deepEqual(purchasePreview(4250, 3000), { ok: true, after: 1250 });
});

test('purchasePreview(1250, 3000) → { ok: false, shortBy: 1750 }', () => {
  assert.deepEqual(purchasePreview(1250, 3000), { ok: false, shortBy: 1750 });
});

test('purchasePreview(3000, 3000) → { ok: true, after: 0 }', () => {
  assert.deepEqual(purchasePreview(3000, 3000), { ok: true, after: 0 });
});

test('tierOf: 누구나 가진 것은 기본, 코인 2,000 미만은 고급, 그 이상은 희귀, 가격 없이 가진 것(지급받은 유료 아이템)은 전설', () => {
  assert.equal(tierOf({ everyone: true, price: null }), 'basic');
  assert.equal(tierOf({ everyone: false, price: 1500 }), 'rare');
  assert.equal(tierOf({ everyone: false, price: 2000 }), 'epic');
  assert.equal(tierOf({ everyone: false, price: null }), 'legend');
});
