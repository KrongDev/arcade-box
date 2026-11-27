import assert from 'node:assert/strict';
import { test } from 'node:test';
import { manifestText } from '../../src/update/manifest.ts';

/**
 * 서명하는 글 (스펙 5.3). 묶음 도구·서버·앱이 같은 글에 서명·확인하므로 한 글자도 달라선 안 된다.
 * 정본은 서버(`server/src/bundle/rules.ts`)다: 그 파일을 경로로 가져와 같은 값을 넣고 견준다.
 */

const serverRules: string = new URL('../../server/src/bundle/rules.ts', import.meta.url).href;

test('manifestText({ version: 26112701, sha256: "ab"×32, sizeBytes: 1234, minShellApi: 2 })는 "arcade-box-bundle\\napp\\n26112701\\n…\\n1234\\n2\\n"', () => {
  const sha = 'ab'.repeat(32);
  assert.equal(manifestText({ version: 26112701, sha256: sha, sizeBytes: 1234, minShellApi: 2 }), `arcade-box-bundle\napp\n26112701\n${sha}\n1234\n2\n`);
});

test('서버의 manifestText와 한 글자도 다르지 않다 (여러 값으로)', async () => {
  const server = (await import(serverRules)) as { manifestText: typeof manifestText };
  const cases = [
    { version: 26112701, sha256: 'ab'.repeat(32), sizeBytes: 1234, minShellApi: 2 },
    { version: 1, sha256: '0'.repeat(64), sizeBytes: 0, minShellApi: 1 },
    { version: 2147483647, sha256: 'f'.repeat(64), sizeBytes: 31457280, minShellApi: 100000 },
  ];
  for (const m of cases) assert.equal(manifestText(m), server.manifestText(m));
});

test('서명하는 글은 받은 값에서 필요한 넷만 쓴다 (주소·채널·서명은 글에 들어가지 않는다)', () => {
  const base = { version: 26112701, sha256: 'ab'.repeat(32), sizeBytes: 1234, minShellApi: 2 };
  const withMore = { ...base, url: '/v2/app/bundles/26112701.zip', channel: 'test', signature: 'sig' };
  assert.equal(manifestText(withMore), manifestText(base));
});
