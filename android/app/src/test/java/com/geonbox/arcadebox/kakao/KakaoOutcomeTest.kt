package com.geonbox.arcadebox.kakao

import com.kakao.sdk.auth.model.OAuthToken
import com.kakao.sdk.common.model.AuthError
import com.kakao.sdk.common.model.AuthErrorCause
import com.kakao.sdk.common.model.AuthErrorResponse
import com.kakao.sdk.common.model.ClientError
import com.kakao.sdk.common.model.ClientErrorCause
import java.util.Date
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 카카오 로그인 한 번의 결과를 가르는 규칙 (광고·카카오 설계 5.2). 사용자가 닫으면 조용히(canceled), 그 밖의 실패는 우리 글로.
 * 테스트 이름은 영어로 짓는다: CI 컨테이너의 파일 이름 인코딩에서 한글 이름 클래스 파일이 깨진다.
 */
class KakaoOutcomeTest {

    private fun token(idToken: String?) = OAuthToken("access", Date(), "refresh", Date(), idToken)

    private val userClosed = ClientError(ClientErrorCause.Cancelled, "user cancelled")
    private val consentDenied = AuthError(302, AuthErrorCause.AccessDenied, AuthErrorResponse("access_denied", "User denied access"))

    @Test
    fun signedOnlyWhenOpenIdTokenIsPresent() {
        assertEquals(KakaoOutcome.Signed("header.payload.sig"), KakaoOutcome.of(token("header.payload.sig"), null))
        // OpenID Connect를 켜지 않은 카카오 앱이면 ID 토큰이 없다: 서버에 보낼 것이 없으니 실패다
        assertEquals(KakaoOutcome.Failed, KakaoOutcome.of(token(null), null))
        assertEquals(KakaoOutcome.Failed, KakaoOutcome.of(token(""), null))
        assertEquals(KakaoOutcome.Failed, KakaoOutcome.of(null, null))
    }

    @Test
    fun userClosingOrDenyingConsentIsCanceled() {
        assertEquals(KakaoOutcome.Canceled, KakaoOutcome.of(null, userClosed))
        assertEquals(KakaoOutcome.Canceled, KakaoOutcome.of(null, consentDenied))
    }

    @Test
    fun otherErrorsFailEvenWithToken() {
        val misconfigured = AuthError(400, AuthErrorCause.Misconfigured, AuthErrorResponse("misconfigured", "KOE006"))
        for (error in listOf(ClientError(ClientErrorCause.NotSupported, "x"), misconfigured, RuntimeException("network"))) {
            assertEquals(error.toString(), KakaoOutcome.Failed, KakaoOutcome.of(token("header.payload.sig"), error))
        }
    }

    @Test
    fun triesKakaoAccountAfterKakaoTalkFailsUnlessUserClosed() {
        // 카카오톡에 연결된 계정이 없거나 카카오톡 로그인이 실패하면 카카오 계정(웹)으로 다시 해 본다 (카카오 문서의 권장 흐름)
        assertTrue(KakaoOutcome.shouldTryAccount(ClientError(ClientErrorCause.NotSupported, "x")))
        assertTrue(KakaoOutcome.shouldTryAccount(RuntimeException("talk failed")))
        // 사용자가 닫거나 동의하지 않았으면 다시 묻지 않는다
        assertFalse(KakaoOutcome.shouldTryAccount(userClosed))
        assertFalse(KakaoOutcome.shouldTryAccount(consentDenied))
    }
}
