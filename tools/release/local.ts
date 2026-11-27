import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RELEASE_DIR } from './paths.ts';

/**
 * 로컬 서버로 확인하는 빌드의 설정 (스펙 5.3 "로컬에서 확인할 때는 개발용 키 쌍을 따로 써요").
 * 에뮬레이터·테스터 폰에 넣는 확인용 앱(`npm run build:android:rehearsal`)과 `npm run release -- --local`로 올리는 묶음이
 * 같은 설정으로 빌드돼야 갈아 끼운 뒤에도 같은 서버·같은 키·같은 로그인으로 돈다. 그래서 확인용 앱을 빌드할 때
 * 설정을 `release/local.json`에 적고, 묶음을 올릴 때 환경 변수가 없으면 그 값을 따른다.
 */

export interface LocalSettings {
  /** 로컬 서버 주소 (끝의 / 없이) */
  apiBase: string;
  /** 개발용 로그인(서버의 AUTH_DEV와 짝)을 켠다 */
  devLogin: boolean;
}

export interface SavedLocal extends LocalSettings {
  /** 그 앱에 넣은 공개 키 (개발용 키) */
  publicKey: string;
}

const STORE_API = 'https://arcade-api.geonbox.com';
const DEFAULT_API = 'http://localhost:8080';
export const LOCAL_FILE: string = join(RELEASE_DIR, 'local.json');

export function localSettings(env: Record<string, string | undefined>, saved: SavedLocal | null): LocalSettings {
  const apiBase = (env.ARCADE_LOCAL_API_BASE || saved?.apiBase || DEFAULT_API).replace(/\/+$/, '');
  if (!/^https?:\/\/[A-Za-z0-9.-]+(:[0-9]+)?$/.test(apiBase)) throw new Error(`로컬 서버 주소는 http(s)://호스트[:포트] 모양이어야 해요: ${apiBase}`);
  if (apiBase === STORE_API) throw new Error('로컬 확인용 빌드에 운영 서버 주소를 쓰지 않아요 (ARCADE_LOCAL_API_BASE)');
  const flag = env.ARCADE_DEV_LOGIN;
  if (flag !== undefined && flag !== '' && flag !== '0' && flag !== '1') throw new Error('ARCADE_DEV_LOGIN은 1(켬)이나 0(끔)이에요');
  const devLogin = flag === '1' ? true : flag === '0' ? false : (saved?.devLogin ?? false);
  return { apiBase, devLogin };
}

/** 확인용 빌드(vite --mode rehearsal)에 넘기는 환경 변수. 셋을 모두 적어 .env 파일의 값이 끼어들지 못하게 한다 */
export function rehearsalEnv(settings: LocalSettings, publicKey: string, version: number | null): Record<string, string> {
  return {
    VITE_API_BASE: settings.apiBase,
    VITE_DEV_BUNDLE_PUBLIC_KEY: publicKey,
    VITE_DEV_LOGIN: settings.devLogin ? '1' : '',
    ARCADE_BUNDLE_VERSION: version === null ? '' : String(version),
  };
}

export function readSavedLocal(): SavedLocal | null {
  if (!existsSync(LOCAL_FILE)) return null;
  try {
    const raw = JSON.parse(readFileSync(LOCAL_FILE, 'utf8')) as Partial<SavedLocal>;
    if (typeof raw.apiBase === 'string' && typeof raw.devLogin === 'boolean' && typeof raw.publicKey === 'string') {
      return { apiBase: raw.apiBase, devLogin: raw.devLogin, publicKey: raw.publicKey };
    }
  } catch {
    // 깨져 있으면 없는 것으로 본다
  }
  return null;
}

export function saveLocal(saved: SavedLocal): void {
  mkdirSync(RELEASE_DIR, { recursive: true });
  writeFileSync(LOCAL_FILE, JSON.stringify(saved, null, 2) + '\n');
}
