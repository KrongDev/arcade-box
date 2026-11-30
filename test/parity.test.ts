import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as breakout from '../src/games/breakout/rules.ts';
import { GAME_MODULES } from '../src/games/index.ts';
import { MINESWEEPER_ITEMS } from '../src/games/minesweeper/items.ts';
import { ATTENDANCE_COINS } from '../src/reward/index.ts';
import { COIN_VALUE, DIFFICULTIES } from '../src/games/minesweeper/board.ts';
import * as pinball from '../src/games/pinball/engine/index.ts';

/**
 * 앱과 서버가 같은 규칙을 쓰는지 — 서버가 정본이고, 값이 어긋나면 기록·코인이 거절된다.
 * 한쪽 값을 바꾸면 이 테스트가 다른 쪽도 바꾸라고 알려 준다.
 *
 * 서버 쪽 값은 처음 넣는 자료(`server/src/seed-data.ts`)다. 운영 DB의 값은 운영자가 명령줄로 바꿀 수 있으니,
 * 이 테스트가 지키는 것은 "새 DB에 처음 들어가는 값이 앱과 맞는다"까지다.
 * 서버에서 없어진 것은 견주지 않는다: 점수·단계 조건으로 게임 열기(v2는 코인으로 산다)가 그렇다.
 */

/** 이 테스트가 읽는 만큼의 모양 */
interface ServerSeed {
  games: Array<{ id: string }>;
  boards: Array<{
    id: string;
    gameId: string;
    ordering: string;
    minValue: number;
    maxValue: number;
    maxCoinsPerRun: number;
    requiresBoardId?: string | null;
    validator?: string;
    validatorParams?: unknown;
  }>;
  products: Array<{ id: string; kind: string; gameId?: string | null; slot?: string | null; access: string; prices: { COIN?: number; KRW?: number } }>;
}

// 경로를 값으로 넘겨 가져온다: 이 저장소 루트의 타입 검사가 서버 소스(와 서버만 설치하는 패키지의 타입)까지 따라가지 않게.
// 그래서 모양은 위에 적어 두고, 값이 맞는지는 아래 테스트가 본다
const seedModule: string = new URL('../server/src/seed-data.ts', import.meta.url).href;
const { SEED } = (await import(seedModule)) as { SEED: ServerSeed };

const board = (id: string) => {
  const found = SEED.boards.find((b) => b.id === id);
  assert.ok(found, `서버에 순위표 ${id}가 없다`);
  return found;
};

test('parity: 등록된 게임 목록이 서버 처음 자료와 같다', () => {
  assert.deepEqual(SEED.games.map((g) => g.id).sort(), GAME_MODULES.map((g) => g.id).sort());
  // 게임마다 게임 상품이 하나 있다 (이 상품을 가져야 그 게임을 한다)
  assert.deepEqual(
    SEED.products
      .filter((p) => p.kind === 'game')
      .map((p) => [p.id, p.gameId])
      .sort(),
    GAME_MODULES.map((g) => [`game.${g.id}`, g.id]).sort(),
  );
});

test('parity: 등록된 게임의 순위표 ID 집합이 서버 처음 자료와 같다', () => {
  const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
  const client = GAME_MODULES.flatMap((g) => g.boards.map((b) => ({ id: b.id, gameId: g.id }))).sort(byId);
  const server = SEED.boards.map((b) => ({ id: b.id, gameId: b.gameId })).sort(byId);
  assert.deepEqual(server, client);
});

test('parity: 게임이 한 판에 줄 수 있는 코인 상한이 서버의 판당 상한과 같다 (핀볼 400, 벽돌깨기 400) — 점수 상한도', () => {
  assert.equal(board('pinball').maxCoinsPerRun, pinball.MAX_COINS_PER_RUN);
  assert.equal(board('breakout').maxCoinsPerRun, breakout.MAX_COINS_PER_RUN);
  // 점수는 클수록 좋고 0부터 상한까지다
  assert.deepEqual([board('pinball').ordering, board('pinball').minValue, board('pinball').maxValue], ['higher', 0, pinball.MAX_SCORE]);
  assert.deepEqual([board('breakout').ordering, board('breakout').minValue, board('breakout').maxValue], ['higher', 0, breakout.MAX_SCORE]);
});

