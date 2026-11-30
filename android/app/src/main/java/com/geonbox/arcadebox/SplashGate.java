package com.geonbox.arcadebox;

/**
 * 첫 화면(스펙 5.2 ①)을 언제 걷나. 웹의 첫 그림(index.html의 boot-splash, 같은 자리·크기의 같은 아이콘)이 보일 때 걷는다.
 *
 * 받은 묶음으로 켤 때 Capacitor(Bridge)는 페이지를 두 번 읽는다: 받은 묶음의 경로로 setServerBasePath를 부르면서 loadUrl을
 * 미뤄 두고, 바로 또 loadUrl을 부른다. 첫 번째 읽기의 그림에서 걷으면 두 번째 읽기가 화면을 비워 아이콘 없는 남색 화면이 낀다.
 * 그래서 몇 번 읽을지(expectedLoads)를 받아 그 읽기의 그림까지 둔다. 짚은 수가 틀려도 오래 붙잡지 않게:
 * 그림 뒤 SETTLE_MS 안에 새 읽기가 시작되지 않으면 걷고, 무엇이든 MAX_MS에는 걷는다.
 * 안드로이드를 모르는 순수 클래스라 JUnit이 본다 (src/test/.../SplashGateTest.java).
 */
final class SplashGate {

    /** 무엇이든 이보다 오래 붙잡지 않는다 */
    static final long MAX_MS = 3000;
    /** 그림 뒤 이만큼 새 읽기가 없으면 더 기다리지 않는다 (에뮬레이터에서 두 읽기 사이가 1초 안쪽이었다) */
    static final long SETTLE_MS = 1500;

    private final int expectedLoads;
    private final long startedAt;
    private int loadsStarted = 0;
    /** 지금 읽기의 그림이 보인 때. 새 읽기가 시작되면 지운다 */
    private Long committedAt = null;
    private int committedLoad = 0;

    SplashGate(int expectedLoads, long startedAt) {
        this.expectedLoads = expectedLoads;
        this.startedAt = startedAt;
    }

    synchronized void onPageStarted(long now) {
        loadsStarted++;
        committedAt = null;
    }

    synchronized void onPageCommitVisible(long now) {
        committedAt = now;
        committedLoad = Math.max(loadsStarted, 1);
    }

    /** 첫 화면을 더 둘지 */
    synchronized boolean keep(long now) {
        if (now - startedAt >= MAX_MS) return false;
        if (committedAt == null) return true;
        if (committedLoad >= expectedLoads) return false;
        return now - committedAt < SETTLE_MS;
    }
}
