/**
 * 시작 화면의 시간 (스펙 5.2: 새 버전이 없으면 2초 안에 끝나요). 화면(StartScreen.tsx)이 쓰고 테스트가 합을 본다.
 *
 * 상태마다 가장 짧게 보이는 시간이다. 흐름은 서버 답만 기다리고, 화면은 이 시간만큼만 상태를 붙잡는다.
 * 새 버전이 없고 답이 빠르면 웹이 뜬 뒤 splash → on → check → 공이 굴러감 → ready까지 FAST_PATH_MS 뒤에 넘어가기(⑦)가 시작되고,
 * 넘어가기는 ZOOM_MS + FADE_MS 걸린다 (계획 Task 16이 고른 움직임). 그래서 웹이 뜬 뒤 2초 안에 ⑦이 끝난다.
 * 연결 없음·오래 걸림은 글을 읽을 시간이라 길게 둔다 (지휘자 결정).
 */
export const START_MIN_MS = {
  splash: 40,
  on: 150,
  check: 180,
  roll: 100,
  down: 0,
  ready: 180,
  off: 1300,
  slow: 1300,
  blocked: 0,
} as const;

export type StartShown = keyof typeof START_MIN_MS;

/** 넘어가기: 시작 화면 층이 오락기 화면으로 줄어드는 시간과 그 뒤에 사라지는 시간 */
export const ZOOM_MS = 850;
export const FADE_MS = 300;

/**
 * 새 버전이 없을 때 웹이 뜬 뒤 넘어가기가 시작될 때까지의 가장 짧은 합. 0.7초 이하로 둔다: 여기에 JS 읽기·첫 그리기·두 프레임(약 0.12초)과
 * 넘어가기 1.15초가 더해져 페이지를 연 뒤 2초 안에 시작 화면 층이 없어진다 (확인 2차의 기준)
 */
export const FAST_PATH_MS = START_MIN_MS.splash + START_MIN_MS.on + START_MIN_MS.check + START_MIN_MS.roll + START_MIN_MS.ready;
