import type { PixelPicture } from '../contract.ts';
import { mixHex } from '../../ui/color.ts';
import { Raster } from '../../ui/pixel/pixelRaster.ts';

/**
 * 메인 화면 오락기에 띄우는 벽돌깨기 그림 (66×42칸) — 픽셀 아이콘과 같은 그림체(칸 하나 = 한 색).
 * 벽돌 네 줄(몇 칸은 깨졌다) · 날아가는 공 · 떨어지는 동전 · 패들. 아래 왼쪽은 게임 이름 자리로 비워 둔다.
 */
const W = 66;
const H = 42;

function paint(): PixelPicture {
  const r = new Raster(W, H, '#14122a');
  for (let x = 2; x < W; x += 8) for (let y = (x / 8) % 2 ? 3 : 7; y < H; y += 8) r.put(x, y, '#2b2850');
  const frame = '#a594ff';
  r.rect(2, 2, W - 4, 1, frame);
  r.rect(2, 2, 1, H - 2, frame);
  r.rect(W - 3, 2, 1, H - 2, frame);
  const rows = ['#ff5c86', '#ff9f43', '#ffd93d', '#3ccf7a'];
  const broken = new Set(['2,1', '3,2', '4,2', '3,3', '5,3', '6,3']);
  rows.forEach((c, row) => {
    for (let col = 0; col < 8; col++) {
      if (broken.has(`${col},${row}`)) continue;
      const x = 5 + col * 7;
      const y = 5 + row * 4;
      r.rect(x, y, 6, 3, c);
      r.rect(x, y, 6, 1, mixHex(c, '#ffffff', 0.45));
      r.rect(x, y + 2, 6, 1, mixHex(c, '#000000', 0.35));
    }
  });
  // 날아가는 공과 지나온 길
  r.put(29, 29, '#3a3f70');
  r.put(31, 27, '#4a4f80');
  r.put(33, 25, '#5d6194');
  r.disc(35.5, 22.5, 1.9, '#9aa3b8');
  r.disc(35, 22, 1.4, '#ffffff');
  // 떨어지는 동전
  r.disc(49, 26.5, 1.7, '#c4502a');
  r.disc(49, 26, 1.5, '#ff8a5c');
  // 패들
  r.rect(41, 34, 14, 1, '#ffffff');
  r.rect(40, 35, 16, 1, '#e9ecf2');
  r.rect(41, 36, 14, 1, '#8f97ab');
  return { w: W, h: H, paths: r.paths() };
}

let cached: PixelPicture | null = null;

/** 처음 한 번만 계산한다 */
export function breakoutArt(): PixelPicture {
  cached ??= paint();
  return cached;
}
