package com.geonbox.arcadebox.kakao

import com.geonbox.arcadebox.BuildConfig
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.kakao.sdk.auth.TokenManagerProvider
import com.kakao.sdk.auth.model.OAuthToken
import com.kakao.sdk.common.KakaoSdk
import com.kakao.sdk.user.UserApiClient

/**
 * 카카오 로그인 부품 (광고·카카오 설계 5.2). 웹은 `src/platform/native/kakao.ts`가 이름 `KakaoLogin`으로 부른다.
 * 카카오 네이티브 앱 키가 있을 때만 MainActivity가 등록한다 (키는 Gradle이 app.config.json에서 BuildConfig에 넣는다).
 *
 * - signIn({ nonce }): 카카오톡이 있으면 카카오톡으로, 없거나 카카오톡 로그인이 실패하면 카카오 계정(웹)으로 로그인한다.
 *   어느 쪽이든 서버가 준 nonce를 넣어 OpenID Connect ID 토큰을 받고 { idToken }만 돌려준다. 사용자가 닫으면 코드 canceled로 거절한다
 * - 받은 카카오 토큰(접근·갱신 토큰)은 기기에 남기지 않는다: SDK가 저장한 토큰을 바로 지운다 (로그인 토큰을 기기에 두지 않는다, 설계 4절).
 *   카카오 연결 끊기는 서버가 어드민 키로 한다
 * - signOut(): 남은 카카오 토큰을 지운다 (카카오 서버에 닿지 않는다)
 * - 거절 글은 우리가 정한 낱말뿐이다. 카카오 오류의 글(계정 정보가 들었을 수 있다)은 넘기지 않는다
 */
@CapacitorPlugin(name = "KakaoLogin")
class KakaoLoginPlugin : Plugin() {

    override fun load() {
        KakaoSdk.init(context.applicationContext, BuildConfig.KAKAO_NATIVE_APP_KEY, loggingEnabled = false)
    }

    @PluginMethod
    fun signIn(call: PluginCall) {
        val nonce = call.getString("nonce")
        if (nonce.isNullOrEmpty()) {
            call.reject("nonce missing", "bad_request")
            return
        }
        val activity = activity
        activity.runOnUiThread {
            val client = UserApiClient.instance
            val done: (OAuthToken?, Throwable?) -> Unit = { token, error -> finish(call, token, error) }
            if (client.isKakaoTalkLoginAvailable(activity)) {
                client.loginWithKakaoTalk(activity, nonce = nonce) { token, error ->
                    if (error != null && KakaoOutcome.shouldTryAccount(error)) {
                        client.loginWithKakaoAccount(activity, nonce = nonce, callback = done)
                    } else {
                        done(token, error)
                    }
                }
            } else {
                client.loginWithKakaoAccount(activity, nonce = nonce, callback = done)
            }
        }
    }

    @PluginMethod
    fun signOut(call: PluginCall) {
        TokenManagerProvider.instance.manager.clear()
        call.resolve()
    }

    private fun finish(call: PluginCall, token: OAuthToken?, error: Throwable?) {
        // ID 토큰은 웹이 서버에 보내고 나면 놓는다. 접근·갱신 토큰은 쓰지 않으니 SDK가 저장한 것을 지운다
        TokenManagerProvider.instance.manager.clear()
        when (val outcome = KakaoOutcome.of(token, error)) {
            is KakaoOutcome.Signed -> call.resolve(JSObject().put("idToken", outcome.idToken))
            KakaoOutcome.Canceled -> call.reject("canceled", "canceled")
            KakaoOutcome.Failed -> call.reject("kakao sign in failed", "failed")
        }
    }
}
