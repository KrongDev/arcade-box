/**
 * update — 켤 때 묶음을 확인하고 갈아 끼우기 (스펙 5.2). 다른 폴더에는 이 파일로만 보인다.
 */
export { decide, MAX_BUNDLE_BYTES } from './decide.ts';
export type { Decision, Device } from './decide.ts';
export {
  APPLIED_KEY,
  backOnStart,
  BUILTIN_KEY,
  CHECK_TIMEOUT_MS,
  DOWNLOAD_WAIT_MS,
  nativeKey,
  RECORD_KEY,
  RESUME_AFTER_MS,
  runStartup,
  shouldRestartOnResume,
} from './flow.ts';
export type { FlowDeps, FlowState, Phase, StartupResult } from './flow.ts';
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
