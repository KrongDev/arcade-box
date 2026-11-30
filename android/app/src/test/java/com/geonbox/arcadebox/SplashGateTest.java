package com.geonbox.arcadebox;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** 첫 화면을 언제 걷나 (스펙 5.2 ①→②). 시각은 ms, 켠 때가 0이다 */
public class SplashGateTest {

    @Test
    public void 들어_있던_묶음은_한_번_읽으므로_첫_그림이_보이면_걷는다() {
        SplashGate gate = new SplashGate(1, 0);
        assertTrue(gate.keep(100));
        gate.onPageStarted(200);
        assertTrue(gate.keep(300));
        gate.onPageCommitVisible(900);
        assertFalse(gate.keep(901));
    }

    @Test
    public void 받은_묶음은_두_번_읽으므로_두_번째_읽기의_그림까지_둔다() {
        SplashGate gate = new SplashGate(2, 0);
        gate.onPageStarted(100);
        gate.onPageCommitVisible(500);
        // 첫 번째 읽기의 그림: Capacitor가 곧 다시 읽어 화면을 비운다
        assertTrue(gate.keep(600));
        gate.onPageStarted(900);
        assertTrue(gate.keep(1200));
        gate.onPageCommitVisible(1400);
        assertFalse(gate.keep(1401));
    }

    @Test
    public void 두_번_읽는다고_짚었는데_새_읽기가_오지_않으면_첫_그림_뒤_잠시_뒤에_걷는다() {
        SplashGate gate = new SplashGate(2, 0);
        gate.onPageStarted(100);
        gate.onPageCommitVisible(500);
        assertTrue(gate.keep(500 + SplashGate.SETTLE_MS - 1));
        assertFalse(gate.keep(500 + SplashGate.SETTLE_MS));
    }

    @Test
    public void 그림이_끝내_보이지_않아도_3초에_걷는다() {
        SplashGate gate = new SplashGate(2, 0);
        gate.onPageStarted(100);
        assertTrue(gate.keep(SplashGate.MAX_MS - 1));
        assertFalse(gate.keep(SplashGate.MAX_MS));
        // 그림을 기다리는 중이어도 같다
        SplashGate waiting = new SplashGate(2, 0);
        waiting.onPageStarted(100);
        waiting.onPageCommitVisible(2900);
        assertFalse(waiting.keep(SplashGate.MAX_MS));
    }

    @Test
    public void 그림_뒤에_새_읽기가_시작되면_그_읽기의_그림까지_다시_기다린다() {
        SplashGate gate = new SplashGate(1, 0);
        gate.onPageStarted(100);
        gate.onPageStarted(150);
        gate.onPageCommitVisible(400);
        assertFalse(gate.keep(401));
        // 기다리는 수를 넘긴 읽기라도, 그림 전에 새로 시작하면 다시 붙잡는다
        SplashGate again = new SplashGate(2, 0);
        again.onPageStarted(100);
        again.onPageCommitVisible(300);
        again.onPageStarted(350);
        assertTrue(again.keep(300 + SplashGate.SETTLE_MS + 10));
        again.onPageCommitVisible(800);
        assertFalse(again.keep(801));
    }
}
