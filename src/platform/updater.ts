import { DownloadError, type Updater } from './types.ts';

/**
 * 폰의 묶음 갈아 끼우기를 부품(`@capawesome/capacitor-live-update` 8.10.0)에 잇는 틀. 부품은 `native/updater.ts`가 넣어 준다
 * (부품을 가져오는 곳은 그 파일 하나다). 여기는 부품을 모르고 모양만 안다 (node --test로 확인한다).
 *
 * 부품의 클라우드 기능(sync, fetchLatestBundle, fetchChannels, setChannel, setConfig)은 모양에 넣지 않는다:
 * 그 기능만 부품 회사 서버(Capawesome Cloud)에 닿는다 (스펙 5.11). 구조 테스트가 부르는 함수를 본다.
 */

/** 부품에서 쓰는 만큼의 모양 (부품의 이름 그대로) */
export interface LiveUpdatePort {
  getCurrentBundle(): Promise<{ bundleId: string | null }>;
  getBundles(): Promise<{ bundleIds: string[] }>;
  downloadBundle(options: { bundleId: string; url: string; checksum: string }): Promise<void>;
  setNextBundle(options: { bundleId: string }): Promise<void>;
  reset(): Promise<void>;
  reload(): Promise<void>;
  ready(): Promise<unknown>;
  deleteBundle(options: { bundleId: string }): Promise<void>;
  /** addListener('downloadBundleProgress', …) */
  onDownloadProgress(listener: (event: { bundleId: string; downloadedBytes: number; totalBytes: number }) => void): Promise<{ remove(): Promise<void> }>;
}

/** 같은 ID의 묶음이 이미 기기에 있을 때 부품이 주는 코드 (ErrorCode.BundleAlreadyExists) */
const BUNDLE_ALREADY_EXISTS = 'BUNDLE_ALREADY_EXISTS';

/**
 * 받은 파일이 약속한 것과 다를 때의 글. 스펙 5.2: 이것만 센다 (세 번이면 그 버전을 실패로 적는다).
 *
 * 부품 안드로이드 소스(8.10.0, `LiveUpdate.java`)의 zip 받기 차례:
 *   받기(OkHttp) → 파일에 쓰기 → SHA-256 확인(`verifyChecksum`) → 압축 풀기(`unzipDownloadedBundle`, zip4j 2.11.5) → 묶음 폴더로 옮기기
 * - 받기·쓰기의 IOException과 2xx가 아닌 답은 `CustomExceptions.requestFailed`로 감싸 코드 REQUEST_FAILED가 붙는다 → network
 * - SHA-256이 다르면 `new Exception(ERROR_CHECKSUM_MISMATCH)` = 'Checksum mismatch.' (코드 없음) → corrupt
 * - 압축 풀기의 오류는 모두 `ZipException`(코드 없음)으로 원래 글을 그대로 싣는다. 그 가운데 압축 형식이 틀렸다는 글만 corrupt로 본다.
 *   글은 zip4j 2.11.5 소스에서 옮겼다: HeaderReader(머리·중앙 디렉토리), ZipInputStream(CRC, 지역 머리),
 *   AbstractExtractFileTask(머리 불일치, 폴더 밖으로 나가는 이름), CompressionMethod(모르는 압축 방식).
 *   zip4j의 AsyncZipTask는 ZipException이 아닌 IOException을 `new ZipException(e)`로 감싸 글이 `e.toString()`이 된다:
 *   InflaterInputStream의 DataFormatException(압축 데이터가 틀림)과 EOFException(데이터가 중간에 끝남)이 그렇다.
 * - 그 밖(공간 부족 'java.io.IOException: No space left on device', 권한 '(Permission denied)', 폴더를 못 만듦,
 *   해시를 못 셈, 옮기지 못함, 취소, 빈 글, 모르는 글)은 network로 본다. 풀었는데 index.html이 없는 것은 묶음 자체의 결함이라 corrupt다. 알아볼 수 없으면 세지 않는 쪽이 안전하다:
 *   기기 문제로 멀쩡한 버전을 영영 받지 않게 되면 안 된다. 해시는 맞는데 풀 수 없는 묶음은 올리기 전에 묶음 도구가 막는다 (Task 17).
 * 부품이나 zip4j를 올릴 때는 이 글들을 다시 확인한다 (test/platform/updater.test.ts의 표).
 */
