/**
 * update — 켤 때 묶음을 확인하고 갈아 끼우기 (스펙 5.2). 다른 폴더에는 이 파일로만 보인다.
 */
export { decide, MAX_BUNDLE_BYTES } from './decide.ts';
export type { Decision, Device } from './decide.ts';
export { manifestText } from './manifest.ts';
export {
  EMPTY_RECORD,
  keepBundles,
  onBoot,
  onCorruptDownload,
  onReady,
  onReported,
  onTry,
  readRecord,
  shellApiOf,
  toReport,
  versionLabel,
} from './record.ts';
export type { UpdateRecord } from './record.ts';
export { readRelease, verifyOffer } from './verify.ts';
export type { Offer } from './verify.ts';
