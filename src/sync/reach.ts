import { createHub } from './hub.ts';

/**
 * 서버에 닿았는지 (요청마다, 서버 부르기가 알린다: api/client.ts의 onReach). 지갑이 받아 설정의 '기록 저장'이 본다.
 * 대기열의 "연결 문제로 기다리는 중"과 달리 보낼 것이 없을 때(내 상태·목록만 받을 때)도 알 수 있다.
 */
const reachHub = createHub<[boolean]>();

/** 도메인이 받으려고 등록한다. 끊는 함수를 돌려준다 */
export const onReach = reachHub.on;
export const emitReach = reachHub.emit;
