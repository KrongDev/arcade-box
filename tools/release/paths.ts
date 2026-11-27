import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * 묶음 도구가 쓰는 자리 (스펙 5.3). 개인 키는 저장소 밖에만 둔다.
 * - 운영 키: `~/dev/secrit/arcade-box-bundle/private.pem`
 * - 개발용(로컬 서버에서 확인하는) 키: `~/dev/secrit/arcade-box-bundle/dev/private.pem`
 * - 환경 변수 `ARCADE_BUNDLE_KEY`가 있으면 그 경로를 쓴다 (운영·개발 둘 다).
 */

export const REPO_ROOT: string = new URL('../../', import.meta.url).pathname.replace(/\/$/, '');
/** 만든 묶음(`<버전>.zip`)과 그 정보(`<버전>.json`)를 두는 곳. git이 무시한다 (`/release/`) */
export const RELEASE_DIR: string = join(REPO_ROOT, 'release');
export const SERVER_DIR: string = join(REPO_ROOT, 'server');
export const ADMIN_SH: string = join(SERVER_DIR, 'scripts', 'admin.sh');

export const STORE_KEY_PATH: string = join(homedir(), 'dev', 'secrit', 'arcade-box-bundle', 'private.pem');
export const DEV_KEY_PATH: string = join(homedir(), 'dev', 'secrit', 'arcade-box-bundle', 'dev', 'private.pem');

/** 서명에 쓸 개인 키의 경로. `local`이면 개발용 */
export function keyPath(env: Record<string, string | undefined>, local: boolean): string {
  const fromEnv = env.ARCADE_BUNDLE_KEY;
  if (fromEnv) return fromEnv;
  return local ? DEV_KEY_PATH : STORE_KEY_PATH;
}

/** 로컬 서버 주소. 개발 compose의 기본(8080)과 같고, `ARCADE_LOCAL_API_BASE`로 바꾼다 */
export function localApiBase(env: Record<string, string | undefined>): string {
  return (env.ARCADE_LOCAL_API_BASE || 'http://localhost:8080').replace(/\/+$/, '');
}
