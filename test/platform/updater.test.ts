import assert from 'node:assert/strict';
import { test } from 'node:test';
import { downloadErrorKind, updaterWith, type LiveUpdatePort } from '../../src/platform/updater.ts';
import { DownloadError } from '../../src/platform/types.ts';

/**
 * 묶음을 갈아 끼우는 부품(`@capawesome/capacitor-live-update` 8.10.0)을 플랫폼의 Updater 모양에 잇는 틀 (스펙 5.2·5.4).
 * 부품은 `native/updater.ts`가 넣어 준다. 여기서는 가짜 부품으로 본다.
 */

type Listener = (e: { bundleId: string; downloadedBytes: number; totalBytes: number; progress: number }) => void;

function fakePort(over: Partial<LiveUpdatePort> = {}) {
  const calls: string[] = [];
  const listeners = new Set<Listener>();
  const port: LiveUpdatePort = {
    async getCurrentBundle() {
      calls.push('getCurrentBundle');
      return { bundleId: '26112701' };
    },
    async getBundles() {
      calls.push('getBundles');
      return { bundleIds: ['26112701', '26112702'] };
    },
    async downloadBundle(o) {
      calls.push(`downloadBundle ${JSON.stringify(o)}`);
      for (const l of [...listeners]) {
        l({ bundleId: 'other', downloadedBytes: 1, totalBytes: 2, progress: 0.5 });
        l({ bundleId: o.bundleId, downloadedBytes: 500, totalBytes: 1000, progress: 0.5 });
        l({ bundleId: o.bundleId, downloadedBytes: 1000, totalBytes: 1000, progress: 1 });
      }
    },
    async setNextBundle(o) {
      calls.push(`setNextBundle ${JSON.stringify(o)}`);
    },
    async reset() {
      calls.push('reset');
    },
    async reload() {
      calls.push('reload');
    },
    async ready() {
      calls.push('ready');
      return {};
    },
    async deleteBundle(o) {
      calls.push(`deleteBundle ${JSON.stringify(o)}`);
    },
    async onDownloadProgress(listener) {
      calls.push('listen');
      listeners.add(listener);
      return {
        async remove() {
          calls.push('unlisten');
          listeners.delete(listener);
        },
      };
    },
    ...over,
  };
  return { port, calls, listeners };
}

test('지금 묶음과 받아 둔 묶음: 부품의 값을 그대로 준다 (들어 있던 묶음이면 null)', async () => {
  const { port } = fakePort({ getCurrentBundle: async () => ({ bundleId: null }) });
  const u = updaterWith(port);
  assert.equal(await u.currentBundleId(), null);
  assert.deepEqual(await u.downloadedBundleIds(), ['26112701', '26112702']);
});

test('받기: 진행 알림을 먼저 듣고, 그 묶음의 진행만 넘기고, 주소와 SHA-256을 부품에 넘긴 뒤 듣기를 그만둔다', async () => {
  const { port, calls, listeners } = fakePort();
  const progress: Array<[number, number]> = [];
  await updaterWith(port).download({ bundleId: '26112703', url: 'https://api.test/v2/app/bundles/26112703.zip', sha256: 'ab'.repeat(32), onProgress: (r, t) => progress.push([r, t]) });
  assert.deepEqual(calls, ['listen', `downloadBundle ${JSON.stringify({ bundleId: '26112703', url: 'https://api.test/v2/app/bundles/26112703.zip', checksum: 'ab'.repeat(32) })}`, 'unlisten']);
  assert.deepEqual(progress, [[500, 1000], [1000, 1000]]);
  assert.equal(listeners.size, 0);
});

test('받기 실패: DownloadError로 던지고 kind를 붙인다. 실패해도 듣기를 그만둔다', async () => {
  for (const [error, kind] of [
    [Object.assign(new Error('Checksum mismatch.'), { code: undefined }), 'corrupt'],
    [Object.assign(new Error('Request timed out.'), { code: 'REQUEST_FAILED' }), 'network'],
  ] as const) {
    const { port, listeners } = fakePort({
      async downloadBundle() {
        throw error;
      },
    });
    await assert.rejects(
      updaterWith(port).download({ bundleId: '1', url: 'u', sha256: 's', onProgress: () => undefined }),
      (e: unknown) => e instanceof DownloadError && e.kind === kind && !e.message.includes('Request timed out'),
    );
    assert.equal(listeners.size, 0);
  }
});

test('받기: 같은 묶음이 이미 기기에 있으면(BUNDLE_ALREADY_EXISTS) 받은 것으로 본다 (부품이 같은 SHA-256으로 받아 둔 것이다)', async () => {
  const { port } = fakePort({
    async downloadBundle() {
      throw Object.assign(new Error('bundle already exists.'), { code: 'BUNDLE_ALREADY_EXISTS' });
    },
  });
  await updaterWith(port).download({ bundleId: '1', url: 'u', sha256: 's', onProgress: () => undefined });
});

