# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# 난독화로 이름이 바뀐 클래스를 한 패키지로 모아 DEX를 더 줄인다 (구글 플레이 '클래스 리패키징').
# keep 규칙으로 이름을 지킨 클래스(Capacitor 플러그인, 매니페스트 컴포넌트 등)는 옮기지 않는다.
-repackageclasses

# 카카오 SDK (광고·카카오 설계 5.2): 카카오 문서(developers.kakao.com › Android › 시작하기 › ProGuard 규칙)가 권하는 규칙 그대로.
# SDK의 모델 필드를 지키고, R8 전체 모드(AGP 8 기본)에서 retrofit 인터페이스의 제네릭 정보가 지워져 로그인 요청이 깨지지 않게 한다.
# 우리 카카오 부품은 Capacitor의 보호 규칙(@CapacitorPlugin, @PluginMethod)이 지킨다. 애드몹은 부품과 SDK가 함께 주는 규칙으로 된다
-keep class com.kakao.sdk.**.model.* { <fields>; }

# https://github.com/square/okhttp/pull/6792
-dontwarn org.bouncycastle.jsse.**
-dontwarn org.conscrypt.*
-dontwarn org.openjsse.**

# refrofit2 (with r8 full mode)
-if interface * { @retrofit2.http.* <methods>; }
-keep,allowobfuscation interface <1>
-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation
-if interface * { @retrofit2.http.* public *** *(...); }
-keep,allowoptimization,allowshrinking,allowobfuscation class <3>
-keep,allowobfuscation,allowshrinking class retrofit2.Response
