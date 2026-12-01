import type { LinkResult } from './link.ts';

/** 다시 해도 소용없는 거절로 끝났을 때 (로그인이 끝남 등). 충돌 창에서 끝났을 때도 설정 화면이 이 글을 넘긴다 */
export const RESTART_NOTICE = '시간이 지나 다시 로그인해야 해요. 처음부터 다시 해 주세요';

/**
 * 로그인 결과마다 버튼 아래에 보여 주는 글. 창을 닫은 것(canceled)과 연결된 것(linked, continued)은 글이 없다.
 * 충돌(conflict)은 설정 화면이 창을 띄운다
 */
const LINK_NOTICE: Partial<Record<LinkResult['kind'], string>> = {
  offline: '연결된 뒤에 로그인할 수 있어요',
  elsewhere: '이 Google 계정은 다른 기록에 연결돼 있어요.',
  unavailable: '이 앱에서는 아직 Google 로그인을 쓸 수 없어요',
  noAccount: '이 폰에 Google 계정을 추가한 뒤 다시 해 주세요',
  googleFailed: 'Google 로그인을 하지 못했어요. 잠시 뒤 다시 해 주세요.',
  error: '지금은 로그인할 수 없어요. 잠시 뒤에 다시 시도해 주세요.',
  slow: '아직 못 보낸 기록을 보내는 중이에요. 잠시 뒤에 다시 해 주세요.',
  restart: RESTART_NOTICE,
};

export function linkNotice(kind: LinkResult['kind']): string | null {
  return LINK_NOTICE[kind] ?? null;
}
