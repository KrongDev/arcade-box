/**
 * 칸 그림 — w×h칸 그림을 SVG로 그린다. 같은 색 칸은 path 하나로 묶여 온다(pixelRaster.ts의 Raster.paths()).
 * 게임 그림과 아이템 미리보기가 함께 쓴다. 장식이라 aria-hidden이다.
 */
export function PixelPicture({
  picture,
  className,
}: {
  picture: { w: number; h: number; paths: [string, string][] };
  className?: string;
}) {
  return (
    <svg
      viewBox={`0 0 ${picture.w} ${picture.h}`}
      className={className}
      shapeRendering="crispEdges"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {picture.paths.map(([color, d]) => (
        <path key={color} d={d} fill={color} />
      ))}
    </svg>
  );
}
