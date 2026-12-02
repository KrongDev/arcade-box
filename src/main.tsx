import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App, { type Startup } from './app/App.tsx'
import { startApp, type AppServices } from './app/boot.ts'
import { config, DEV_LOGIN } from './app/config.ts'
import { configureAccounts, configureAds, devGoogleSignIn, devKakaoSignIn, devRewardedAds, platform } from './platform'
import { onListenerError } from './sync/index.ts'
import { CHECK_TIMEOUT_MS, runStartup } from './update/index.ts'

// 도메인 저장소가 알림을 받다 던진 오류는 개발 빌드에서만 로그로 남긴다 (바깥으로 보내지 않는다)
if (import.meta.env.DEV) onListenerError((error) => console.error('[sync]', error))

// 로그인 수단(구글, 카카오): 폰은 부품, 브라우저는 개발용 로그인을 켠 빌드에서만 (이름을 물어 서버의 개발용 확인기와 짝인 토큰을 만든다)
configureAccounts({
  googleClientId: config.googleWebClientId,
  kakaoAppKey: config.kakaoNativeAppKey,
  devGoogle: DEV_LOGIN ? devGoogleSignIn((hint) => window.prompt(hint ? `개발용 로그인: ${hint}` : '개발용 로그인: 계정 이름 (영문·숫자)', 'tester')) : null,
  devKakao: DEV_LOGIN ? devKakaoSignIn((hint) => window.prompt(hint ? `개발용 로그인(카카오): ${hint}` : '개발용 로그인(카카오): 계정 이름 (영문·숫자)', 'tester')) : null,
})

// 보상형 광고: 폰은 애드몹 부품 (없는 껍데기는 null). 개발 서버에서만 ?ads=earned|dismissed|unavailable로 가짜 광고를 끼워 광고 카드를 본다
configureAds({
  unitId: config.admobRewardedUnitId,
  dev: import.meta.env.DEV ? devRewardedAds(new URLSearchParams(window.location.search).get('ads') ?? '', (ms) => new Promise((r) => window.setTimeout(r, ms))) : null,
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
  .then(async (services) => {
    let startup = updateStartup(services)
    // 개발에서만: ?start=check|download|ready|offline|slow|blocked|latest|update로 시작 화면의 상태를 띄워 본다 (운영 빌드에는 들어가지 않는다)
    if (import.meta.env.DEV) {
      const demo = new URLSearchParams(window.location.search).get('start')
      if (demo) startup = (await import('./app/startDemo.ts')).demoStartup(demo) ?? startup
    }
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App services={services} startup={startup} />
      </StrictMode>,
    )
  })
  .catch((error: unknown) => {
    // startApp은 단계마다 잡아서 여기에 오지 않는다. 그래도 오면 개발 빌드에서 남긴다 (바깥으로 보내지 않는다)
    if (import.meta.env.DEV) console.error('[boot]', error)
  })

/**
 * 켤 때의 흐름 (스펙 5.2, update/flow.ts). 세션은 startApp이 이미 읽었다: 지금 버전을 물을 때 토큰을 붙인다.
 * 부품은 플랫폼의 것 (브라우저는 null이라 받지 않는다). 공개 키가 비어 있으면 어떤 묶음도 받지 않는다
 */
function updateStartup(services: AppServices): Startup {
  return async ({ resumed, onState }) =>
    runStartup(
      {
        updater: platform.updater,
        storage: platform.storage,
        fetchRelease: ({ failed }) => services.fetchRelease(failed, CHECK_TIMEOUT_MS),
        publicKey: config.bundlePublicKey,
        apiBase: config.apiBase,
        native: await platform.appVersion(),
        nativeBuild: await platform.appBuild(),
        builtin: config.bundleVersion,
        now: () => Date.now(),
        sleep: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
        resumed,
        // 페이지가 뜬 뒤 지난 시간: 받은 묶음이 부품의 10초 안에 켜졌다고 알리도록 묻기를 줄인다
        elapsed: () => performance.now(),
      },
      onState,
    )
}
