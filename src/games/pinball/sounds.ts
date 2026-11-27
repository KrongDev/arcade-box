import { noise, soundTable, tone } from '../../ui/sound/engine.ts';

/**
 * 핀볼 소리 표 — 높이·길이·파형은 예전 ui/sound/engine.ts의 값 그대로다.
 * 효과음 설정을 끄면 엔진이 함께 끈다.
 */
export type PinballSound =
  | 'launch'
  | 'bumper'
  | 'flip'
  | 'sling'
  | 'target'
  | 'bank'
  | 'rollover'
  | 'lanes'
  | 'saucer'
  | 'jackpot'
  | 'multiball'
  | 'ballSave'
  | 'combo'
  | 'blast'
  | 'milestone'
  | 'drain'
  | 'spinner'
  | 'ramp'
  | 'rail'
  | 'kickback'
  | 'bonus';

export const playSound = soundTable<PinballSound>({
  launch: {
    play: (ac, t) => {
      tone(ac, t, 180, 0.25, 'sawtooth', 0.08, 520);
    },
  },
  bumper: {
    gap: 45,
    play: (ac, t) => {
      // 통통 튀는 소리: 높은 음이 짧게 떨어지고 낮은 '퉁'이 받친다
      const f = 520 + Math.random() * 260;
      tone(ac, t, f, 0.09, 'square', 0.05, f * 0.6);
      tone(ac, t, 150, 0.12, 'sine', 0.12, 70);
    },
  },
  flip: {
    gap: 30,
    play: (ac, t) => {
      tone(ac, t, 180, 0.05, 'square', 0.03, 90);
      noise(ac, t, 0.04, 0.06);
    },
  },
  sling: {
    gap: 40,
    play: (ac, t) => {
      noise(ac, t, 0.07, 0.18);
      tone(ac, t, 620, 0.09, 'square', 0.05, 240);
    },
  },
  target: {
    gap: 30,
    play: (ac, t) => {
      tone(ac, t, 880, 0.06, 'triangle', 0.07);
      tone(ac, t + 0.05, 1320, 0.08, 'triangle', 0.06);
      noise(ac, t, 0.05, 0.08);
    },
  },
  bank: {
    play: (ac, t) => {
      [659, 784, 988, 1319, 1568].forEach((f, i) => tone(ac, t + i * 0.06, f, 0.16, 'square', 0.05));
    },
  },
  rollover: {
    gap: 40,
    play: (ac, t) => {
      tone(ac, t, 1175, 0.08, 'sine', 0.08);
    },
  },
  lanes: {
    play: (ac, t) => {
      [784, 988, 1175, 1568].forEach((f, i) => tone(ac, t + i * 0.07, f, 0.2, 'triangle', 0.08));
      tone(ac, t + 0.3, 2093, 0.3, 'sine', 0.05);
    },
  },
  saucer: {
    play: (ac, t) => {
      tone(ac, t, 110, 0.18, 'sine', 0.18, 60);
      tone(ac, t + 0.08, 330, 0.3, 'triangle', 0.06, 660);
    },
  },
  jackpot: {
    play: (ac, t) => {
      [523, 659, 784, 1047].forEach((f) => tone(ac, t, f, 0.5, 'square', 0.035));
      [659, 784, 1047, 1319].forEach((f) => tone(ac, t + 0.22, f, 0.6, 'square', 0.035));
      noise(ac, t, 0.3, 0.12);
    },
  },
  multiball: {
    play: (ac, t) => {
      for (let i = 0; i < 4; i++) tone(ac, t + i * 0.12, 440 + i * 110, 0.12, 'sawtooth', 0.05, 880 + i * 110);
    },
  },
  ballSave: {
    play: (ac, t) => {
      tone(ac, t, 988, 0.14, 'triangle', 0.08);
      tone(ac, t + 0.12, 1319, 0.24, 'triangle', 0.08);
    },
  },
  combo: {
    play: (ac, t) => {
      tone(ac, t, 1047, 0.07, 'square', 0.04, 1568);
    },
  },
  blast: {
    gap: 90,
    play: (ac, t) => {
      noise(ac, t, 0.18, 0.3);
      tone(ac, t, 90, 0.22, 'sine', 0.22, 40);
    },
  },
  milestone: {
    play: (ac, t) => {
      [523, 659, 784, 1047].forEach((f, i) => tone(ac, t + i * 0.08, f, 0.18, 'triangle', 0.08));
    },
  },
  drain: {
    play: (ac, t) => {
      tone(ac, t, 330, 0.4, 'triangle', 0.09, 110);
    },
  },
  spinner: {
    gap: 45,
    play: (ac, t) => {
      // 판이 한 번 돌 때마다 '틱'
      tone(ac, t, 1480 + Math.random() * 180, 0.035, 'square', 0.035);
    },
  },
  ramp: {
    play: (ac, t) => {
      // 올라가는 소리: 음이 미끄러지듯 높아진 뒤 맑게 울린다
      tone(ac, t, 330, 0.28, 'triangle', 0.08, 1320);
      tone(ac, t + 0.24, 1568, 0.22, 'sine', 0.07);
    },
  },
  rail: {
    play: (ac, t) => {
      // 레일을 타고 내려가는 소리: 높은 데서 낮은 데로
      tone(ac, t, 1175, 0.4, 'sine', 0.05, 392);
      noise(ac, t, 0.3, 0.05);
    },
  },
  kickback: {
    play: (ac, t) => {
      // 스프링이 공을 차 올린다
      noise(ac, t, 0.06, 0.2);
      tone(ac, t, 140, 0.16, 'sine', 0.18, 520);
    },
  },
  bonus: {
    play: (ac, t) => {
      [988, 1319, 1760].forEach((f, i) => tone(ac, t + i * 0.07, f, 0.14, 'triangle', 0.07));
    },
  },
});
