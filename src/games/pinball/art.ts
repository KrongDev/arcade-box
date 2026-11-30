import type { PixelPicture } from '../contract.ts';
import { Raster } from '../../ui/pixel/pixelRaster.ts';

/**
 * 메인 화면 오락기에 띄우는 핀볼 그림 (66×42칸) — 픽셀 아이콘과 같은 그림체(칸 하나 = 한 색).
 * 레일 · 범퍼 셋 · 날아가는 공 · 동전 · 플리퍼 둘.
 */
const W = 66;
const H = 42;

function paint(): PixelPicture {
  const r = new Raster(W, H, '#101433');
  // 바닥 점 무늬
  for (let x = 2; x < W; x += 8) for (let y = (x / 8) % 2 ? 3 : 7; y < H; y += 8) r.put(x, y, '#2a3170');
  // 레일
  const rail = '#4fc0f2';
  r.line(6, 42, 6, 11, rail, 2);
  r.line(6, 11, 12, 5, rail, 2);
  r.line(12, 5, 53, 5, rail, 2);
  r.line(53, 5, 59, 11, rail, 2);
  r.line(59, 11, 59, 42, rail, 2);
  // 범퍼 셋: 빨간 그림자 + 분홍 뚜껑 + 고리
  for (const [x, y] of [
    [26, 14],
    [40, 14],
    [33, 22],
  ]) {
    r.disc(x + 1, y + 1.5, 4.8, '#8e1f22');
    r.disc(x, y, 4.8, '#ff5fa2');
    r.disc(x, y, 2.7, '#ffb6d6');
    r.disc(x, y, 1.2, '#ff5fa2');
  }
  // 날아가는 공과 속도선
  r.line(13, 15, 15, 17, '#4a5590');
  r.line(11, 18, 13, 20, '#343d78');
  r.disc(18.5, 23.5, 2.7, '#0a0c22');
  r.disc(18, 22, 2.7, '#d6dbe6');
  r.put(17, 21, '#ffffff');
  // 동전
  r.disc(50, 24, 2.4, '#c98a00');
  r.disc(50, 23.4, 2.2, '#ffd93d');
  // 플리퍼 둘
  r.line(17, 35, 27, 38, '#ffe14d', 2);
  r.line(48, 35, 38, 38, '#ffe14d', 2);
  return { w: W, h: H, paths: r.paths() };
}


let cached: PixelPicture | null = null;

/** 처음 한 번만 계산한다 */
export function pinballArt(): PixelPicture {
  cached ??= paint();
  return cached;
}
