/**
 * 게임 화면 전용 아이콘 — icons.tsx와 같은 규격(24 뷰박스, currentColor).
 */
import { COIN } from '../coin.ts';
import { ArcadeIcon } from '../pixel/ArcadeIcon';

type IconProps = {
  size?: string | number;
};

export function Pause({ size = '1em' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1.5" />
      <rect x="14" y="5" width="4" height="14" rx="1.5" />
    </svg>
  );
}

/** 코인 — 픽셀 동전 (코인은 하나라서 색도 하나다). 글자와 같은 높이로 놓인다 */
export function Coin({ size = '1em' }: IconProps) {
  return <ArcadeIcon name="coin" size={size} coin={COIN} />;
}

/** 자물쇠 */
export function Lock({ size = '1em' }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7 10V8a5 5 0 0 1 10 0v2h.5A1.5 1.5 0 0 1 19 11.5v8a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-8A1.5 1.5 0 0 1 6.5 10H7Zm2 0h6V8a3 3 0 0 0-6 0v2Z" />
    </svg>
  );
}
