import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nativeImporters, readSources, SRC_DIR } from './scan.ts';

test('@capacitor/*, @capawesome/*, @aparajita/*를 가져오는 파일은 src/platform/native/ 안에만 있다', () => {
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
      'ui/ok.ts': `import { useState } from 'react';\n// '@capacitor/app'은 주석이라 괜찮다는 뜻이 아니다`,
    }),
    ['wallet/x.ts → @capacitor/app', 'platform/index.ts → @capacitor/core', 'update/flow.ts → @capawesome/capacitor-live-update', 'account/link.ts → @capawesome/capacitor-google-sign-in'],
  );
});
