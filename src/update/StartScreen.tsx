import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { FlowState } from './flow.ts';
import { versionLabel } from './record.ts';
import { BALL, BUMPER, CABINET, CHEVRON, type Sprite } from './sprites.ts';
import './start-screen.css';
import './start-lane.css';

/**
 * 시작 화면 (스펙 5.2, 시안 `start-screen.html`의 B "공이 굴러가는 길"). 손으로 넘길 수 없고 저절로 지나간다.
 *
 * 흐름(flow.ts)이 알린 상태를 차례로 보여 준다. 상태마다 가장 짧게 보이는 시간을 두어 깜빡이지 않게 하지만,
 * 서버 답을 기다리게 하지는 않는다 (새 버전이 없고 답이 빠르면 첫 화면부터 넘어가기 시작까지 약 1.3초, 스펙: 켠 지 2초 안에 메인 화면):
 *   splash(첫 화면과 같은 그림) 0.08초 → on(아이콘이 올라가고 로고) 0.35초 → check 0.2초 → 공이 굴러감 0.25초 → ready 0.4초
 * 받는 중에는 받은 만큼 공이 굴러간다. 연결 없음·오래 걸림은 읽을 수 있게 1.3초 보여 준다.
 *
 * 넘어가기 (⑦): 메인 화면이 뒤에 그려지면(canLeave) 시작 화면 층을 메인 화면 오락기의 화면 자리(.machine-crt를 그때 잰 값)로
 * 0.85초 동안 줄이고 0.3초 동안 사라지게 한다. 움직임을 줄이는 설정이면 줄이지 않고 0.3초 동안 사라지게만 한다.
 */

type Shown = 'splash' | 'on' | 'check' | 'roll' | 'down' | 'ready' | 'off' | 'slow' | 'blocked';

/** 상태마다 가장 짧게 보이는 시간 (ms) */
const MIN_MS: Record<Shown, number> = { splash: 80, on: 350, check: 200, roll: 250, down: 0, ready: 400, off: 1300, slow: 1300, blocked: 0 };
const ZOOM_MS = 850;
const FADE_MS = 300;
const EASE = 'cubic-bezier(.66,0,.2,1)';
const MB = 1024 * 1024;

/** 시안의 별 자리 (390×844 기준 x, y, 색, 깜빡임 늦춤) */
const STARS: ReadonlyArray<readonly [number, number, string, number]> = [
  [50, 146, '#ffe14d', 0],
  [336, 124, '#a6e6ff', 0.6],
  [312, 226, '#ffb6d6', 1.3],
  [56, 268, '#a6e6ff', 0.9],
  [350, 344, '#ffe14d', 0.3],
  [34, 520, '#ffb6d6', 1.6],
  [326, 536, '#a6e6ff', 0.7],
  [96, 548, '#ffe14d', 1.9],
];

function fromFlow(phase: FlowState['phase']): Shown {
  if (phase === 'download') return 'down';
  if (phase === 'offline') return 'off';
  return phase;
}

/** 지금 보이는 것과 흐름의 상태로 다음에 보일 것 */
function nextShown(shown: Shown, flow: FlowState | null): Shown {
  const phase = flow?.phase;
  switch (shown) {
    case 'splash':
      return 'on';
    case 'on':
      // 방금 받은 묶음으로 다시 떴으면 준비 완료부터. 아니면 늘 확인 중을 거친다
      if (!flow) return 'on';
      return flow.fresh && phase === 'ready' ? 'ready' : 'check';
    case 'check':
      if (!phase || phase === 'check') return 'check';
      // 받을 것이 없으면 공이 끝까지 굴러가 범퍼를 친다
      return phase === 'ready' ? 'roll' : fromFlow(phase);
    case 'roll':
      return 'ready';
    case 'down':
      return !phase || phase === 'download' ? 'down' : fromFlow(phase);
    default:
      return shown;
  }
}

