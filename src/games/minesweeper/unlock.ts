import { subjectParticle } from '../../ui/korean.ts';

/**
 * 다음 난이도가 열렸다는 알림 (표 K6) — 결과 창의 한 줄과 잠금 해제 연출 카드가 같은 값을 쓴다.
 * 점수·단계로 새 게임이 열리는 알림은 없앴다 (표 D2).
 */
export interface LevelUnlock {
  /** 연출 카드의 이름 줄: "지뢰찾기 중급" */
  name: string;
  /** 연출 카드의 머리말 */
  headline: string;
  /** 결과 창의 한 줄: "중급이 열렸어요" */
  message: string;
}

export function levelUnlock(level: string): LevelUnlock {
  return { name: `지뢰찾기 ${level}`, headline: '다음 단계가 열렸어요', message: `${level}${subjectParticle(level)} 열렸어요` };
}
