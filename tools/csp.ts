/**
 * 콘텐츠 보안 정책 (스펙 5.11, 계획 Task 18). 스크립트는 묶음 안의 것만, 연결은 우리 서버 하나만 된다.
 * 인라인 스크립트와 eval을 쓰지 않는다. 화면의 style 속성(React)과 인라인 SVG 때문에 style은 'unsafe-inline'을 둔다.
 * 빌드한 index.html에만 넣는다 (vite.config.ts). 개발 서버는 HMR이 인라인 스크립트와 웹소켓을 써서 넣지 않는다.
 */
export function contentSecurityPolicy(apiBase: string): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: ${apiBase}`,
    "font-src 'self'",
    `connect-src ${apiBase}`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
  ].join('; ');
}

/** index.html의 문자셋 바로 뒤에 정책을 넣는다 (모든 조각보다 먼저 읽히게) */
export function withCsp(html: string, apiBase: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(apiBase)}" />`;
  const charset = /<meta charset="[^"]*"\s*\/?>/i;
  if (!charset.test(html)) throw new Error('index.html에 <meta charset>이 없어 콘텐츠 보안 정책을 넣을 자리를 못 찾았어요');
  return html.replace(charset, (m) => `${m}\n    ${meta}`);
}
