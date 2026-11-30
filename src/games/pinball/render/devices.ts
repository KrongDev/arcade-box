import type { PinballEngine } from '../engine';
import { withAlpha } from '../fx';
import { mix, Pix, type Pt } from '../pixel';
import { KICKBACK, SAUCERS, SPINNER } from '../table';
import type { TableTheme } from './index';
import { deckFloor } from './layers';
import { arrow } from './inserts';

/** 핀볼 판 그리기: 레인·타깃·킥백·구멍·다락·스피너·슬링샷·범퍼. */
export function drawLanes(pix: Pix, engine: PinballEngine, theme: TableTheme): void {
  for (const l of engine.lanes) {
    if (l.lit || l.flash > 0) {
      const r = 7 + l.flash * 2;
      pix.disc(l.x, l.y, r, l.flash > 0 ? mix(theme.coin, '#ffffff', l.flash * 0.5) : theme.coin);
      if (l.flash > 0) pix.ring(l.x, l.y, 11 + l.flash * 6, 1, withAlpha(theme.coin, l.flash * 0.7));
    } else {
      pix.ring(l.x, l.y, 7, 1, mix(theme.table, theme.coin, 0.45));
    }
  }
}

export function drawTargets(pix: Pix, engine: PinballEngine, theme: TableTheme): void {
  for (const tg of engine.targets) {
    if (tg.down) {
      pix.line(tg.x - 4, tg.y1 + 2, tg.x - 4, tg.y2 - 2, 1, mix(theme.table, theme.wall, 0.35));
      continue;
    }
    pix.rect(tg.x - 4, tg.y1 + 2, 8, tg.y2 - tg.y1, mix(theme.bumper, '#000000', 0.3));
    pix.rect(tg.x - 4, tg.y1 - 1, 8, tg.y2 - tg.y1, theme.bumper);
    pix.rect(tg.x - 1, tg.y1 + 3, 3, tg.y2 - tg.y1 - 8, theme.bumperFlash);
  }
}

/** 오른쪽 타깃: 벽에 붙은 노란 막대. 켜지면 밝아진다 */
export function drawStandups(pix: Pix, engine: PinballEngine, theme: TableTheme): void {
  for (const tg of engine.standups) {
    const h = tg.y2 - tg.y1;
    const face = tg.lit ? mix(theme.coin, theme.coinRing, tg.flash) : mix(theme.coin, theme.table, 0.55);
    pix.rect(tg.x - 3, tg.y1 + 2, 7, h, mix(theme.coin, '#000000', tg.lit ? 0.4 : 0.6));
    pix.rect(tg.x - 3, tg.y1 - 1, 7, h, face);
    if (tg.lit) pix.rect(tg.x - 1, tg.y1 + 4, 3, h - 10, theme.coinRing);
  }
}

/** 킥백: 왼쪽 바깥 길 바닥의 스프링 달린 머리. 켜져 있으면 밝고 위로 화살표가 보인다 */
export function drawKickback(pix: Pix, engine: PinballEngine, theme: TableTheme): void {
  const { x, y } = KICKBACK.head;
  const lit = engine.kickbackLit;
  const kicking = engine.balls.some((b) => b.ride?.track === 'kick');
  const color = lit || kicking ? theme.coin : mix(theme.table, theme.wall, 0.35);
  const spring: Pt[] = [{ x, y: y + 6 }];
  for (let i = 0; i < 5; i++) spring.push({ x: i % 2 ? x + 7 : x - 7, y: y + 12 + i * 8 });
  pix.polyline(spring, 1, theme.plunger);
  // 차는 순간에는 머리가 위로 튀어 오른다
  pix.rect(x - 9, y - (kicking ? 14 : 0), 18, 6, color);
  arrow(pix, x, y - 18, -Math.PI / 2, 8, lit ? theme.coin : mix(theme.tableGlow, theme.wall, 0.25));
}

/** 구멍 하나: 어두운 구덩이와 테두리 고리 */
function drawHole(pix: Pix, x: number, y: number, r: number, theme: TableTheme, ring: string, thick: boolean): void {
  pix.disc(x, y, r, mix(theme.table, '#000000', 0.55));
  pix.disc(x, y + r * 0.35, r * 0.62, mix(theme.table, '#000000', 0.25));
  pix.ring(x, y, r + 2, thick ? 2 : 1, ring);
}

export function drawSaucers(pix: Pix, engine: PinballEngine, theme: TableTheme, t: number): void {
  // 잠금 구멍: 잠금 불이 켜지면 테두리가 두근거린다
  const lock = SAUCERS.lock;
  const pulse = engine.lockLit ? 0.5 + 0.5 * Math.sin(t * 8) : 0;
  const lockFlash = engine.saucers.lock.flash;
  drawHole(pix, lock.x, lock.y, lock.r, theme, lockFlash > 0 ? theme.bumperFlash : engine.lockLit ? theme.bumper : theme.wall, pulse > 0.5 || lockFlash > 0);
  // 보너스 구멍: 노란 테
  const bonus = SAUCERS.bonus;
  drawHole(pix, bonus.x, bonus.y, bonus.r, theme, engine.saucers.bonus.flash > 0 ? theme.coinRing : theme.coin, true);
}

