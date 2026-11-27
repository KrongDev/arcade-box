import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GAME_MODULES } from '../../src/games/index.ts';

/**
 * 게임 모듈의 약속 (스펙 5.5) — 등록된 게임마다 지켜야 하는 것.
 * 새 게임을 더하면 이 테스트가 그 게임도 함께 본다.
 */

const ID = /^[a-z][a-z0-9-]{1,31}$/;

test('등록된 게임이 있다', () => {
  assert.ok(GAME_MODULES.length > 0);
});

test('등록된 모든 게임: id가 ^[a-z][a-z0-9-]{1,31}$이고 서로 다르다', () => {
  for (const g of GAME_MODULES) assert.match(g.id, ID, g.id);
  assert.equal(new Set(GAME_MODULES.map((g) => g.id)).size, GAME_MODULES.length);
});

test('등록된 모든 게임: 이름·설명이 있고 아이콘은 16×16 칸 지도다', () => {
  for (const g of GAME_MODULES) {
    assert.ok(g.name.trim().length > 0, g.id);
    assert.ok(g.description.trim().length > 0, g.id);
    assert.equal(g.icon.length, 16, g.id);
    for (const row of g.icon) assert.equal(row.length, 16, `${g.id}: ${row}`);
  }
});

test('등록된 모든 게임: 순위표가 하나 이상이고 순위표 ID가 서로 다르다', () => {
  const all = GAME_MODULES.flatMap((g) => g.boards.map((b) => b.id));
  for (const g of GAME_MODULES) {
    assert.ok(g.boards.length > 0, g.id);
    for (const b of g.boards) assert.ok(b.label.trim().length > 0, b.id);
  }
  assert.equal(new Set(all).size, all.length);
});

test('등록된 모든 게임: 자리마다 defaultItemId가 그 자리의 아이템이다', () => {
  for (const g of GAME_MODULES) {
    assert.ok(g.slots.length > 0, g.id);
    for (const s of g.slots) {
      const item = g.items.find((i) => i.id === s.defaultItemId);
      assert.ok(item, `${g.id}.${s.id}: ${s.defaultItemId}가 없다`);
      assert.equal(item.slot, s.id, s.defaultItemId);
    }
  }
});

test('등록된 모든 게임: 아이템 ID가 서로 다르고 slot이 그 게임의 자리다', () => {
  const all = GAME_MODULES.flatMap((g) => g.items.map((i) => i.id));
  assert.equal(new Set(all).size, all.length);
  for (const g of GAME_MODULES) {
    const slots = new Set(g.slots.map((s) => s.id));
    for (const i of g.items) {
      assert.ok(slots.has(i.slot), `${i.id}: ${i.slot}`);
      assert.ok(i.name.trim().length > 0, i.id);
    }
  }
});

test('등록된 모든 게임: art()는 66×42이고 preview()는 빈 그림이 아니다', () => {
  for (const g of GAME_MODULES) {
    const art = g.art();
    assert.deepEqual([art.w, art.h], [66, 42], g.id);
    assert.ok(art.paths.length > 0, g.id);
    for (const i of g.items) {
      const p = i.preview();
      assert.ok(p.w > 0 && p.h > 0 && p.paths.length > 0, i.id);
      // 같은 아이템은 같은 그림을 다시 계산하지 않는다
      assert.equal(i.preview(), p, i.id);
    }
  }
});

test('등록된 모든 게임: 화면은 열 때 읽는다 (load가 함수다)', () => {
  for (const g of GAME_MODULES) assert.equal(typeof g.load, 'function', g.id);
});
