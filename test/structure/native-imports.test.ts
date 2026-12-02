import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { LIVE_UPDATE_FILE, liveUpdateProblems, nativeImporters, readSources, SRC_DIR } from './scan.ts';

test('@capacitor/*, @capacitor-community/*, @capawesome/*, @aparajita/*를 가져오는 파일은 src/platform/native/ 안에만 있다', () => {
  const real = readSources(SRC_DIR);
  assert.deepEqual(nativeImporters(real), []);
  // 검사기가 진짜 파일을 보고 있다: 폰 구현은 @capacitor/app을 가져온다
  assert.ok(real['platform/native/index.ts'].includes("from '@capacitor/app'"));
});

test('폰 부품 검사 자체: platform/native 밖에서 가져오면 잡아낸다 (가짜 파일 목록으로)', () => {
  assert.deepEqual(
    nativeImporters({
      'platform/native/index.ts': `import { App } from '@capacitor/app';`,
      'platform/native/secrets.ts': `import { SecureStorage } from '@aparajita/capacitor-secure-storage';`,
      'wallet/x.ts': `import { App } from '@capacitor/app';`,
      'platform/index.ts': `import { Capacitor } from "@capacitor/core";`,
      'update/flow.ts': `const m = await import('@capawesome/capacitor-live-update');`,
      'account/link.ts': `import type { GoogleSignIn } from '@capawesome/capacitor-google-sign-in';`,
      'platform/native/ads.ts': `import { AdMob } from '@capacitor-community/admob';`,
      'reward/ad.ts': `import { AdMob, RewardAdPluginEvents } from '@capacitor-community/admob';`,
      'platform/ads-choice.ts': `const m = await import("@capacitor-community/admob");`,
      'ui/ok.ts': `import { useState } from 'react';\n// '@capacitor/app'은 주석이라 괜찮다는 뜻이 아니다`,
    }),
    [
      'wallet/x.ts → @capacitor/app',
      'platform/index.ts → @capacitor/core',
      'update/flow.ts → @capawesome/capacitor-live-update',
      'account/link.ts → @capawesome/capacitor-google-sign-in',
      'reward/ad.ts → @capacitor-community/admob',
      'platform/ads-choice.ts → @capacitor-community/admob',
    ],
  );
});

test('구조: 부품을 가져오는 파일은 src/platform/native/updater.ts 하나이고 허용한 함수만 부른다', () => {
  const real = readSources(SRC_DIR);
  assert.deepEqual(liveUpdateProblems(real), []);
  // 검사기가 진짜 파일을 보고 있다
  assert.ok(real[LIVE_UPDATE_FILE].includes("from '@capawesome/capacitor-live-update'"));
  assert.ok(real[LIVE_UPDATE_FILE].includes("LiveUpdate.addListener('downloadBundleProgress'"));
});

test('부품 검사 자체: 다른 파일에서 가져오기, 허용하지 않은 함수, 클라우드 기능, 다른 길을 잡아낸다 (가짜 파일 목록으로)', () => {
  const ok = `import { LiveUpdate } from '@capawesome/capacitor-live-update';\nconst a = () => LiveUpdate.ready();\nconst b = (l) => LiveUpdate.addListener('downloadBundleProgress', l);`;
  assert.deepEqual(liveUpdateProblems({ [LIVE_UPDATE_FILE]: ok, 'update/flow.ts': '// LiveUpdate.sync()는 주석이라 괜찮다' }), []);
  assert.deepEqual(
    liveUpdateProblems({
      [LIVE_UPDATE_FILE]: `import { LiveUpdate } from '@capawesome/capacitor-live-update';\nLiveUpdate.sync();\nLiveUpdate.fetchLatestBundle();\nconst all = LiveUpdate;\nLiveUpdate.addListener('nextBundleSet', f);`,
      'update/flow.ts': `import { LiveUpdate } from '@capawesome/capacitor-live-update';`,
      'platform/native/index.ts': `import { registerPlugin } from '@capacitor/core';\nconst L = registerPlugin('LiveUpdate');`,
      'platform/native/other.ts': `const L = Capacitor.Plugins.LiveUpdate;\nL.setChannel({ channel: 'x' });`,
    }).sort(),
    [
      'platform/native/index.ts: 다른 길로 부품을 얻는다',
      'platform/native/other.ts: setChannel',
      'platform/native/other.ts: 다른 길로 부품을 얻는다',
      'platform/native/updater.ts: LiveUpdate (함수를 부르지 않고 씀)',
      'platform/native/updater.ts: LiveUpdate.fetchLatestBundle',
      'platform/native/updater.ts: LiveUpdate.sync',
      "platform/native/updater.ts: addListener('nextBundleSet')",
      'platform/native/updater.ts: fetchLatestBundle',
      'update/flow.ts: 부품을 가져온다',
    ].sort(),
  );
  // 다른 이름이나 통째로 가져오면 잡아낸다
  assert.deepEqual(liveUpdateProblems({ [LIVE_UPDATE_FILE]: `import * as L from '@capawesome/capacitor-live-update';` }), ['platform/native/updater.ts: 가져오는 모양이 import { LiveUpdate }가 아니다']);
  assert.ok(liveUpdateProblems({ [LIVE_UPDATE_FILE]: `import { LiveUpdate as L } from '@capawesome/capacitor-live-update';` }).includes('platform/native/updater.ts: 가져오는 모양이 import { LiveUpdate }가 아니다'));
});

test('capacitor.config.ts: 부품에 readyTimeout 10초, 자동 지우기 끔, appId 없음. 웹뷰 바탕은 시작 화면과 같은 남색', async () => {
  const config = ((await import(new URL('../../capacitor.config.ts', import.meta.url).href)) as { default: Record<string, any> }).default;
  assert.deepEqual(config.plugins.LiveUpdate, { readyTimeout: 10000, autoDeleteBundles: false });
  assert.equal(config.android.backgroundColor, '#101433');
});

test('새 부품의 버전은 정확한 값으로 고정한다', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { dependencies: Record<string, string> };
  assert.equal(pkg.dependencies['@capawesome/capacitor-live-update'], '8.10.0');
  assert.equal(pkg.dependencies['@noble/ed25519'], '3.2.0');
});
