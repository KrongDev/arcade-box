package com.geonbox.arcadebox;

import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import com.geonbox.arcadebox.kakao.KakaoLoginPlugin;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    private volatile SplashGate gate;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 첫 화면(스펙 5.2 ①)을 웹의 첫 그림이 보일 때까지 둔다 (SplashGate). 웹의 첫 그림(index.html의 boot-splash)이
        // 같은 자리·크기의 같은 아이콘이라, 그사이에 아이콘 없는 빈 남색 화면이 끼지 않고 이어져 보인다
        long started = SystemClock.uptimeMillis();
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        splash.setKeepOnScreenCondition(() -> gate == null || gate.keep(SystemClock.uptimeMillis()));
        // 우리 카카오 로그인 부품 (광고·카카오 설계 5.2). npm 부품이 아니라서 Bridge가 만들어지기 전에 직접 등록한다.
        // 카카오 네이티브 앱 키(app.config.json)가 비면 등록하지 않는다: 웹이 부품을 찾지 못해 카카오 버튼을 그리지 않는다
        if (!BuildConfig.KAKAO_NATIVE_APP_KEY.isEmpty()) {
            registerPlugin(KakaoLoginPlugin.class);
        }
        super.onCreate(savedInstanceState);
        // 받은 묶음이 지금 묶음이면 Bridge가 파일 경로로 setServerBasePath를 불러 페이지를 두 번 읽는다 (들어 있던 묶음은 자산 경로 "public")
        String basePath = bridge.getServerBasePath();
        int expectedLoads = basePath != null && basePath.startsWith("/") ? 2 : 1;
        gate = new SplashGate(expectedLoads, started);
        bridge.addWebViewListener(
            new WebViewListener() {
                @Override
                public void onPageStarted(WebView view) {
                    gate.onPageStarted(SystemClock.uptimeMillis());
                }

                @Override
                public void onPageCommitVisible(WebView view, String url) {
                    gate.onPageCommitVisible(SystemClock.uptimeMillis());
                }
            }
        );
    }
}
