import type { CapacitorConfig } from '@capacitor/cli';

/**
 * 폰 앱(Capacitor) 설정. 웹 빌드(`npm run build`)의 결과 dist/를 앱에 넣는다.
 * appId는 스토어에 한 번 올리면 바꿀 수 없다.
 */
const config: CapacitorConfig = {
  appId: 'com.geonbox.arcadebox',
  appName: '아케이드박스',
  webDir: 'dist',
  // 부품을 부른 결과(비밀값 저장소에서 읽은 세션 토큰 포함)와 콘솔을 logcat에 적지 않는다. 기본값('debug')은 디버그 빌드에서 적는다 (스펙 5.11)
  loggingBehavior: 'none',
  android: {
    // 출시 빌드에서는 WebView 디버깅을 끈다
    webContentsDebuggingEnabled: false,
    // 웹이 (다시) 뜰 때 시작 화면과 같은 남색이라 번쩍이지 않는다 (스펙 5.2 "갈아 끼우기")
    backgroundColor: '#101433',
  },
  plugins: {
    SystemBars: {
      // 화면 끝까지 그리고(viewport-fit=cover), 시스템 바 높이는 env(safe-area-inset-*)로 받는다
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
    },
    // 묶음 갈아 끼우기 (스펙 5.2). 새 묶음이 10초 안에 켜졌다고 알리지 않으면 들어 있던 묶음으로 되돌린다.
    // 지우는 것은 앱이 정한다 (지금 것과 직전에 잘 켜진 것을 남긴다). 부품의 appId(Capawesome Cloud)는 넣지 않는다:
    // 클라우드 기능을 쓰지 않고, 부품이 그 회사 서버에 닿지 않게 한다 (스펙 5.11). 구조 테스트가 이 값을 본다
    LiveUpdate: {
      readyTimeout: 10000,
      autoDeleteBundles: false,
    },
  },
};

export default config;
