import { mixHex } from '../ui/color.ts';
import { CURRENCY } from '../game/currency.ts';
import type { LegacyItem, MapLook, TileLook } from '../game/catalog.ts';
import type { PixelPicture } from '../games/contract.ts';
import { iconGrid } from '../ui/pixel/arcadeIconData.ts';
import { Raster } from '../ui/pixel/pixelRaster.ts';

/**
 * 상점 아이템 미리보기 (아직 옮기지 않은 지뢰찾기) — 실제 게임 색으로 그린 20×25칸 픽셀 그림.
 * 이펙트가 있으면 함께 보여 준다. 게임 화면(지뢰찾기 칸)과 같은 칸 그림체다. 아이템마다 한 번만 계산한다.
 * 옮긴 게임의 미리보기는 그 게임 폴더의 preview.ts에 있다.
 */
const W = 20;
const H = 25;

const cache = new Map<string, PixelPicture>();

export function legacyPreview(item: LegacyItem): PixelPicture {
  let picture = cache.get(item.id);
  if (!picture) {
    picture = { w: W, h: H, paths: draw(item).paths() };
    cache.set(item.id, picture);
  }
  return picture;
}

function draw(item: LegacyItem): Raster {
  switch (item.slot) {
    case 'tile':
      return drawTile(item.look, !!item.ability?.shield);
    case 'map':
      return drawMap(item.look, item.ability?.extraCoins?.[0] ?? 0, !!item.effect?.coinGlow);
  }
}

const DIGIT: Record<'1' | '2', string[]> = {
  '1': ['.X.', 'XX.', '.X.', '.X.', 'XXX'],
  '2': ['XX.', '..X', '.X.', 'X..', 'XXX'],
};

/** 지뢰찾기 발판: 3×3칸, 닫힌 칸은 볼록(밝은 왼쪽 위·어두운 오른쪽 아래) + 발판 무늬, 열린 칸에 숫자 */
function drawTile(l: TileLook, shield: boolean): Raster {
  const r = new Raster(W, H, '#e8e9ed');
  const opened = [0, 1, 0, 1, 1, 0, 0, 1, 0];
  const digits: Record<number, '1' | '2'> = { 1: '1', 3: '2' };
  const light = mixHex(l.closed, '#ffffff', 0.45);
  for (let i = 0; i < 9; i++) {
    const x = 1 + (i % 3) * 6;
    const y = 4 + Math.floor(i / 3) * 6;
    if (opened[i]) {
      r.rect(x, y, 6, 6, l.openEdge);
      r.rect(x, y, 5, 5, l.open);
      const d = digits[i];
      if (d) r.stamp(DIGIT[d], x + 1, y, () => (d === '1' ? '#3b5bdb' : '#2b8a3e'));
      continue;
    }
    r.rect(x, y, 6, 6, l.closedEdge);
    r.rect(x, y, 5, 5, light);
    r.rect(x + 1, y + 1, 4, 4, l.closed);
    pattern(r, l, x + 1, y + 1);
  }
  // 지뢰 보호 발판: 오른쪽 아래에 작은 방패
  if (shield) {
    r.rect(14, 19, 5, 4, '#22b8f0');
    r.rect(15, 23, 3, 1, '#22b8f0');
    r.put(16, 24, '#0a6f99');
    r.put(15, 21, '#ffffff');
    r.put(16, 22, '#ffffff');
    r.put(17, 21, '#ffffff');
    r.put(18, 20, '#ffffff');
  }
  return r;
}

/** 닫힌 칸(4×4) 안 무늬 — 게임 칸의 CSS 무늬와 같은 모양 */
function pattern(r: Raster, l: TileLook, x: number, y: number): void {
  const ink = mixHex(l.closed, '#ffffff', 0.6);
  switch (l.pattern) {
    case 'dots':
      r.put(x + 1, y + 1, ink);
      r.put(x + 3, y + 3, ink);
      break;
    case 'check':
      r.rect(x, y, 2, 2, ink);
      r.rect(x + 2, y + 2, 2, 2, ink);
      break;
    case 'stars':
      r.put(x + 1, y + 1, '#ffe066');
      r.put(x + 3, y + 3, '#ffffff');
      break;
    case 'diamond':
      r.put(x + 2, y + 1, ink);
      r.put(x + 1, y + 2, ink);
      r.put(x + 3, y + 2, ink);
      r.put(x + 2, y + 3, ink);
      break;
    case 'leaf':
      r.rect(x + 1, y + 2, 2, 1, ink);
      break;
    default:
      break;
  }
}

/** 지뢰찾기 맵: 맵 바탕(위→아래 계단 색) · 열린 칸 3×2와 숨은 동전 · 아래쪽에 맵 그림 */
function drawMap(l: MapLook, extra: number, glow: boolean): Raster {
  const colors = l.bg.match(/#[0-9a-fA-F]{6}/g) ?? ['#eef1f6'];
  const top = colors[0];
  const bottom = colors[colors.length - 1];
  const r = new Raster(W, H, top);
  // 그라데이션 바탕을 다섯 칸짜리 띠로 끊어 칠한다
  for (let band = 0; band < 5; band++) r.rect(0, band * 5, W, 5, mixHex(top, bottom, band / 4));
  if (l.motif) {
    const { map, color } = iconGrid(l.motif);
    const fade = mixHex(top, bottom, 0.85);
    r.stamp(map, 2, 10, (ch) => {
      const c = color(ch);
      return c ? mixHex(c, fade, 0.3) : undefined;
    });
  }
  // 숨은 동전 수: 맵이 좋을수록 많다(기본 1 · 숲 3 · 섬 4 · 신전 6)
  const coins = extra > 0 ? Math.min(6, 2 + extra) : 1;
  const coin = CURRENCY.minesweeper;
  const order = [0, 4, 2, 3, 5, 1];
  for (let i = 0; i < 6; i++) {
    const x = 1 + (i % 3) * 6;
    const y = 2 + Math.floor(i / 3) * 6;
    r.rect(x, y, 6, 6, mixHex(top, '#000000', 0.12));
    r.rect(x, y, 5, 5, '#ffffff');
    if (order.indexOf(i) < coins) {
      if (glow) r.rect(x, y, 5, 5, mixHex('#ffffff', coin.face, 0.35));
      r.rect(x + 1, y + 1, 3, 3, coin.side);
      r.rect(x + 1, y + 1, 2, 2, coin.face);
      r.put(x + 1, y + 1, coin.light);
    }
  }
  return r;
}
