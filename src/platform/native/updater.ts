import { LiveUpdate } from '@capawesome/capacitor-live-update';
import type { Updater } from '../types.ts';
import { updaterWith } from '../updater.ts';

/**
 * 폰의 묶음 갈아 끼우기 — `@capawesome/capacitor-live-update`(8.10.0)를 쓰는 유일한 곳 (스펙 5.2·5.4·5.11).
 *
 * 부르는 부품 함수는 아래 아홉뿐이다: getCurrentBundle, getBundles, downloadBundle, setNextBundle, reset, reload, ready,
 * deleteBundle, addListener('downloadBundleProgress'). 부품의 클라우드 기능(sync, fetchLatestBundle, fetchChannels,
 * setChannel, setConfig)은 부르지 않는다: 그 기능만 Capawesome Cloud에 닿는다 (안드로이드 소스 8.10.0에서 확인, 스펙 5.11).
 * `capacitor.config.ts`에 부품의 appId를 넣지 않아서, 부품이 실패를 그 회사 서버에 알리는 길(`trySetPendingFailure`)도 열리지 않는다.
 * 구조 테스트(test/structure/native-imports.test.ts)가 이 파일이 부르는 함수를 본다.
 *
 * 부품이 하는 일 (안드로이드 소스 8.10.0, `LiveUpdate.java`):
 * - `downloadBundle`: 받은 zip의 SHA-256을 `checksum`과 견주고(다르면 'Checksum mismatch.') 푼다. 받는 도중에 앱이 꺼지면
 *   다음에 켤 때 받던 폴더(`downloadsDirectory`)를 통째로 지운다: 반쯤 받은 것은 묶음 목록에 오르지 않는다
 * - `readyTimeout`(10초) 안에 `ready()`가 오지 않으면 `rollback()`: 들어 있던 묶음을 다음·지금 묶음으로 정하고 웹을 다시 띄운다
 *   (들어 있던 묶음이 이미 지금 묶음이면 아무것도 하지 않는다). 타이머는 앱이 켜질 때와 `reload()` 때 시작한다
 * - 받기 실패를 어떤 글로 알리는지와 corrupt·network의 구분은 `../updater.ts`의 downloadErrorKind에 적었다
 */
export const nativeUpdater: Updater = updaterWith({
  getCurrentBundle: () => LiveUpdate.getCurrentBundle(),
  getBundles: () => LiveUpdate.getBundles(),
  downloadBundle: (options) => LiveUpdate.downloadBundle(options),
  setNextBundle: (options) => LiveUpdate.setNextBundle(options),
  reset: () => LiveUpdate.reset(),
  reload: () => LiveUpdate.reload(),
  ready: () => LiveUpdate.ready(),
  deleteBundle: (options) => LiveUpdate.deleteBundle(options),
  onDownloadProgress: (listener) => LiveUpdate.addListener('downloadBundleProgress', listener),
});
