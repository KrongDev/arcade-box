import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameModule } from '../games/contract.ts';
import { haptic } from '../ui/haptic';
import { Coin, Lock } from '../ui/icons/gameIcons';
import { ChevronLeft, ChevronRight } from '../ui/icons/icons';
import { PixelPicture } from '../ui/pixel/PixelPicture';
import type { CabinetSlide } from './cabinet.ts';
import './Cabinet.css';

/**
 * 오락기 (표 K7): 화면 속 게임을 옆으로 넘겨 고르고, 조이스틱이 넘기는 쪽으로 딸각 기운다.
 * 안 산 게임은 그림이 어둡고 가격이 보인다 (시안 ①). 빨간 버튼은 할 수 있는 게임이면 "플레이", 안 산 게임이면 "열기"다.
 */
export function Cabinet({
  slides,
  modules,
  activeId,
  onActiveChange,
  best,
  onStart,
}: {
  slides: CabinetSlide[];
  /** 게임 그림 (게임 모듈의 art) */
  modules: readonly GameModule[];
  /** 지금 화면에 띄운 게임. 목록에 없으면 첫 게임 */
  activeId: string;
  onActiveChange: (id: string) => void;
  /** 화면 위의 대표 기록 (없으면 null → "NEW") */
  best: (gameId: string) => number | null;
  onStart: (slide: CabinetSlide) => void;
}) {
  const count = slides.length;
  const active = Math.max(0, slides.findIndex((s) => s.id === activeId));
  const current = slides[active] as CabinetSlide | undefined;

  const trackRef = useRef<HTMLUListElement>(null);
  const slidesRef = useRef(slides);
  const onActiveChangeRef = useRef(onActiveChange);
  useEffect(() => {
    slidesRef.current = slides;
    onActiveChangeRef.current = onActiveChange;
  }, [slides, onActiveChange]);

  // 조이스틱 딸각: 게임을 넘기는 방향으로 잠깐 기울었다가 돌아온다(n이 바뀌면 동작을 처음부터 다시)
  const [tilt, setTilt] = useState<{ dir: 'left' | 'right'; n: number } | null>(null);
  const kick = useCallback((dir: 'left' | 'right') => {
    setTilt((t) => ({ dir, n: (t?.n ?? 0) + 1 }));
    haptic('tickWeak');
  }, []);
  /** 버튼으로 넘길 때는 누르는 순간 이미 기울였으니, 화면이 그 게임에 닿을 때 다시 기울이지 않는다 */
  const tiltedFor = useRef<number | null>(null);
  const initialIndex = useRef(active);
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    // 처음엔 지금 게임 화면에서 시작한다(움직임 없이)
    el.scrollLeft = initialIndex.current * el.clientWidth;
    let last = initialIndex.current;
    const onScroll = () => {
      const list = slidesRef.current;
      const index = Math.max(0, Math.min(list.length - 1, Math.round(el.scrollLeft / Math.max(1, el.clientWidth))));
      if (index !== last) {
        if (tiltedFor.current === index) tiltedFor.current = null;
        else kick(index > last ? 'right' : 'left');
        last = index;
        if (list[index]) onActiveChangeRef.current(list[index].id);
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [kick]);

  const goTo = useCallback((index: number) => {
    const el = trackRef.current;
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: index * el.clientWidth, behavior: reduce ? 'auto' : 'smooth' });
  }, []);
  const step = (dir: 'left' | 'right') => {
    const target = active + (dir === 'right' ? 1 : -1);
    tiltedFor.current = target;
    kick(dir);
    goTo(target);
  };

  // 마우스로 잡아끌어 넘기기 (손가락은 브라우저 기본 스크롤로 넘어간다)
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    let drag: { x: number; left: number; from: number; moved: boolean } | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag = { x: e.clientX, left: el.scrollLeft, from: activeRef.current, moved: false };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) > 6) {
        drag.moved = true;
        el.classList.add('is-dragging');
      }
      if (drag.moved) el.scrollLeft = drag.left - dx;
    };
    const onUp = (e: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!drag) return;
      const d = drag;
      drag = null;
      if (!d.moved) return;
      el.classList.remove('is-dragging');
      const dx = e.clientX - d.x;
      const next = dx < -40 ? d.from + 1 : dx > 40 ? d.from - 1 : d.from;
      goTo(Math.max(0, Math.min(slidesRef.current.length - 1, next)));
    };
    el.addEventListener('pointerdown', onDown);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [goTo]);

  const hi = current?.playable ? best(current.id) : null;

  return (
    <section className="machine" aria-label="게임 고르기">
      <div className="ab-bezel">
        <div className="ab-crt machine-crt">
          <ul className="machine-track" ref={trackRef} aria-label={current ? `게임 목록, 옆으로 넘겨요. ${count}개 중 ${active + 1}번째 ${current.name}` : '게임 목록'}>
            {slides.map((s) => (
              <li key={s.id} className="machine-slide" aria-hidden={s.id !== current?.id}>
                <SlideScreen slide={s} module={modules.find((m) => m.id === s.id)} />
              </li>
            ))}
          </ul>
          <div className="machine-hud ab-pixel" aria-hidden="true">
            <span>{!current?.playable ? 'LOCK' : hi !== null ? `HI ${hi.toLocaleString('ko-KR')}` : 'NEW'}</span>
            {count > 1 &&
              (count <= 8 ? (
                <span className="machine-dots">
                  {slides.map((s, i) => (
                    <i key={s.id} className={i === active ? 'is-active' : undefined} />
                  ))}
                </span>
              ) : (
                <span>
                  {active + 1}/{count}
                </span>
              ))}
          </div>
        </div>
      </div>
      <div className="machine-panel">
        <span className="machine-stick" aria-hidden="true">
          <i className="machine-stick-base" />
          <span key={tilt?.n ?? 0} className={tilt ? `machine-stick-lever is-${tilt.dir}` : 'machine-stick-lever'}>
            <i className="machine-stick-shaft" />
            <i className="machine-stick-ball" />
          </span>
        </span>
        {count > 1 && (
          <span className="machine-nav">
            <button type="button" className="ab-icon-btn" aria-label="이전 게임" disabled={active <= 0} onClick={() => step('left')}>
              <ChevronLeft size={22} />
            </button>
            <button type="button" className="ab-icon-btn" aria-label="다음 게임" disabled={active >= count - 1} onClick={() => step('right')}>
              <ChevronRight size={22} />
            </button>
          </span>
        )}
        {current && <StartButton slide={current} onStart={onStart} />}
      </div>
    </section>
  );
}

