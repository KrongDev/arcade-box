import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import type { KeyValueStore } from '../types.ts';

/**
 * 폰의 비밀값 저장소 — 안드로이드 키 저장소(Keystore)·아이폰 키체인으로 암호화해 둔다 (스펙 5.6, 5.11).
 * 기기 비밀값과 세션 토큰만 여기에 둔다. `@aparajita/capacitor-secure-storage`를 쓰는 유일한 곳이다.
 *
 * 실패는 삼키지 않고 던진다: 읽지 못한 것을 "없음"으로 보면 세션 쪽이 새 비밀값을 만들어 덮고, 원래 손님 계정을 잃는다.
 * 키 앞에 붙는 말(prefix)은 부품의 기본값을 쓴다. 아이폰 키체인을 iCloud로 함께 쓰지(synchronize) 않는다 (기본값 false).
 */
export const secureSecrets: KeyValueStore = {
  getItem: async (key) => (await SecureStorage.getItem(key)) ?? null,
  setItem: (key, value) => SecureStorage.setItem(key, value),
  removeItem: (key) => SecureStorage.removeItem(key),
};
