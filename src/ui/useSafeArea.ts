import { useEffect, useState } from 'react';
import { platform, type Insets } from '../platform';

export type { Insets } from '../platform';

/** 상단 안전 여백(상태 바) 아래에 더 띄우는 숨 쉴 틈 */
export const NAV_BAR_OFFSET = 12;

/** 화면 가장자리 안전 여백 (노치·상태 바·홈 표시줄) */
export function useSafeArea(): Insets {
  const [insets, setInsets] = useState<Insets>(platform.safeArea.get);
  useEffect(() => platform.safeArea.subscribe(setInsets), []);
  return insets;
}
