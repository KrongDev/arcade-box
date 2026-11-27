/**
 * 시작 화면의 픽셀 그림 (시안 `start-screen.html`의 `<defs>`에서 그대로 옮겼다). [색, 경로] 목록이다.
 * 오락기 아이콘(16×16), 공(16×16 가운데 12×12), 범퍼(12×13), 화살표(5×7, 색은 currentColor).
 */

export type Sprite = ReadonlyArray<readonly [fill: string, d: string]>;

/** 오락기 아이콘. 화면 속 두 점(하늘색·노란색)과 위쪽 간판의 한 점은 따로 깜빡인다 (StartScreen의 .ss-pxa, .ss-pxb, .ss-mq) */
export const CABINET: Sprite = [
  ['#ff6fae', 'M2 1h12v1h-12zM2 2h1v1h-1zM13 2h1v1h-1zM2 3h12v1h-12z'],
  ['#fff3a8', 'M3 2h10v1h-10z'],
  ['#d6dbe6', 'M2 4h12v1h-12zM2 5h1v1h-1zM13 5h1v1h-1zM2 6h1v1h-1zM13 6h1v1h-1zM2 7h1v1h-1zM13 7h1v1h-1zM2 8h1v1h-1zM13 8h1v1h-1zM2 9h1v1h-1zM13 9h1v1h-1zM2 10h12v1h-12zM2 11h1v1h-1zM4 11h6v1h-6zM12 11h2v1h-2zM2 12h1v1h-1zM5 12h4v1h-4zM12 12h2v1h-2zM2 13h12v1h-12z'],
  ['#1c1d22', 'M3 5h10v1h-10zM3 6h1v1h-1zM12 6h1v1h-1zM3 7h1v1h-1zM12 7h1v1h-1zM3 8h1v1h-1zM12 8h1v1h-1zM3 9h10v1h-10z'],
  ['#3a3a52', 'M4 6h8v1h-8zM4 7h1v1h-1zM6 7h4v1h-4zM11 7h1v1h-1zM4 8h8v1h-8z'],
  ['#22b8f0', 'M5 7h1v1h-1z'],
  ['#ffd93d', 'M10 7h1v1h-1z'],
  ['#e5262e', 'M3 11h1v1h-1zM3 12h2v1h-2z'],
  ['#ffffff', 'M10 11h2v1h-2zM9 12h3v1h-3z'],
  ['#8f97ab', 'M2 14h12v1h-12z'],
];

export const BALL: Sprite = [
  ['#d6dbe6', 'M6 2h4v1h-4zM4 3h8v1h-8zM3 4h1v1h-1zM6 4h7v1h-7zM3 5h1v1h-1zM5 5h7v1h-7zM2 6h10v1h-10zM2 7h10v1h-10zM2 8h10v1h-10zM2 9h9v1h-9zM3 10h7v1h-7zM5 11h4v1h-4z'],
  ['#ffffff', 'M4 4h2v1h-2zM4 5h1v1h-1z'],
  ['#8f97ab', 'M12 5h1v1h-1zM12 6h2v1h-2zM12 7h2v1h-2zM12 8h2v1h-2zM11 9h3v1h-3zM10 10h3v1h-3zM3 11h2v1h-2zM9 11h4v1h-4zM4 12h8v1h-8zM6 13h4v1h-4z'],
];

export const BUMPER: Sprite = [
  ['#ff5fa2', 'M3 0h4v1h-4zM2 1h6v1h-6zM1 2h3v1h-3zM6 2h3v1h-3zM0 3h3v1h-3zM7 3h3v1h-3zM0 4h2v1h-2zM4 4h2v1h-2zM8 4h2v1h-2zM0 5h2v1h-2zM4 5h2v1h-2zM8 5h2v1h-2zM0 6h3v1h-3zM7 6h3v1h-3zM1 7h3v1h-3zM6 7h3v1h-3zM2 8h6v1h-6zM3 9h4v1h-4z'],
  ['#ffb6d6', 'M4 2h2v1h-2zM3 3h4v1h-4zM2 4h2v1h-2zM6 4h2v1h-2zM2 5h2v1h-2zM6 5h2v1h-2zM3 6h4v1h-4zM4 7h2v1h-2z'],
  ['#8e1f22', 'M10 5h1v1h-1zM10 6h1v1h-1zM9 7h2v1h-2zM8 8h2v1h-2zM2 9h1v1h-1zM7 9h3v1h-3zM3 10h6v1h-6z'],
];

/** 길의 화살표 (오른쪽을 가리킨다). 색은 글자색(currentColor)을 따른다 */
export const CHEVRON = 'M0 0h2v1h-2zM1 1h2v1h-2zM2 2h2v1h-2zM3 3h2v1h-2zM2 4h2v1h-2zM1 5h2v1h-2zM0 6h2v1h-2z';
