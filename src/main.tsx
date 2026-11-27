import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './app/App.tsx'
import { startApp } from './app/boot.ts'
import { config, DEV_LOGIN } from './app/config.ts'
import { configureGoogleSignIn, devGoogleSignIn, platform } from './platform'
import { onListenerError } from './sync/index.ts'

// 도메인 저장소가 알림을 받다 던진 오류는 개발 빌드에서만 로그로 남긴다 (바깥으로 보내지 않는다)
if (import.meta.env.DEV) onListenerError((error) => console.error('[sync]', error))

// 구글 로그인 창: 폰은 부품, 브라우저는 개발용 로그인을 켠 빌드에서만 (이름을 물어 서버의 개발용 확인기와 짝인 토큰을 만든다)
configureGoogleSignIn({
  clientId: config.googleWebClientId,
  devSignIn: DEV_LOGIN ? devGoogleSignIn((hint) => window.prompt(hint ? `개발용 로그인: ${hint}` : '개발용 로그인: 계정 이름 (영문·숫자)', 'tester')) : null,
})

// 기기에 있는 것(내 상태·목록·세션)을 먼저 펴고 화면을 띄운다. 서버는 뒤에서 잇는다 (app/boot.ts)
void startApp({
  storage: platform.storage,
  secrets: platform.secrets,
  fetch: (input, init) => window.fetch(input, init),
  apiBase: config.apiBase,
  bundleVersion: config.bundleVersion,
  schedule: (fn, ms) => void window.setTimeout(fn, ms),
  now: () => Date.now(),
  onResume: (handler) => platform.onResume(handler),
  onOnline: (handler) => platform.onOnline(handler),
  // 켜는 단계 하나가 던져도 화면은 뜬다. 무엇이 던졌는지는 개발 빌드에서만 남긴다
  onError: (error, step) => {
    if (import.meta.env.DEV) console.error(`[boot:${step}]`, error)
  },
})
  .then((services) => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App services={services} />
      </StrictMode>,
    )
  })
  .catch((error: unknown) => {
    // startApp은 단계마다 잡아서 여기에 오지 않는다. 그래도 오면 개발 빌드에서 남긴다 (바깥으로 보내지 않는다)
    if (import.meta.env.DEV) console.error('[boot]', error)
  })
