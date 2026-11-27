import type { Offer } from './verify.ts';

/**
 * 받을지 정하는 규칙 (스펙 5.2의 표). 위에서부터 보고 처음 맞는 줄을 따른다. 화면과 떨어진 순수 함수다.
 *
 * | 1 | 지원하는 가장 낮은 껍데기 > 내 껍데기 | block (시작 화면에서 스토어 안내) |
 * | 2 | 답이 없음, 내보낸 버전이 없음 | open(no-answer) |
 * | 3 | 서버 버전 = 지금 묶음 | open(same) |
 * | 4 | 서버 버전 < 들어 있던 묶음 | 지금이 들어 있던 묶음이면 open(older-than-builtin), 받은 묶음이면 reset |
 * | 5 | 그 묶음이 요구하는 껍데기 > 내 껍데기 | open(needs-newer-shell) (메인 화면에 스토어 안내) |
 * | 6 | 이 기기에서 실패했던 버전 | open(failed-before) |
 * | 7 | 서명이 틀림, 30MB 넘음 | open(invalid) |
 * | 8 | 그 밖 (지금보다 낮아도) | 받은 목록에 있으면 switch, 들어 있던 묶음의 버전이면 reset, 없으면 download |
 */

/** 받는 묶음 크기의 상한 */
export const MAX_BUNDLE_BYTES = 30 * 1024 * 1024;

export interface Device {
  /** 껍데기 번호 (네이티브 앱 버전의 첫 자리) */
  shellApi: number;
  /** 앱에 들어 있던 묶음의 버전 */
  builtin: number;
  /** 지금 돌고 있는 묶음의 버전 */
  current: number;
  /** 부품이 기기에 받아 둔 묶음의 버전들 */
  downloaded: readonly number[];
}

export type Decision =
  | { act: 'block' }
  | { act: 'open'; why: 'no-answer' | 'same' | 'older-than-builtin' | 'needs-newer-shell' | 'failed-before' | 'invalid' }
  /** 받은 묶음에서 들어 있던 묶음으로 돌아간다 (4번 줄, 또는 8번 줄에서 서버 버전이 들어 있던 묶음의 것일 때) */
  | { act: 'reset' }
  /** 이미 기기에 있다 */
  | { act: 'switch'; version: number }
  | { act: 'download'; offer: Offer };

export function decide(
  release: { offer: Offer | null; minSupportedShellApi: number } | null,
  device: Device,
  failed: readonly number[],
  signatureOk: boolean,
): Decision {
  if (release !== null && release.minSupportedShellApi > device.shellApi) return { act: 'block' };
  const offer = release?.offer ?? null;
  if (offer === null) return { act: 'open', why: 'no-answer' };
  if (offer.version === device.current) return { act: 'open', why: 'same' };
  if (offer.version < device.builtin) return device.current === device.builtin ? { act: 'open', why: 'older-than-builtin' } : { act: 'reset' };
  if (offer.minShellApi > device.shellApi) return { act: 'open', why: 'needs-newer-shell' };
  if (failed.includes(offer.version)) return { act: 'open', why: 'failed-before' };
  if (!signatureOk || offer.sizeBytes > MAX_BUNDLE_BYTES) return { act: 'open', why: 'invalid' };
  // 8: 이미 기기에 있으면 받지 않고 갈아 끼운다. 받은 목록에 있으면 switch, 들어 있던 묶음의 버전이면 reset
  // (지금이 들어 있던 묶음이면 3번이 먼저 걸린다. 서명을 본 뒤라 서명이 틀린 답으로는 들어 있던 묶음으로 돌아가지 않는다)
  if (device.downloaded.includes(offer.version)) return { act: 'switch', version: offer.version };
  if (offer.version === device.builtin) return { act: 'reset' };
  return { act: 'download', offer };
}
