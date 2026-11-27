/**
 * 묶음 서명이 덮는 글 (스펙 5.3). 서버 설계 5.8의 글에서 게임 ID 자리를 `app`으로 고정했다.
 * 묶음 도구·서버(`server/src/bundle/rules.ts`의 manifestText)·앱이 같은 글에 서명·확인하므로 한 글자도 바꾸지 않는다:
 * `arcade-box-bundle` · `app` · 버전 · sha256(소문자 16진수) · 크기(바이트) · minShellApi를 한 줄씩, 끝에도 줄바꿈.
 * 테스트가 서버의 함수와 같은 값을 내는지 견준다 (test/update/manifest.test.ts).
 */
export function manifestText(m: { version: number; sha256: string; sizeBytes: number; minShellApi: number }): string {
  return 'arcade-box-bundle\napp\n' + m.version + '\n' + m.sha256 + '\n' + m.sizeBytes + '\n' + m.minShellApi + '\n';
}
