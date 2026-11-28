import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { allowsDevOverrides, resolveAppConfig } from './tools/app-config.ts'
import { withCsp } from './tools/csp.ts'

/** 게임 화면 조각(src/games/<id>/Screen.tsx를 열 때 읽음)의 파일 이름에 게임 ID를 붙인다 */
function gameChunkName(chunk: { facadeModuleId?: string | null }): string {
  const game = /\/src\/games\/([a-z][a-z0-9-]*)\/Screen\.tsx$/.exec(chunk.facadeModuleId ?? '')?.[1]
  return game ? `assets/game-${game}-[hash].js` : 'assets/[name]-[hash].js'
}

/**
 * 빌드는 하나다: 결과 dist/를 폰 앱(Capacitor)과 브라우저가 함께 쓴다.
 * 플랫폼 구현은 빌드할 때가 아니라 실행 중에 고른다(src/platform/index.ts).
 * 화면 끝까지 그리기(viewport-fit=cover)는 index.html에 적는다.
 */
export default defineConfig(({ command, mode }) => {
  // 공개 설정값: app.config.json이 정본이고, 개발할 때(와 확인용 빌드 --mode rehearsal)만 VITE_* 값이 덮는다.
  // 묶음 버전은 묶음 도구(tools/release)가 ARCADE_BUNDLE_VERSION으로 넘긴다. 앱은 src/app/config.ts 한 곳에서 __APP_CONFIG__로 읽는다
  const file = JSON.parse(readFileSync(new URL('./app.config.json', import.meta.url), 'utf8')) as Record<string, unknown>
  const dev = allowsDevOverrides(command, mode)
  const versionText = process.env.ARCADE_BUNDLE_VERSION
  const bundleVersion = versionText ? (/^[0-9]+$/.test(versionText) ? Number(versionText) : Number.NaN) : undefined
  const appConfig = resolveAppConfig(file, dev ? loadEnv(mode, process.cwd(), 'VITE_') : {}, { dev, rehearsal: mode === 'rehearsal', bundleVersion })
  return {
    plugins: [
      react(),
      // 콘텐츠 보안 정책은 빌드한 index.html에만 넣는다. connect-src는 이 빌드의 서버 주소 하나다 (tools/csp.ts)
      { name: 'arcade-csp', apply: 'build', transformIndexHtml: (html: string) => withCsp(html, appConfig.apiBase) },
    ],
    // 개발용 로그인은 따로 상수로도 넣는다: 꺼진 빌드에서 조건이 접혀 개발용 로그인 코드가 결과물에 들어가지 않게 (src/app/config.ts의 DEV_LOGIN)
    define: { __APP_CONFIG__: JSON.stringify(appConfig), __DEV_LOGIN__: JSON.stringify(appConfig.devLogin) },
    build: {
      rolldownOptions: {
        output: { chunkFileNames: gameChunkName },
      },
    },
  }
})