const TAG: Record<Shown, string> = { splash: '', on: 'POWER ON', check: 'CHECK', roll: 'CHECK', down: 'UPDATE', ready: 'READY', off: 'OFFLINE', slow: 'UPDATE', blocked: 'UPDATE' };
/** 위쪽 오른쪽 단계 칸 (확인 · 받기 · 시작) 가운데 켜진 수 */
const STEPS: Record<Shown, number> = { splash: 0, on: 0, check: 1, roll: 1, down: 2, ready: 3, off: 3, slow: 3, blocked: 1 };
const MESSAGE: Partial<Record<Shown, { text: string; dots?: boolean }>> = {
  check: { text: '최신 버전 확인 중', dots: true },
  roll: { text: '최신 버전 확인 중', dots: true },
  down: { text: '새 버전 받는 중', dots: true },
  ready: { text: '준비 완료!' },
  off: { text: '지금 버전으로 시작해요' },
  slow: { text: '지금 버전으로 시작해요' },
  blocked: { text: '앱을 업데이트해 주세요' },
};

const mb = (bytes: number) => (bytes / MB).toFixed(1);
const ratioOf = (flow: FlowState | null) => (flow && flow.total > 0 ? Math.min(1, Math.max(0, flow.received / flow.total)) : 0);

function SpriteSvg({ sprite, viewBox, className, children }: { sprite: Sprite; viewBox: string; className?: string; children?: ReactNode }) {
  return (
    <svg className={className} viewBox={viewBox} shapeRendering="crispEdges" aria-hidden="true">
      {sprite.map(([fill, d]) => (
        <path key={fill + d.length} fill={fill} d={d} />
      ))}
      {children}
    </svg>
  );
}

function useStageSize() {
  const read = () => ({ h: window.innerHeight, r: Math.min(1.2, Math.max(0.6, window.innerHeight / 844)) });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const update = () => setSize(read());
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return size;
}

export interface StartScreenProps {
  /** 흐름이 알린 마지막 상태 (아직 없으면 null) */
  flow: FlowState | null;
  /** 앞으로 돌아와 다시 밟는 것: 첫 화면 그림 없이 켜진 화면부터 */
  resumed: boolean;
  /** 흐름이 'enter'로 끝났고 메인 화면이 뒤에 그려졌다 */
  canLeave: boolean;
  /** 네이티브 앱 버전 ('2.0.0') */
  appVersion: string;
  /** 지금 묶음의 버전 */
  bundleVersion: number;
  /** 메인 화면 오락기의 화면 자리 (넘어가기 시작할 때 잰다). 없으면 사라지게만 한다 */
  target(): DOMRect | null;
  onStore(): void;
  /** 넘어가기 시작 (reduced: 움직임을 줄이는 설정이라 줄이지 않고 사라지게만 함) */
  onLeaving(reduced: boolean): void;
  /** 다 사라졌다 */
  onDone(): void;
}