test('다음 묶음 정하기: 버전이면 setNextBundle, null이면 reset(들어 있던 묶음). ready·reload·remove는 그대로 넘긴다', async () => {
  const { port, calls } = fakePort();
  const u = updaterWith(port);
  await u.setNext('26112703');
  await u.setNext(null);
  await u.ready();
  await u.reload();
  await u.remove('26112701');
  assert.deepEqual(calls, [`setNextBundle ${JSON.stringify({ bundleId: '26112703' })}`, 'reset', 'ready', 'reload', `deleteBundle ${JSON.stringify({ bundleId: '26112701' })}`]);
});

/**
 * 받기 실패의 구분 (스펙 5.2: 받은 파일이 약속한 것과 다를 때만 센다).
 * 부품의 안드로이드 소스(8.10.0)와 부품이 쓰는 zip4j 2.11.5의 소스에서 옮긴 글이다 (src/platform/updater.ts의 주석).
 * corrupt는 해시가 다른 것과 압축 형식이 틀렸다고 알아볼 수 있는 글뿐이고, 그 밖은 모두 network(세지 않음)다.
 */
const err = (message: string | undefined, code?: string) => Object.assign(new Error(message), code === undefined ? {} : { code });
const TABLE: Array<[string, unknown, 'corrupt' | 'network']> = [
  // 해시가 다름 (부품 LiveUpdatePlugin.ERROR_CHECKSUM_MISMATCH)
  ['해시 다름', err('Checksum mismatch.'), 'corrupt'],
  // 압축 형식이 틀림 (zip4j HeaderReader·ZipInputStream·AbstractExtractFileTask, InflaterInputStream를 AsyncZipTask가 감싼 것)
  ['zip 머리 없음', err('Zip headers not found. Probably not a zip file'), 'corrupt'],
  ['zip 머리 없음 (깨짐)', err('Zip headers not found. Probably not a zip file or a corrupted zip file'), 'corrupt'],
  ['zip이 너무 작음', err('Zip file size less than minimum expected zip file size. Probably not a zip file or a corrupted zip file'), 'corrupt'],
  ['zip이 머리보다 작음', err('Zip file size less than size of zip headers. Probably not a zip file.'), 'corrupt'],
  ['중앙 디렉토리 항목 없음', err('Expected central directory entry not found (#3)'), 'corrupt'],
  ['CRC 다름', err('Reached end of entry, but crc verification failed for index.html'), 'corrupt'],
  ['압축 데이터 틀림', err('java.io.IOException: java.util.zip.DataFormatException: invalid stored block lengths'), 'corrupt'],
  ['압축 데이터가 중간에 끝남', err('java.io.EOFException: Unexpected end of input stream'), 'corrupt'],
  ['지역 머리 틀림', err('java.io.IOException: Invalid local file header for: index.html'), 'corrupt'],
  ['머리가 서로 다름', err('File header and local file header mismatch'), 'corrupt'],
  ['모르는 압축 방식', err('Unknown compression method'), 'corrupt'],
  ['밖으로 나가는 이름', err('illegal file name that breaks out of the target directory: ../../x'), 'corrupt'],
  // 풀었지만 묶음이 아님 (부품 ERROR_BUNDLE_INDEX_HTML_MISSING, 해시가 맞은 뒤에만 난다. 부품도 BUNDLE_INVALID로 본다)
  ['index.html 없음', err('The bundle does not contain an index.html file.'), 'corrupt'],
  // 연결 문제 (부품이 REQUEST_FAILED 코드를 붙인다: 끊김, 시간 넘김, 429, 5xx). 코드가 있으면 글을 보지 않는다
  ['시간 넘김', err('Request timed out.', 'REQUEST_FAILED'), 'network'],
  ['429·5xx', err('Bundle could not be downloaded.', 'REQUEST_FAILED'), 'network'],
  ['끊김', err('unexpected end of stream on http://x', 'REQUEST_FAILED'), 'network'],
  ['코드가 있으면 글이 같아도', err('Checksum mismatch.', 'REQUEST_FAILED'), 'network'],
  // 기기의 문제: 세지 않는다 (공간을 비우면 다시 받아야 한다)
  ['공간 부족', err('java.io.IOException: No space left on device'), 'network'],
  ['권한', err('java.io.FileNotFoundException: /data/user/0/x/cache/bundle/index.html (Permission denied)'), 'network'],
  ['폴더를 못 만듦', err('Could not create directory: /data/x'), 'network'],
  ['부모 폴더를 못 만듦', err('Unable to create parent directories: /data/x'), 'network'],
  ['해시를 못 셈', err('Failed to calculate checksum.'), 'network'],
  ['옮기지 못함', err('Bundle could not be moved.'), 'network'],
  ['취소', err('Task cancelled'), 'network'],
  // 모름
  ['빈 글', err(''), 'network'],
  ['글 없음', err(undefined), 'network'],
  ['모르는 글', err('An unknown error has occurred.'), 'network'],
  ['비슷하지만 다른 글', err('checksum mismatch.'), 'network'],
  ['앞에 덧붙은 글', err('Error: Checksum mismatch.'), 'network'],
  ['오류가 아님', 'Checksum mismatch.', 'network'],
  ['null', null, 'network'],
];
for (const [name, error, kind] of TABLE) {
  test(`받기 실패의 구분: ${name} → ${kind}`, () => {
    assert.equal(downloadErrorKind(error), kind);
  });
}
