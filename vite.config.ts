import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * 빌드는 하나다: 결과 dist/를 폰 앱(Capacitor)과 브라우저가 함께 쓴다.
 * 플랫폼 구현은 빌드할 때가 아니라 실행 중에 고른다(src/platform/index.ts).
 * 화면 끝까지 그리기(viewport-fit=cover)는 index.html에 적는다.
 */
export default defineConfig({
  plugins: [react()],
})
