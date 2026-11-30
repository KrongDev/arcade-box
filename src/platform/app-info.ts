/**
 * 앱 버전과 빌드 번호를 폰에 한 번만 묻고 함께 쓴다 (켤 때 App.getInfo를 버전·빌드·시작 화면에서 따로 불러 세 번 건너가던 것).
 * 실패하면 '0.0.0'·'0'을 주고 기억하지 않는다: 다음에 물을 때 다시 부른다
 */
export function appInfoOnce(getInfo: () => Promise<{ version: string; build: string }>): { version(): Promise<string>; build(): Promise<string> } {
  let pending: Promise<{ version: string; build: string }> | null = null;
  const info = async () => {
    pending ??= getInfo();
    try {
      return await pending;
    } catch {
      pending = null;
      return null;
    }
  };
  return {
    version: async () => (await info())?.version ?? '0.0.0',
    build: async () => (await info())?.build ?? '0',
  };
}
