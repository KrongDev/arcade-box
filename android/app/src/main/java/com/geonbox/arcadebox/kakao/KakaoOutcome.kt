package com.geonbox.arcadebox.kakao

import com.kakao.sdk.auth.model.OAuthToken
import com.kakao.sdk.common.model.AuthError
import com.kakao.sdk.common.model.AuthErrorCause
import com.kakao.sdk.common.model.ClientError
import com.kakao.sdk.common.model.ClientErrorCause

/**
 * 카카오 로그인 한 번의 결과를 부품이 웹에 줄 것으로 가른다 (광고·카카오 설계 5.2). 안드로이드를 모르는 규칙이라 JUnit이 본다 (KakaoOutcomeTest).
 * - 사용자가 직접 닫았거나(ClientErrorCause.Cancelled) 동의 화면에서 거부했으면(AuthErrorCause.AccessDenied) 조용히 끝낸다
 * - 그 밖의 실패와 ID 토큰이 없는 결과(카카오 앱의 OpenID Connect가 꺼짐)는 실패다. 카카오의 글은 웹에 넘기지 않는다
 */
internal sealed interface KakaoOutcome {
    data class Signed(val idToken: String) : KakaoOutcome

    data object Canceled : KakaoOutcome

    data object Failed : KakaoOutcome

    companion object {
        fun of(token: OAuthToken?, error: Throwable?): KakaoOutcome {
            if (error != null) return if (closedByUser(error)) Canceled else Failed
            val idToken = token?.idToken
            return if (idToken.isNullOrEmpty()) Failed else Signed(idToken)
        }

        /** 카카오톡 로그인이 실패했을 때 카카오 계정(웹)으로 다시 해 볼지: 사용자가 닫거나 거부한 것이 아니면 (카카오 문서의 권장 흐름) */
        fun shouldTryAccount(error: Throwable): Boolean = !closedByUser(error)

        private fun closedByUser(error: Throwable): Boolean =
            (error is ClientError && error.reason == ClientErrorCause.Cancelled) ||
                (error is AuthError && error.reason == AuthErrorCause.AccessDenied)
    }
}
