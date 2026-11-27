/**
 * 코인 색 — 코인은 하나라서 색도 하나다 (스펙 5.5, 표 D1). 앱 화면과 게임이 함께 쓴다.
 * face/light/side는 픽셀 동전의 면·밝은 테·어두운 테, lcd는 검은 액정 위 숫자색,
 * ink는 밝은 판 위 코인 숫자 글자색(대비 4.5:1 이상), soft/edge는 밝은 카드 바탕과 테두리다.
 * CSS는 같은 값을 tokens.css의 --cur-* 로 쓴다.
 */
export const COIN = { face: '#ffd93d', light: '#fff3a8', side: '#c98a00', lcd: '#ffd93d', ink: '#8f5a00', soft: '#fff3d6', edge: '#f5c96a' } as const;
