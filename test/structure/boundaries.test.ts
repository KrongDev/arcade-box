import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAYERS, LEGACY } from './layers.ts';
import { findViolations, importsOf, readSources, SRC_DIR, type Rule } from './scan.ts';

/**
 * 기대는 방향 (스펙 5.5). src의 import를 훑어 layers.ts의 약속을 어긴 곳을 찾는다.
 */

const real = readSources(SRC_DIR);
const realViolations = findViolations(real, LAYERS, LEGACY);
const show = (rule: Rule) => realViolations.filter((v) => v.rule === rule).map((v) => `${v.from} → ${v.to}`);

test('기대는 방향: LAYERS에 없는 방향의 import가 없다 (LEGACY 폴더는 뺀다)', () => {
  assert.deepEqual(show('direction'), []);
  assert.deepEqual(show('contract'), []);
  assert.deepEqual(show('registry'), []);
});

test('게임 폴더는 다른 게임 폴더를 가져오지 않는다', () => {
  assert.deepEqual(show('game'), []);
});

test('도메인은 다른 도메인의 index.ts만 가져온다', () => {
  assert.deepEqual(show('internal'), []);
});

test('src의 폴더는 LAYERS나 LEGACY에 있는 것뿐이다', () => {
  assert.deepEqual(show('unknown'), []);
});

test('구조: LEGACY가 비어 있고 src/game, src/pages, src/components가 없다', () => {
  assert.deepEqual(LEGACY, []);
  for (const dir of ['game', 'pages', 'components', 'styles', 'assets', 'arcade']) {
    assert.ok(!Object.keys(real).some((p) => p.startsWith(`${dir}/`)), `src/${dir}/가 남아 있다`);
  }
});

test('LEGACY의 폴더는 src에 실제로 남아 있다 (옮겨서 비면 LEGACY에서 뺀다)', () => {
  for (const dir of LEGACY) assert.ok(Object.keys(real).some((p) => p.startsWith(`${dir}/`)), `src/${dir}/가 없는데 LEGACY에 있다`);
});

test('검사기가 진짜 src를 읽고 있다', () => {
  // 아무것도 못 읽어서 통과하는 일이 없게, 있어야 하는 파일과 import가 보이는지 본다
  assert.ok('platform/index.ts' in real);
  assert.ok('ui/haptic.ts' in real);
  assert.ok(importsOf(real['ui/haptic.ts']).some((i) => i.spec === '../platform'));
  assert.ok('game-kit/dialogs/ScoreResultDialog.tsx' in real);
  assert.ok(importsOf(real['game-kit/dialogs/ScoreResultDialog.tsx']).some((i) => i.spec.startsWith('../../ui/')));
});

