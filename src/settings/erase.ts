import { ApiError, type ApiClient } from '../api/index.ts';

/**
 * 내 기록 지우기 (표 K13, 스펙 5.6): DELETE /v2/me → 세션과 기기 비밀값 비우기 → 기기의 보관 자료와 대기열 비우기 →
 * 새 손님 → 새 내 상태. 대기열에 넣지 않는다: 연결이 없으면 그 자리에서 알리고 아무것도 지우지 않는다.
 * 서버에서 지운 뒤 새 손님을 받지 못하면(그 순간 연결이 끊김) 다음에 연결될 때 받는다.
 */
export type EraseResult = 'done' | 'offline' | 'error';

export interface EraseDeps {
  api: ApiClient;
  session: { reset(): Promise<void>; ensure(): Promise<boolean> };
  /** 기기의 보관 자료와 대기열을 비운다 (sync의 resetLocal) */
  resetLocal: () => Promise<void>;
  refreshMe: () => Promise<boolean>;
}

export async function eraseMyRecords(deps: EraseDeps): Promise<EraseResult> {
  try {
    await deps.api.del('/v2/me', { auth: true });
  } catch (error) {
    if (error instanceof ApiError && (error.code === 'network' || error.code === 'bad_response')) return 'offline';
    return 'error';
  }
  await deps.session.reset().catch(() => undefined);
  await deps.resetLocal();
  if (await deps.session.ensure()) await deps.refreshMe();
  return 'done';
}
