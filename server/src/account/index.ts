/**
 * account — 사용자, 로그인 수단, 세션, 계정 연결과 충돌 정리, 로그아웃, 계정 삭제(카카오 연결 끊기 포함), 설정 (스펙 5.4).
 * 다른 도메인은 이 파일로만 가져온다 (테이블에 외래 키를 걸 때만 `schema.ts`).
 */
export { deleteAccount, listDeletedUsers, removeDeletedUser, type DeletionPolicy } from './deletion.ts';
export { countKakaoUnlinks, forgetKakaoUnlinkByHash, kakaoUnlinkApi, kakaoUnlinker, MAX_UNLINK_ATTEMPTS, type KakaoUnlink, type KakaoUnlinker, type UnlinkNote, type UnlinkRecorder, type UnlinkSummary } from './kakao-unlink.ts';
export { issueNonce, linkIdentity, resolveLink, type Summarize } from './link.ts';
export { routes, type AccountDeps } from './routes.ts';
export type { AccountProvider, Provider, Settings } from './rules.ts';
export { findSession, findUserByIdentity, getSettings, getUser, isTester, listProviders, logout, registerOrLoginGuest, requireActiveUser, setTester, updateSettings } from './service.ts';
export { byProvider, devVerifier, googleVerifier, kakaoVerifier, type IdTokenVerifier, type JWKSource } from './verify.ts';
