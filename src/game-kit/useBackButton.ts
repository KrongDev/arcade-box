import { useEffect } from 'react';
import { platform } from '../platform';

/**
 * 뒤로 버튼(안드로이드)·Esc를 받는다 — 게임 화면이 자기 단계(고르기·플레이·결과)마다 할 일을 정할 때 쓴다.
 * 게임은 platform을 바로 가져오지 않으므로 game-kit이 이어 준다.
 */
export function useBackButton(handler: () => void): void {
  useEffect(() => platform.onBack(handler), [handler]);
}