test('구조 검사 자체: src/games/a/x.ts가 src/games/b/y.ts를 가져오면 잡아낸다 (가짜 파일 목록으로)', () => {
  const check = (sources: Record<string, string>) => findViolations(sources, LAYERS, LEGACY).map((v) => `${v.rule}: ${v.from} → ${v.to}`);

  // 지켜진 예
  assert.deepEqual(
    check({
      'main.tsx': `import { App } from './app/App.tsx';\nimport './ui/styles/base.css';`,
      'app/App.tsx': `import { GAMES } from '../games/index.ts';\nimport { HomeScreen } from '../home/HomeScreen.tsx';\nimport { wallet } from '../wallet/index.ts';`,
      'games/index.ts': `import { breakout } from './breakout/module.ts';`,
      'games/breakout/module.ts': `import type { GameModule } from '../contract.ts';\nimport { useCanvasLoop } from '../../game-kit/canvas/useCanvasLoop.ts';\nimport { Raster } from '../../ui/pixel/pixelRaster.ts';\nimport { stages } from './stages.ts';\nimport { useState } from 'react';`,
      'shop/rules.ts': `import { balance } from '../wallet/index.ts';\nimport type { GameModule } from '../games/contract.ts';\nimport { createStore } from '../ui/store.ts';\nimport { platform } from '../platform';`,
      'home/HomeScreen.tsx': `import { attendance } from '../reward';\nimport { PixelPicture } from '../ui/pixel/PixelPicture.tsx';`,
      'sync/queue.ts': `import { call } from '../api/index.ts';`,
      'ui/haptic.ts': `import { platform } from '../platform';`,
      'game-kit/useRunOnce.ts': `import type { GameHost } from '../games/contract.ts';\nimport { useRef } from 'react';`,
      'game-kit/dialogs/ScoreResultDialog.tsx': `import { type RunOutcome } from '../../games/contract.ts';`,
    }),
    [],
  );

  // 1. 게임끼리
  assert.deepEqual(check({ 'games/a/x.ts': `import { y } from '../b/y.ts';` }), ['game: games/a/x.ts → games/b/y.ts']);
  assert.deepEqual(check({ 'games/a/x.ts': `import { GAMES } from '../index.ts';` }), ['registry: games/a/x.ts → games/index.ts']);
  // 2. 게임이 도메인이나 플랫폼을
  assert.deepEqual(check({ 'games/a/x.ts': `import { wallet } from '../../wallet/index.ts';` }), ['direction: games/a/x.ts → wallet/index.ts']);
  assert.deepEqual(check({ 'games/a/x.ts': `import { platform } from '../../platform';` }), ['direction: games/a/x.ts → platform/index']);
  // 3. 아래 단이 위 단을
  assert.deepEqual(check({ 'ui/x.ts': `import { y } from '../game-kit/y.ts';` }), ['direction: ui/x.ts → game-kit/y.ts']);
  assert.deepEqual(check({ 'platform/x.ts': `import { y } from '../ui/store.ts';` }), ['direction: platform/x.ts → ui/store.ts']);
  assert.deepEqual(check({ 'sync/queue.ts': `import { w } from '../wallet/index.ts';` }), ['direction: sync/queue.ts → wallet/index.ts']);
  assert.deepEqual(check({ 'wallet/store.ts': `import { s } from '../shop/index.ts';` }), ['direction: wallet/store.ts → shop/index.ts']);
  assert.deepEqual(check({ 'catalog/rules.ts': `import { e } from '../entitlement/index.ts';` }), ['direction: catalog/rules.ts → entitlement/index.ts']);
  assert.deepEqual(check({ 'wallet/store.ts': `import { H } from '../home/HomeScreen.tsx';` }), ['direction: wallet/store.ts → home/HomeScreen.tsx']);
  assert.deepEqual(check({ 'home/x.tsx': `import { flush } from '../sync/index.ts';` }), ['direction: home/x.tsx → sync/index.ts']);
  // home은 종료 확인 창과 뒤로 버튼에 platform을 쓴다 (index로만)
  assert.deepEqual(check({ 'home/x.tsx': `import { platform } from '../platform';` }), []);
  // 4. 도메인의 속 파일
  assert.deepEqual(check({ 'shop/rules.ts': `import { s } from '../wallet/store.ts';` }), ['internal: shop/rules.ts → wallet/store.ts']);
  // 도메인의 화면(폴더 바로 아래의 대문자로 시작하는 .tsx)은 index.ts를 거치지 않고 가져온다:
  // index.ts는 node --test가 읽어서 React·CSS를 실을 수 없다 (스펙 5.5의 "app → home, settings, 도메인의 화면")
  const screens = { 'wallet/CoinStrip.tsx': `export function CoinStrip() {}`, 'wallet/store.ts': `export const s = 1;`, 'wallet/parts/Row.tsx': `export const R = 1;`, 'wallet/coinStrip.tsx': `export const c = 1;` };
  assert.deepEqual(check({ ...screens, 'home/HomeScreen.tsx': `import { CoinStrip } from '../wallet/CoinStrip.tsx';` }), []);
  assert.deepEqual(check({ ...screens, 'home/HomeScreen.tsx': `import { CoinStrip } from '../wallet/CoinStrip';` }), []);
  assert.deepEqual(check({ ...screens, 'home/HomeScreen.tsx': `import { R } from '../wallet/parts/Row.tsx';` }), ['internal: home/HomeScreen.tsx → wallet/parts/Row.tsx']);
  assert.deepEqual(check({ ...screens, 'home/HomeScreen.tsx': `import { c } from '../wallet/coinStrip.tsx';` }), ['internal: home/HomeScreen.tsx → wallet/coinStrip.tsx']);
  // 그 예외는 화면을 놓는 쪽(app, home, 다른 도메인의 화면)만 쓴다: 규칙·저장소 파일이 화면 파일을 거쳐 속을 가져가지 않게
  assert.deepEqual(check({ ...screens, 'app/App.tsx': `import { CoinStrip } from '../wallet/CoinStrip.tsx';` }), []);
  assert.deepEqual(check({ ...screens, 'shop/ShopScreen.tsx': `import { CoinStrip } from '../wallet/CoinStrip.tsx';` }), []);
  assert.deepEqual(check({ ...screens, 'shop/rules.ts': `import { CoinStrip } from '../wallet/CoinStrip.tsx';` }), ['internal: shop/rules.ts → wallet/CoinStrip.tsx']);
  assert.deepEqual(check({ ...screens, 'shop/parts/Row.tsx': `import { CoinStrip } from '../../wallet/CoinStrip.tsx';` }), ['internal: shop/parts/Row.tsx → wallet/CoinStrip.tsx']);
  // 화면이어도 방향은 지킨다
  assert.deepEqual(check({ ...screens, 'catalog/Picker.tsx': `import { CoinStrip } from '../wallet/CoinStrip.tsx';` }), ['direction: catalog/Picker.tsx → wallet/CoinStrip.tsx']);
  assert.deepEqual(check({ 'app/App.tsx': `import { s } from '../sync/queue.ts';` }), ['internal: app/App.tsx → sync/queue.ts']);
  // 속 파일을 거꾸로 가져오면 둘 다 걸린다
  assert.deepEqual(check({ 'wallet/x.ts': `import { r } from '../shop/rules.ts';` }), ['internal: wallet/x.ts → shop/rules.ts', 'direction: wallet/x.ts → shop/rules.ts']);
  // 5. 약속(contract.ts)과 등록 목록(index.ts)
  assert.deepEqual(check({ 'shop/x.ts': `import { G } from '../games/contract.ts';` }), ['contract: shop/x.ts → games/contract.ts']);
  assert.deepEqual(check({ 'ui/x.ts': `import type { G } from '../games/contract.ts';` }), ['contract: ui/x.ts → games/contract.ts']);
  assert.deepEqual(check({ 'platform/x.ts': `import type { G } from '../games/contract.ts';` }), ['contract: platform/x.ts → games/contract.ts']);
  // game-kit은 약속을 타입으로만 가져온다 (useRunOnce와 결과 창)
  assert.deepEqual(check({ 'game-kit/x.ts': `import { G } from '../games/contract.ts';` }), ['contract: game-kit/x.ts → games/contract.ts']);
  assert.deepEqual(check({ 'shop/x.ts': `import { GAMES } from '../games/index.ts';` }), ['registry: shop/x.ts → games/index.ts']);
  assert.deepEqual(check({ 'home/x.ts': `import { GAMES } from '../games';` }), ['registry: home/x.ts → games/index']);
  assert.deepEqual(check({ 'shop/x.ts': `import { pinball } from '../games/pinball/module.ts';` }), ['direction: shop/x.ts → games/pinball/module.ts']);
  // 6. import를 적는 여러 모양
  const forms = [
    `import type { Y } from '../b/y.ts';`,
    `import {\n  y,\n  type Y,\n} from "../b/y.ts";`,
    `export * from '../b/y.ts';`,
    `import '../b/y.ts';`,
    `const m = await import('../b/y.ts');`,
    `import { y } from './../b/y.ts';`,
  ];
  for (const form of forms) assert.deepEqual(check({ 'games/a/x.ts': form }), ['game: games/a/x.ts → games/b/y.ts'], form);
  // 7. src 바로 아래 파일(main.tsx, App.tsx)은 맨 위 단이라 아래 단이 가져오지 않는다
  assert.deepEqual(check({ 'ui/z.ts': `import App from '../App';` }), ['direction: ui/z.ts → App']);
  assert.deepEqual(check({ 'platform/z.ts': `import '../main.tsx';` }), ['direction: platform/z.ts → main.tsx']);
  assert.deepEqual(check({ 'wallet/z.ts': `export { x } from '../main.tsx';` }), ['direction: wallet/z.ts → main.tsx']);
  // 8. CSS의 @import url(…) (따옴표가 있든 없든)
  assert.deepEqual(check({ 'ui/styles/x.css': `@import url('../../game-kit/action-game.css');` }), ['direction: ui/styles/x.css → game-kit/action-game.css']);
  assert.deepEqual(check({ 'ui/styles/x.css': `@import url(../../game-kit/action-game.css);` }), ['direction: ui/styles/x.css → game-kit/action-game.css']);
  // 9. 주석 속 따옴표가 import를 가리지 않고, 주석 속 import는 세지 않는다
  assert.deepEqual(check({ 'games/a/x.ts': `import {\n  y, // don't\n  z,\n} from '../b/y.ts';` }), ['game: games/a/x.ts → games/b/y.ts']);
  assert.deepEqual(check({ 'games/a/x.ts': `/* it's */ import { y } from '../b/y.ts';` }), ['game: games/a/x.ts → games/b/y.ts']);
  assert.deepEqual(check({ 'ui/x.ts': `// import { y } from '../game-kit/y.ts';\n/* import '../game-kit/z.ts'; */\nconst url = 'http://example.com';` }), []);
  // 10. platform은 index로만 (폰 구현을 바로 가져오면 브라우저에서도 폰 구현이 돈다)
  assert.deepEqual(check({ 'ui/x.ts': `import { createNativePlatform } from '../platform/native/index.ts';` }), ['internal: ui/x.ts → platform/native/index.ts']);
  // 다만 타입뿐인 platform/types.ts는 타입으로 가져와도 된다 (값으로 가져오거나 아래 단이 아닌 쪽이 가져오면 걸린다)
  assert.deepEqual(check({ 'ui/x.ts': `import type { Insets } from '../platform/types.ts';` }), []);
  assert.deepEqual(check({ 'sync/x.ts': `import { type KeyValueStore } from '../platform/types.ts';` }), []);
  assert.deepEqual(check({ 'ui/x.ts': `import { Insets } from '../platform/types.ts';` }), ['internal: ui/x.ts → platform/types.ts']);
  assert.deepEqual(check({ 'ui/x.ts': `import type { Insets } from '../platform/web.ts';` }), ['internal: ui/x.ts → platform/web.ts']);
  assert.deepEqual(check({ 'games/a/x.ts': `import type { Insets } from '../../platform/types.ts';` }), ['direction: games/a/x.ts → platform/types.ts']);
  // 11. 약속은 타입으로만: 이름마다 type을 붙인 꼴도 타입 import다
  assert.deepEqual(check({ 'shop/x.ts': `import { type GameModule, type GameHost } from '../games/contract.ts';` }), []);
  assert.deepEqual(check({ 'shop/x.ts': `import { type GameModule, slotKey } from '../games/contract.ts';` }), ['contract: shop/x.ts → games/contract.ts']);
  // 12. 옮기는 동안의 옛 폴더(LEGACY) 규칙: 게임은 옛 폴더도 가져오지 않고(필요한 것은 host로 받는다), 옛 폴더끼리는 방향을 보지 않는다
  const checkLegacy = (sources: Record<string, string>) => findViolations(sources, LAYERS, ['game']).map((v) => `${v.rule}: ${v.from} → ${v.to}`);
  assert.deepEqual(checkLegacy({ 'games/a/x.ts': `import { useSave } from '../../game/save-context';` }), ['direction: games/a/x.ts → game/save-context']);
  assert.deepEqual(checkLegacy({ 'games/a/x.ts': `import type { GameId } from '../../game/registry.ts';` }), ['direction: games/a/x.ts → game/registry.ts']);
  assert.deepEqual(checkLegacy({ 'games/contract.ts': `import type { SaveData } from '../game/save.ts';` }), ['direction: games/contract.ts → game/save.ts']);
  assert.deepEqual(checkLegacy({ 'game/catalog.ts': `import { BREAKOUT_ITEMS } from '../games/breakout/items.ts';` }), []);
  // 옛 폴더가 없으면 그 폴더는 모르는 폴더다
  assert.deepEqual(check({ 'game/registry.ts': `export const x = 1;` }), ['unknown: game/registry.ts → game']);
  // 13. 모르는 폴더 (잡동사니 폴더를 만들지 않는다)
  assert.deepEqual(check({ 'utils/strings.ts': `export const x = 1;` }), ['unknown: utils/strings.ts → utils']);
});
