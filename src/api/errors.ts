/**
 * 서버 부르기의 실패 하나. 서버의 오류 답 `{ error: { code, message } }`를 그대로 옮기고,
 * 서버에 닿지 못한 것(연결 실패·시간 넘김)은 status 0, code 'network'다.
 *
 * message에는 서버가 사람에게 쓴 글이나 우리가 정한 짧은 글만 넣는다. 요청에 실은 값(토큰, 비밀값, 본문)은 넣지 않는다.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** 오류 답에 code·message 말고 함께 온 값 (예: `link_conflict`의 양쪽 요약). 없으면 undefined */
  readonly detail?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, detail?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (detail !== undefined) this.detail = detail;
  }

  /** 나중에 다시 보내면 될 수도 있는 실패: 서버에 닿지 못함(0), 서버 오류(5xx), 너무 잦음(429) */
  get retryable(): boolean {
    return this.status === 0 || this.status >= 500 || this.status === 429;
  }

  override toString(): string {
    return `ApiError(${this.status} ${this.code}): ${this.message}`;
  }
}

/** 서버에 닿지 못했다 (연결 없음, 시간 넘김) */
export const networkError = () => new ApiError(0, 'network', '서버에 연결하지 못했어요');

/** 서버의 답이 약속한 모양(JSON)이 아니다 (앞단의 HTML 오류 페이지 등) */
export const badResponse = (status: number) => new ApiError(status, 'bad_response', '서버의 답을 읽지 못했어요');
