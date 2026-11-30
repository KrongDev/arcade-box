import type { Insets, Platform } from './types.ts';

/** 폰과 브라우저 구현이 함께 쓰는 것 */

/** 스토어의 앱 페이지 (아이폰 주소는 3번 작업에서 더한다) */
export const STORE_URL = 'https://play.google.com/store/apps/details?id=com.geonbox.arcadebox';

/**
 * 화면 가장자리 안전 여백. 앱은 viewport-fit=cover로 화면 끝까지 그리고,
 * WebView가 env(safe-area-inset-*)에 상태 바·내비게이션 바 높이를 넣어 준다(Capacitor SystemBars).
 * 브라우저에서는 노치가 없으면 모두 0이다.
 */
export function readInsets(): Insets {
  if (typeof document === 'undefined' || !document.body) return { top: 0, bottom: 0, left: 0, right: 0 };
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);
  const s = getComputedStyle(probe);
  const insets = {
    top: parseFloat(s.paddingTop) || 0,
    right: parseFloat(s.paddingRight) || 0,
    bottom: parseFloat(s.paddingBottom) || 0,
    left: parseFloat(s.paddingLeft) || 0,
  };
  probe.remove();
  return insets;
}

/** 연결이 돌아왔다는 알림 — 폰(웹뷰)과 브라우저 모두 window의 online 이벤트다 (새 부품이나 권한이 없다) */
export function onWindowOnline(handler: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const listener = () => handler();
  window.addEventListener('online', listener);
  return () => window.removeEventListener('online', listener);
}

export const cssSafeArea: Platform['safeArea'] = {
  get: readInsets,
  subscribe(listener) {
    const update = () => listener(readInsets());
    window.addEventListener('resize', update);
    // 처음 그려진 뒤 시스템 바 높이가 들어오는 경우가 있어 한 번 더 읽는다
    const timer = window.setTimeout(update, 300);
    return () => {
      window.removeEventListener('resize', update);
      window.clearTimeout(timer);
    };
  },
};