/** 2층 다락의 타깃(가로 막대)과 잭팟 구멍 */
export function drawAttic(pix: Pix, engine: PinballEngine, theme: TableTheme, t: number): void {
  for (const tg of engine.atticTargets) {
    const w = tg.x2 - tg.x1;
    const face = tg.lit ? mix(theme.coin, theme.coinRing, tg.flash) : mix(theme.coin, deckFloor(theme), 0.5);
    pix.rect(tg.x1, tg.y, w, 8, mix(theme.coin, '#000000', tg.lit ? 0.4 : 0.6));
    pix.rect(tg.x1, tg.y - 3, w, 7, face);
    if (tg.lit) pix.rect(tg.x1 + 5, tg.y - 1, w - 10, 3, theme.coinRing);
  }
  const hole = SAUCERS.attic;
  const flash = engine.saucers.attic.flash;
  const lit = engine.jackpotLit && Math.sin(t * 10) > 0;
  drawHole(pix, hole.x, hole.y, hole.r, theme, flash > 0 || lit ? theme.bumperFlash : theme.bumper, true);
}

/** 스피너: 길에 가로로 걸린 판. 도는 동안 판의 세로 폭이 변한다 */
export function drawSpinner(pix: Pix, engine: PinballEngine, theme: TableTheme): void {
  const { x, y, half } = SPINNER;
  const sp = engine.spinner;
  const w = half * 2 - 10;
  const h = Math.max(3, Math.abs(Math.cos(sp.angle)) * 10);
  pix.rect(x - half, y - 1, half * 2, 3, mix(theme.flipper, theme.table, 0.35));
  pix.rect(x - w / 2, y - h / 2 + 3, w, h, mix(theme.coin, '#000000', 0.4));
  pix.rect(x - w / 2, y - h / 2, w, h, sp.flash > 0 ? mix(theme.coin, theme.coinRing, sp.flash) : theme.coin);
  pix.disc(x - half, y, 3.5, theme.flipper);
  pix.disc(x + half, y, 3.5, theme.flipper);
}

export function drawSlings(pix: Pix, engine: PinballEngine, theme: TableTheme, attic: boolean): void {
  for (const s of engine.slings) {
    if (Boolean(s.kicker) !== attic) continue;
    const tri = (dy: number): Pt[] => [
      { x: s.top.x, y: s.top.y + dy },
      { x: s.corner.x, y: s.corner.y + dy },
      { x: s.tip.x, y: s.tip.y + dy },
    ];
    pix.poly(tri(4), mix(theme.wall, theme.table, 0.6));
    pix.poly(tri(0), mix(theme.table, theme.wall, 0.3 + s.flash * 0.35));
    const edge = tri(0);
    pix.polyline([...edge, edge[0]], 1, theme.wall);

    // 차는 면의 고무줄 — 맞으면 바깥으로 튀어나왔다 돌아온다
    const bulge = s.flash * 7;
    const mx = (s.top.x + s.tip.x) / 2 + s.nx * bulge;
    const my = (s.top.y + s.tip.y) / 2 + s.ny * bulge;
    const band: Pt[] = [];
    for (let i = 0; i <= 8; i++) {
      const k = i / 8;
      band.push({
        x: (1 - k) ** 2 * s.tip.x + 2 * (1 - k) * k * mx + k * k * s.top.x,
        y: (1 - k) ** 2 * s.tip.y + 2 * (1 - k) * k * my + k * k * s.top.y,
      });
    }
    pix.polyline(band, 2, s.flash > 0 ? theme.bumperFlash : theme.flipper);

    for (const p of [s.top, s.corner, s.tip]) {
      pix.disc(p.x, p.y, 4.5, theme.flipper);
      pix.rect(p.x - 1, p.y - 1, 2, 2, theme.bumper);
    }
  }
}

/** 범퍼: 버섯 모양 — 고무 링(옆면 + 면) 위에 뚜껑(옆면 + 면), 가운데 고리 */
export function drawBumpers(pix: Pix, engine: PinballEngine, theme: TableTheme, attic: boolean): void {
  for (const b of engine.bumpers) {
    if (Boolean(b.attic) !== attic) continue;
    const r = b.r * (1 + b.flash * 0.16);
    const lift = 6 - b.flash * 3; // 맞으면 뚜껑이 눌렸다가 올라온다
    pix.ellipse(b.x, b.y + lift + 3, b.r + 3, b.r * 0.9, 'rgba(0, 0, 0, 0.3)');
    pix.disc(b.x, b.y + lift, r + 3, mix(theme.bumperRing, '#000000', 0.35));
    pix.disc(b.x, b.y, r + 3, theme.bumperRing);
    pix.disc(b.x, b.y + 2, r - 3, mix(theme.bumper, '#000000', 0.3));
    pix.disc(b.x, b.y - 1, r - 3, b.flash > 0 ? mix(theme.bumper, theme.bumperFlash, b.flash) : theme.bumper);
    pix.ring(b.x, b.y - 2, r * 0.45, 1, theme.bumperFlash);
  }
}
