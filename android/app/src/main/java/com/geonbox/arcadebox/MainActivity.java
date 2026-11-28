package com.geonbox.arcadebox;

import android.os.Bundle;
import android.os.SystemClock;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    /** 웹이 끝내 그려지지 않아도 첫 화면을 이보다 오래 붙잡지 않는다 */
    private static final long SPLASH_MAX_MS = 3000;

    private volatile boolean webVisible = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 첫 화면(스펙 5.2 ①)을 웹의 첫 그림이 보일 때까지 둔다. 웹의 첫 그림(index.html의 boot-splash)이 같은 자리·크기의
        // 같은 아이콘이라, 그사이에 아이콘 없는 빈 남색 화면이 끼지 않고 이어져 보인다
        long started = SystemClock.uptimeMillis();
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        splash.setKeepOnScreenCondition(() -> !webVisible && SystemClock.uptimeMillis() - started < SPLASH_MAX_MS);
        super.onCreate(savedInstanceState);
        bridge.addWebViewListener(
            new WebViewListener() {
                @Override
                public void onPageCommitVisible(WebView view, String url) {
                    webVisible = true;
                }
            }
        );
    }
}
