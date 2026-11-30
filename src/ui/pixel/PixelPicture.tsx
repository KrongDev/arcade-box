/**
 * 칸 그림 — w×h칸 그림을 SVG로 그린다. 같은 색 칸은 path 하나로 묶여 온다(pixelRaster.ts의 Raster.paths()).
 * 게임 그림과 아이템 미리보기가 함께 쓴다. 장식이라 aria-hidden이다.
 * fit은 상자와 비율이 다를 때: meet(기본)은 그림을 다 보여 주고, slice는 상자를 가득 채우고 넘치는 곳을 자른다.
 * slice는 상자 크기(너비·높이 100%)로 그린다 (메인 화면 오락기 그림).
 */
export function PixelPicture({
  picture,
  className,
  fit = 'meet',
}: {
  picture: { w: number; h: number; paths: [string, string][] };
  className?: string;
  fit?: 'meet' | 'slice';
}) {
  return (
    <svg
      viewBox={`0 0 ${picture.w} ${picture.h}`}
      className={className}
      shapeRendering="crispEdges"
      preserveAspectRatio={`xMidYMid ${fit}`}
      aria-hidden="true"
      {...(fit === 'slice' ? { width: '100%', height: '100%', style: { display: 'block' } } : {})}
    >
      {picture.paths.map(([color, d]) => (
        <path key={color} d={d} fill={color} />
      ))}
    </svg>
  );
}
