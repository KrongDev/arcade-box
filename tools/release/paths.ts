import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * 묶음 도구가 쓰는 자리 (스펙 5.3). 개인 키는 저장소 밖에만 둔다.
 * - 운영 키: `~/dev/secrit/arcade-box-bundle/private.pem`
 * - 개발용(로컬 서버에서 확인하는) 키: `~/dev/secrit/arcade-box-bundle/dev/private.pem`
 * - 환경 변수 `ARCADE_BUNDLE_KEY`는 로컬 쪽(개발용 키, `--local`·`keygen --dev`·`build:android:rehearsal`) 경로만 바꾼다.
 *   운영 쪽 키 자리는 하나라서 바꾸지 않는다: 시험용 키가 스토어용 판정·운영 묶음의 서명에 끼어들지 못하게 (지휘자 결정).
 *   확인용 앱을 운영 키로 만들 때는 `ARCADE_BUNDLE_KEY=<운영 키> npm run build:android:rehearsal`처럼 로컬 쪽에 넘긴다.
 */

export const REPO_ROOT: string = new URL('../../', import.meta.url).pathname.replace(/\/$/, '');
/** 만든 묶음(`<버전>.zip`)과 그 정보(`<버전>.json`)를 두는 곳. git이 무시한다 (`/release/`) */
export const RELEASE_DIR: string = join(REPO_ROOT, 'release');
export const SERVER_DIR: string = join(REPO_ROOT, 'server');
export const ADMIN_SH: string = join(SERVER_DIR, 'scripts', 'admin.sh');

export const STORE_KEY_PATH: string = join(homedir(), 'dev', 'secrit', 'arcade-box-bundle', 'private.pem');
export const DEV_KEY_PATH: string = join(homedir(), 'dev', 'secrit', 'arcade-box-bundle', 'dev', 'private.pem');

/** 서명에 쓸 개인 키의 경로. `local`이면 개발용(ARCADE_BUNDLE_KEY로 바꿀 수 있다), 아니면 운영 키 자리 하나 */
export function keyPath(env: Record<string, string | undefined>, local: boolean): string {
  if (!local) return STORE_KEY_PATH;
  return env.ARCADE_BUNDLE_KEY || DEV_KEY_PATH;
}