export function StartScreen({ flow, resumed, canLeave, appVersion, bundleVersion, target, onStore, onLeaving, onDone }: StartScreenProps) {
  const [shown, setShown] = useState<{ st: Shown; at: number }>(() => ({ st: resumed ? 'on' : 'splash', at: performance.now() }));
  const [rollP, setRollP] = useState(0);
  const [leave, setLeave] = useState<CSSProperties | null>(null);
  const [zooming, setZooming] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const cabRef = useRef<SVGSVGElement>(null);
  const logoRef = useRef<HTMLDivElement>(null);
  const leavingRef = useRef(false);
  const stage = useStageSize();
  const st = shown.st;

  // 다음 상태로: 지금 상태를 가장 짧은 시간만큼 보여 준 뒤
  useEffect(() => {
    const next = nextShown(shown.st, flow);
    if (next === shown.st) return;
    const wait = Math.max(0, MIN_MS[shown.st] - (performance.now() - shown.at));
    const t = window.setTimeout(() => setShown({ st: next, at: performance.now() }), wait);
    return () => window.clearTimeout(t);
  }, [shown, flow]);

  // 받을 것이 없을 때: 공이 끝까지 굴러간다 (시안의 finish)
  useEffect(() => {
    if (st !== 'roll') return;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / MIN_MS.roll);
      setRollP(p);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [st]);

  // 넘어가기: 끝난 상태(준비 완료, 연결 없음, 오래 걸림)를 가장 짧은 시간만큼 보여 주고, 메인 화면이 그려진 뒤에
  useEffect(() => {
    if (!canLeave || leavingRef.current || !(st === 'ready' || st === 'off' || st === 'slow')) return;
    const wait = Math.max(0, MIN_MS[st] - (performance.now() - shown.at));
    let raf = 0;
    const t = window.setTimeout(() => {
      // 메인 화면이 자리를 잡은 뒤에 잰다 (두 프레임 뒤)
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => {
          const el = rootRef.current;
          if (!el || leavingRef.current) return;
          leavingRef.current = true;
          const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
          const crt = reduced ? null : target();
          const cab = cabRef.current?.getBoundingClientRect();
          const logo = logoRef.current?.getBoundingClientRect();
          setZooming(true);
          if (crt && cab && logo && crt.width > 0 && crt.height > 0) {
            // 시작 화면 층의 너비를 오락기 화면의 너비로 줄이고, 아이콘과 로고를 가운데 둔 창만 남긴다 (시안의 zoom)
            const W = el.clientWidth;
            const H = el.clientHeight;
            const s = crt.width / W;
            const windowH = crt.height / s;
            const cy = (cab.top + logo.bottom) / 2;
            const top = cy - windowH / 2;
            const bottom = H - top - windowH;
            setLeave({
              transition: `transform ${ZOOM_MS}ms ${EASE}, clip-path ${ZOOM_MS}ms ${EASE}, opacity ${FADE_MS}ms linear ${ZOOM_MS}ms`,
              transform: `translate(${crt.left}px, ${crt.top - s * top}px) scale(${s})`,
              clipPath: `inset(${top}px 0px ${bottom}px 0px round ${10 / s}px)`,
              opacity: 0,
            });
            onLeaving(false);
            window.setTimeout(onDone, ZOOM_MS + FADE_MS);
          } else {
            setLeave({ transition: `opacity ${FADE_MS}ms linear`, opacity: 0 });
            onLeaving(true);
            window.setTimeout(onDone, FADE_MS);
          }
        });
      });
    }, wait);
    return () => {
      window.clearTimeout(t);
      cancelAnimationFrame(raf);
    };
  }, [canLeave, st, shown.at, target, onLeaving, onDone]);

  // 공이 굴러간 만큼 (0~1)
  const p = st === 'down' || st === 'slow' ? ratioOf(flow) : st === 'roll' ? rollP : st === 'ready' ? 1 : 0;
  const lit = st === 'down' || st === 'roll' || st === 'slow';
  const message = MESSAGE[st];
  const downloaded = flow?.fresh === true && flow.total > 0;
  const meta: { one?: string; pc?: string; sz?: string } =
    st === 'down'
      ? { pc: `${Math.round(p * 100)}%`, sz: `${mb(flow?.received ?? 0)} / ${mb(flow?.total ?? 0)}MB` }
      : st === 'ready'
        ? downloaded
          ? { pc: '100%', sz: `${mb(flow.total)} / ${mb(flow.total)}MB` }
          : { one: '최신 버전이에요' }
        : st === 'off'
          ? { one: '새 버전은 다음에 받을게요' }
          : st === 'slow'
            ? { one: '새 버전은 받는 대로 다음에 적용해요' }
            : st === 'blocked'
              ? { one: '스토어에서 새 버전을 받아야 계속할 수 있어요' }
              : {};
  const metaRow = (
    <div className={`ss-meta${meta.one !== undefined ? ' is-one' : ''}`}>
      {meta.one !== undefined ? (
        <span>{meta.one}</span>
      ) : (
        <>
          <span className="ss-pc">{meta.pc ?? ''}</span>
          <span />
          <span>{meta.sz ?? ''}</span>
        </>
      )}
    </div>
  );
  const dataSt = st === 'roll' ? 'down' : st;
  const style = { '--r': stage.r, '--h': `${stage.h}px`, ...leave } as CSSProperties;

  return (
    <div
      ref={rootRef}
      className={`ss${zooming ? ' is-zooming' : ''}`}
      data-st={dataSt}
      style={style}
      role="dialog"
      aria-modal="true"
      aria-label="아케이드박스 시작 화면"
      aria-busy={!(st === 'ready' || st === 'off' || st === 'slow' || st === 'blocked')}
    >
      <div className="ss-grid" />
      <div className="ss-spot" />
      <div className="ss-floor" />
      {STARS.map(([x, y, color, delay]) => (
        <i key={`${x}-${y}`} className="ss-star" style={{ left: x, top: `calc(${y}px * var(--r))`, color, animationDelay: `-${delay}s` }} />
      ))}
      <div className="ss-hud ss-hud-top" aria-hidden="true">
        <span className="ss-tag">
          <span>{TAG[st]}</span>
          {flow?.channel === 'test' && st !== 'splash' && <span className="ss-test">TEST</span>}
        </span>
        <span className="ss-steps">
          {[0, 1, 2].map((i) => (
            <i key={i} className={i < STEPS[st] ? 'is-on' : undefined} />
          ))}
        </span>
      </div>

      <div className="ss-hero">
        <svg ref={cabRef} className="ss-cab" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
          {CABINET.map(([fill, d]) => (
            <path key={fill} fill={fill} d={d} />
          ))}
          <rect className="ss-pxa" x="5" y="7" width="1" height="1" />
          <rect className="ss-pxb" x="10" y="7" width="1" height="1" />
          <rect className="ss-mq" x="3" y="2" width="1" height="1" />
        </svg>
        <div ref={logoRef} className="ss-logo">
          <span className="ss-stripe">아케이드박스</span>
        </div>
        <div className="ss-sub" aria-hidden="true">
          ARCADE BOX
        </div>
      </div>

      <div className="ss-ld">
        <div className="ss-msg" role="status" aria-live="polite">
          {message && (
            <span className="ss-mt">
              {message.text}
              {message.dots && <span className="ss-dd" aria-hidden="true" />}
            </span>
          )}
        </div>
        {st === 'blocked' ? (
          <>
            {metaRow}
            <button type="button" className="ss-store" onClick={onStore}>
              스토어 열기
            </button>
          </>
        ) : (
          <>
            <div className="ss-lane" aria-hidden="true">
              <div className="ss-chev">
                {Array.from({ length: 9 }, (_, i) => (
                  <svg
                    key={i}
                    viewBox="0 0 5 7"
                    shapeRendering="crispEdges"
                    className={lit && p > 0 && 22 + 214 * p >= 15 + 24 * i ? 'is-on' : st === 'check' && i > 0 ? 'is-sweep' : undefined}
                    style={st === 'check' && i > 0 ? { animationDelay: `${i * 110}ms` } : undefined}
                  >
                    <path fill="currentColor" d={CHEVRON} />
                  </svg>
                ))}
              </div>
              <SpriteSvg sprite={BUMPER} viewBox="0 0 12 13" className="ss-bump" />
              <div className="ss-ball" style={{ '--bx': `${4 + 214 * p}px` } as CSSProperties}>
                <SpriteSvg sprite={BALL} viewBox="2 2 12 12" />
              </div>
            </div>
            {metaRow}
          </>
        )}
      </div>

      <div className="ss-roll" />
      <div className="ss-hud ss-hud-bottom">
        <span>
          VER {appVersion || '-'} · {versionLabel(bundleVersion)}
        </span>
      </div>
      <div className="ss-scan" />
      <div className="ss-vig" />
      <div className="ss-flash" />
    </div>
  );
}
