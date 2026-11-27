/**
 * 하루 상한을 미리 반영한 판 코인 (스펙 5.7). 판 결과 화면의 "+N 코인"은 서버가 마지막으로 알려 준
 * 오늘 번 코인과 아직 못 보낸 오늘의 판을 보고 미리 맞춘다. 서버가 정본이라 실제로 들어간 코인은 판의 답으로 다시 맞춘다.
 * 상한이 null이거나 0이면 상한이 없다 (서버 설정 `run_coins_per_day`가 0이면 상한 없음).
 */
export function estimateRunCoins(coins: number, today: { earned: number; limit: number | null }, pendingToday: number): { coins: number; capped: boolean } {
  if (today.limit === null || today.limit === 0) return { coins, capped: false };
  const left = Math.max(0, today.limit - today.earned - pendingToday);
  const out = Math.min(coins, left);
  return { coins: out, capped: out < coins };
}