test('지뢰찾기 판 크기·기준 시간·단계 순서가 같다', () => {
  for (const d of DIFFICULTIES) {
    const b = board(`minesweeper.${d.id}`);
    assert.equal(b.validator, 'minesweeper', d.id);
    assert.deepEqual(b.validatorParams, { safe: d.cols * d.rows - d.mines, mines: d.mines, par: d.par }, d.id);
    assert.equal(b.requiresBoardId ?? null, d.requires ? `minesweeper.${d.requires}` : null, d.id);
  }
});

test('parity: 지뢰찾기의 한 판 코인 상한이 가장 좋은 아이템 능력으로 벌 수 있는 코인까지 받아 준다 (69·131·220)', () => {
  // (숨은 동전 + 맵의 가장 큰 덤) × 동전 값 × (1 + 발판의 가장 큰 덤) + 깬 보너스
  const bestCoinValue = Math.max(...MINESWEEPER_ITEMS.map((i) => i.ability?.coinValue ?? 0));
  const extra = MINESWEEPER_ITEMS.map((i) => i.ability?.extraCoins ?? [0, 0, 0]);
  DIFFICULTIES.forEach((d, k) => {
    const bestExtra = Math.max(...extra.map((e) => e[k]));
    const most = Math.ceil((d.coins + bestExtra) * COIN_VALUE * (1 + bestCoinValue)) + d.clearBonus;
    assert.equal(board(`minesweeper.${d.id}`).maxCoinsPerRun, most, d.id);
  });
  // 지금 값 (한쪽만 바뀌면 위의 셈이 잡지만, 둘이 함께 바뀐 것도 보이게 적어 둔다)
  assert.deepEqual(DIFFICULTIES.map((d) => board(`minesweeper.${d.id}`).maxCoinsPerRun), [69, 131, 220]);
  assert.deepEqual([board('pinball').maxCoinsPerRun, board('breakout').maxCoinsPerRun], [400, 400]);
});

test('parity: 게임 모듈의 아이템 ID가 모두 서버 처음 자료의 상품 ID다 — 아이템 ID·게임·자리가 같다 (게임 모듈의 아이템 = 서버 처음 자료의 아이템 상품)', () => {
  const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
  const client = GAME_MODULES.flatMap((g) => g.items.map((i) => ({ id: i.id, gameId: g.id, slot: i.slot }))).sort(byId);
  const server = SEED.products
    .filter((p) => p.kind === 'item')
    .map((p) => ({ id: p.id, gameId: p.gameId, slot: p.slot }))
    .sort(byId);
  assert.deepEqual(server, client);
});

test('자리의 기본 아이템은 서버에서 누구나 가진 상품이고, 나머지 아이템은 누구나 가진 것이 아니다 (가격은 서버 목록이 정한다)', () => {
  const everyone = new Set(SEED.products.filter((p) => p.kind === 'item' && p.access === 'everyone').map((p) => p.id));
  const defaults = new Set(GAME_MODULES.flatMap((g) => g.slots.map((s) => s.defaultItemId)));
  assert.deepEqual([...everyone].sort(), [...defaults].sort());
  // 누구나 가진 것이 아닌 아이템은 코인이나 현금 가격이 있다 (가격 없는 상품은 서버가 팔지 않는다)
  for (const p of SEED.products.filter((p) => p.kind === 'item' && p.access !== 'everyone')) {
    assert.ok(p.prices.COIN !== undefined || p.prices.KRW !== undefined, p.id);
  }
});

test('parity: 메인 화면의 출석 안내 글(코인 N개)이 서버의 처음 설정값 attendance_coins와 같다', async () => {
  const adminModule: string = new URL('../server/src/admin/service.ts', import.meta.url).href;
  const { CONFIG_DEFAULTS } = (await import(adminModule)) as { CONFIG_DEFAULTS: { attendance_coins: number } };
  assert.equal(ATTENDANCE_COINS, CONFIG_DEFAULTS.attendance_coins);
});
