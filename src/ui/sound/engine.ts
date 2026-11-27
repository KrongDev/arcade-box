/**
 * 효과음 엔진 — 음원 파일 없이 Web Audio로 짧게 합성한다(저작권 확인이 필요 없다).
 * 설정에서 끌 수 있고, 앱이 백그라운드로 가면 즉시 멈춘다. 끄면 게임의 소리도 함께 꺼진다.
 * 소리를 내는 방법(tone·noise)과 앱 화면이 함께 쓰는 소리(playSfx)만 여기 둔다.
 * 게임마다의 소리는 그 게임 폴더의 sounds.ts가 soundTable로 만든다 (스펙 5.5).
 */

let enabled = true;

/** iOS는 오디오 장치를 못 잡으면 resume()을 InvalidStateError로 거절한다. 효과음 하나 못 내는 일이라 조용히 넘긴다 */
function quiet(p: Promise<void> | undefined): void {
  p?.catch(() => undefined);
}
let ctx: AudioContext | null = null;


export function setSoundEnabled(on: boolean): void {
  enabled = on;
  if (!on) quiet(ctx?.suspend());
}

function audio(): AudioContext | null {
  if (ctx) return ctx;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    ctx = Ctor ? new Ctor() : null;
  } catch {
    ctx = null;
  }
  return ctx;
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) quiet(ctx.suspend());
    else if (enabled) quiet(ctx.resume());
  });
}

export function tone(ac: AudioContext, at: number, freq: number, dur: number, type: OscillatorType, gain: number, slideTo?: number) {
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

export function noise(ac: AudioContext, at: number, dur: number, gain: number) {
  const length = Math.floor(ac.sampleRate * dur);
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  const src = ac.createBufferSource();
  const g = ac.createGain();
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 900;
  src.buffer = buffer;
  g.gain.value = gain;
  src.connect(filter).connect(g).connect(ac.destination);
  src.start(at);
}

/** 소리 하나: 합성하는 법과, 너무 잦으면 건너뛰는 최소 간격(ms) */
export interface SoundDef {
  gap?: number;
  play: (ac: AudioContext, t: number) => void;
}

/** 소리 표를 받아 이름으로 소리를 내는 함수를 만든다. 최소 간격은 표마다 따로 센다 */
export function soundTable<K extends string>(defs: Record<K, SoundDef>): (name: K) => void {
  const lastPlayed = new Map<K, number>();
  return (name) => {
    if (!enabled || (typeof document !== 'undefined' && document.hidden)) return;
    const def = defs[name];
    const now = performance.now();
    if (now - (lastPlayed.get(name) ?? 0) < (def.gap ?? 0)) return;
    lastPlayed.set(name, now);

    const ac = audio();
    if (!ac) return;
    if (ac.state === 'suspended') quiet(ac.resume());
    def.play(ac, ac.currentTime);
  };
}

/** 앱 화면이 함께 쓰는 소리 */
export type Sfx = 'coin' | 'buy' | 'lockShake' | 'unlock' | 'win' | 'reward';

export const playSfx: (name: Sfx) => void = soundTable<Sfx>({
  coin: {
    play: (ac, t) => {
      tone(ac, t, 988, 0.08, 'square', 0.06);
      tone(ac, t + 0.07, 1319, 0.16, 'square', 0.06);
    },
  },
  win: {
    play: (ac, t) => {
      [523, 659, 784, 1047, 1319].forEach((f, i) => tone(ac, t + i * 0.09, f, 0.22, 'triangle', 0.08));
    },
  },
  buy: {
    play: (ac, t) => {
      tone(ac, t, 784, 0.1, 'triangle', 0.07);
      tone(ac, t + 0.09, 1175, 0.2, 'triangle', 0.07);
    },
  },
  // 출석 보상 (예전 이름 powerUp — 벽돌깨기 아이템 소리와 같은 소리다)
  reward: {
    play: (ac, t) => {
      [523, 784, 1047, 1568].forEach((f, i) => tone(ac, t + i * 0.05, f, 0.12, 'triangle', 0.07));
    },
  },
  lockShake: {
    // 자물쇠가 덜컥거리는 짧은 금속음
    play: (ac, t) => {
      [0, 0.12, 0.24].forEach((d) => tone(ac, t + d, 300, 0.05, 'square', 0.035, 240));
    },
  },
  unlock: {
    // 자물쇠가 '쩍' 부서지고, 밝은 소리가 올라간다
    play: (ac, t) => {
      noise(ac, t, 0.12, 0.16);
      tone(ac, t, 180, 0.12, 'square', 0.06, 90);
      [659, 880, 1175, 1568, 2093].forEach((f, i) => tone(ac, t + 0.14 + i * 0.07, f, 0.2, 'triangle', 0.07));
    },
  },
});
