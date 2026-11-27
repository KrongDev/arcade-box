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

/**
 * 아직 서버에 보내지 못한 판의 코인을 액정 옆 알약으로 (시안 `screens.html` 3번). 보이는 숫자에는 더하지 않는다.
 * 연결 문제로 기다리는 중이면 "연결되면 +65", 아니면 곧 보내므로 "+65 보내는 중"이다.
 */
export function pendingNote(w: { pending: number; online: boolean }): { text: string; offline: boolean } | null {
  if (w.pending <= 0) return null;
  const amount = w.pending.toLocaleString('ko-KR');
  return w.online ? { text: `+${amount} 보내는 중`, offline: false } : { text: `연결되면 +${amount}`, offline: true };
}
