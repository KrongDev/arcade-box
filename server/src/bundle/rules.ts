import { createHash, timingSafeEqual } from 'node:crypto';
import { RuleError } from '../shared/errors.ts';
import { hasControlChars } from '../shared/validate.ts';

/** 앱 묶음 버전의 상태: 올리기만 함(테스터만 받음) → 내보냄(누구나 받음) → 거둠(아무도 받지 않음) */
export const VERSION_STATUSES = ['uploaded', 'live', 'withdrawn'] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];

/** 버전과 min_shell_api: PostgreSQL integer에 들어가는 양의 정수 */
export const INT_MAX = 2_147_483_647;
export const NOTES_MAX = 1000;

const invalid = (name: string, message: string) => new RuleError(400, `invalid_${name}`, message);

export function isVersion(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= INT_MAX;
}

export function checkVersion(v: unknown): number {
  if (!isVersion(v)) throw invalid('version', `버전은 1~${INT_MAX}의 정수예요`);
  return v;
}

export function checkMinShellApi(v: unknown): number {
  if (!isVersion(v)) throw invalid('min_shell_api', `min_shell_api는 1~${INT_MAX}의 정수예요`);
  return v;
}

/** 서명: base64(또는 base64url) 글. 길이만 본다 — 맞는지는 서명 확인이 본다 */
export function checkSignature(v: unknown): string {
  if (typeof v !== 'string' || !/^[A-Za-z0-9+/_=-]{1,200}$/.test(v)) throw invalid('signature', '서명은 base64 글이에요');
  return v;
}

export function checkNotes(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  // 여러 줄일 수 있어서 줄바꿈(LF)만 받고 그 밖의 제어 문자(CR, 탭, NUL, ESC …)는 받지 않는다
  if (typeof v !== 'string' || v.length > NOTES_MAX || hasControlChars(v.replaceAll('\n', ''))) {
    throw invalid('notes', `메모는 ${NOTES_MAX}자까지이고, 줄바꿈 말고 다른 제어 문자는 넣을 수 없어요`);
  }
  return v;
}

/**
 * 묶음 서명이 덮는 글 (앱 설계 5.3). 서버 설계 5.8의 글에서 게임 ID 자리를 `app`으로 고정했다.
 * 묶음 도구(Node)와 앱(자바스크립트)이 같은 글에 서명·확인하므로 한 글자도 바꾸지 않는다:
 * `arcade-box-bundle` · `app` · 버전 · sha256(소문자 16진수) · 크기(바이트) · min_shell_api를 한 줄씩, 끝에도 줄바꿈.
 */
export function manifestText(m: { version: number; sha256: string; sizeBytes: number; minShellApi: number }): string {
  return 'arcade-box-bundle\napp\n' + m.version + '\n' + m.sha256 + '\n' + m.sizeBytes + '\n' + m.minShellApi + '\n';
}

/** 묶음 파일이 놓이는 곳 (dataDir 기준). 버전은 모양을 확인한 값이어야 한다 */
export function bundleRelPath(version: number): string {
  return `bundles/app/${version}.zip`;
}

/** 앱이 묶음을 받는 주소. 올리기만 한 버전은 테스터에게 준 열쇠를 붙인다 */
export function bundleUrl(version: number, key?: string): string {
  return `/v2/app/bundles/${version}.zip${key === undefined ? '' : `?key=${encodeURIComponent(key)}`}`;
}

/** 주소·질의에 온 버전 글: 0 없이 시작하는 자연수만 (`abc`, `1.5`, `-1`, `01`, `1e3`은 버전이 아니다) */
const VERSION_TEXT = /^[1-9][0-9]{0,9}$/;

function versionFromText(text: string): number | null {
  if (!VERSION_TEXT.test(text)) return null;
  const n = Number(text);
  return n <= INT_MAX ? n : null;
}

/** 내려받기 주소의 파일 이름(`<버전>.zip`)에서 버전을 꺼낸다. 모양이 틀리면 null (DB도 디스크도 보기 전에 거른다) */
export function parseBundleFile(name: string): number | null {
  const m = /^([1-9][0-9]{0,9})\.zip$/.exec(name);
  return m ? versionFromText(m[1]) : null;
}

/** `?failed=`의 값. 모양이 틀리면 null — 오류를 내지 않고 무시한다 (앱 설계 5.2 "실패 알리기") */
export function parseFailed(text: string | null): number | null {
  return text === null ? null : versionFromText(text);
}

/**
 * 내려받기 열쇠 비교. 걸리는 시간이 맞은 글자 수에 따라 달라지지 않게 한다:
 * 두 값의 SHA-256(길이가 같다)을 `timingSafeEqual`로 견준다. 받은 열쇠가 없으면 거짓.
 */
export function keysMatch(expected: string, given: string | null): boolean {
  if (given === null) return false;
  const a = createHash('sha256').update(expected, 'utf8').digest();
  const b = createHash('sha256').update(given, 'utf8').digest();
  return timingSafeEqual(a, b);
}