/** 빨간 시작 버튼: 할 수 있는 게임은 "플레이", 안 산 게임은 "열기" (시안 ①), 팔지 않는 게임은 잠금 그림 */
function StartButton({ slide, onStart }: { slide: CabinetSlide; onStart: (slide: CabinetSlide) => void }) {
  if (slide.playable) {
    return (
      <button type="button" className="machine-start ab-pixel" aria-label={`${slide.name} 플레이`} onClick={() => onStart(slide)}>
        플레이
      </button>
    );
  }
  if (slide.price !== null) {
    return (
      <button type="button" className="machine-start ab-pixel" aria-label={`${slide.name} 열기`} onClick={() => onStart(slide)}>
        열기
      </button>
    );
  }
  return (
    <button type="button" className="machine-start ab-pixel" disabled aria-label={`${slide.name} 잠김`}>
      <Lock size={26} />
    </button>
  );
}

/** 오락기 화면 한 장: 게임 그림 + 이름. 안 산 게임은 그림을 어둡게 하고 가격을 보여 준다 */
function SlideScreen({ slide, module }: { slide: CabinetSlide; module: GameModule | undefined }) {
  const art = module ? <PixelPicture picture={module.art()} fit="slice" /> : null;
  if (slide.playable) {
    return (
      <>
        {art}
        <div className="machine-title">
          <h2 className="machine-name">
            <span className="ab-stripe">{slide.name}</span>
          </h2>
          <p className="machine-desc">{slide.description}</p>
        </div>
      </>
    );
  }
  return (
    <>
      <span className="machine-art-dim">{art}</span>
      <div className="machine-locked">
        <h2 className="machine-name">
          <span className="ab-stripe ab-stripe--pink">{slide.name}</span>
        </h2>
        <p className="machine-desc">{slide.price === null ? '지금은 열 수 없어요' : slide.description}</p>
        {slide.price !== null && (
          <span className="ab-lcd machine-price">
            <Coin size={16} /> {slide.price.toLocaleString('ko-KR')}
          </span>
        )}
      </div>
    </>
  );
}