const CORRUPT_MESSAGES: readonly RegExp[] = [
  /^Checksum mismatch\.$/,
  /^Zip headers not found\. Probably not a zip file( or a corrupted zip file)?$/,
  /^Zip file size less than (minimum expected zip file size|size of zip headers)\. Probably not a zip file/,
  /^Expected central directory entry not found \(#\d+\)$/,
  /^Invalid entry name in (local )?file header$/,
  /^invalid (zip64 end of central directory locator|offset for start of end of central directory record|signature for zip64 end of central directory record)$/,
  /^Could not read enough bytes for generalPurposeFlags$/,
  /^Reached end of entry, but crc verification failed for /,
  /^Could not read corresponding local file header for file header: /,
  /^File header and local file header mismatch$/,
  /^Could not locate local file header for corresponding file header$/,
  /^Unknown compression method$/,
  /^illegal file name that breaks out of the target directory: /,
  // 풀었지만 묶음이 아님: 부품 LiveUpdatePlugin.ERROR_BUNDLE_INDEX_HTML_MISSING (addBundle). 해시가 맞은 뒤에만 나고 부품도 BUNDLE_INVALID로 본다
  /^The bundle does not contain an index\.html file\.$/,
  /^java\.io\.IOException: java\.util\.zip\.DataFormatException(: |$)/,
  /^java\.io\.EOFException: Unexpected end of input stream$/,
  /^java\.io\.IOException: (Invalid local file header for: |Unexpected EOF reached when trying to read stream$)/,
];

function codeOf(error: unknown): unknown {
  return typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
}

/**
 * 부품이 던진 받기 오류가 "받은 파일이 깨짐"(corrupt)인지 그 밖(network)인지.
 * 코드가 붙은 오류(요청 실패 REQUEST_FAILED: 연결 없음, 시간 넘김, 429·5xx, 받다가 끊김)는 글을 보지 않고 network다
 */
export function downloadErrorKind(error: unknown): 'corrupt' | 'network' {
  if (!(error instanceof Error)) return 'network';
  const code = codeOf(error);
  if (code !== undefined && code !== null && code !== '') return 'network';
  return CORRUPT_MESSAGES.some((re) => re.test(error.message)) ? 'corrupt' : 'network';
}

export function updaterWith(port: LiveUpdatePort): Updater {
  return {
    currentBundleId: async () => (await port.getCurrentBundle()).bundleId ?? null,
    downloadedBundleIds: async () => [...(await port.getBundles()).bundleIds],
    async download({ bundleId, url, sha256, onProgress }) {
      // 진행 알림은 받기를 부르기 전에 듣는다 (처음 알림을 놓치지 않게). 다른 묶음의 알림은 넘기지 않는다
      const handle = await port.onDownloadProgress((event) => {
        if (event.bundleId === bundleId) onProgress(event.downloadedBytes, event.totalBytes);
      });
      try {
        // 서명(부품의 RSA 서명)은 쓰지 않는다: 서명은 돌고 있는 묶음이 Ed25519로 먼저 확인했다 (스펙 4.2). 부품은 SHA-256만 본다
        await port.downloadBundle({ bundleId, url, checksum: sha256 });
      } catch (error) {
        // 앞서(뒤에서 마저 받기 등) 같은 SHA-256으로 받아 둔 것이 있다: 받은 것으로 본다
        if (codeOf(error) === BUNDLE_ALREADY_EXISTS) return;
        // 부품의 글은 넘기지 않는다 (주소와 열쇠가 들어 있을 수 있다). 구분만 넘긴다
        throw new DownloadError(downloadErrorKind(error));
      } finally {
        await handle.remove().catch(() => undefined);
      }
    },
    setNext: (bundleId) => (bundleId === null ? port.reset() : port.setNextBundle({ bundleId })),
    reload: () => port.reload(),
    async ready() {
      await port.ready();
    },
    remove: (bundleId) => port.deleteBundle({ bundleId }),
  };
}
