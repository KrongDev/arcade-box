import { useEffect, useState } from 'react';
import type { RewardedAds } from '../platform/types.ts';
import { ChevronRight } from '../ui/icons/icons';

/** 광고 개인정보 설정의 자리 (platform.ads.privacyOptions) */
export type AdPrivacyOptions = NonNullable<RewardedAds['privacyOptions']>;

/**
 * 설정의 "광고 개인정보 설정" 줄 (구글 UMP의 개인정보 옵션). 동의가 필요한 곳(유럽 등)에서 UMP가 요구할 때(REQUIRED)만 보인다.
 * 한국은 요구하지 않아 보이지 않는다. 누르면 구글의 개인정보 옵션 창이 떠서 광고 동의를 바꾸거나 거둘 수 있다.
 */
export function AdPrivacyRow({ options }: { options: AdPrivacyOptions }) {
  const [required, setRequired] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    void options.required().then((yes) => {
      if (alive) setRequired(yes);
    });
    return () => {
      alive = false;
    };
  }, [options]);

  if (!required) return null;
  const open = () => {
    setFailed(false);
    options.show().catch(() => setFailed(true));
  };
  return (
    <button type="button" className="settings-row is-link" onClick={open}>
      <span className="settings-row-text">
        <span className="settings-row-label">광고 개인정보 설정</span>
        <span className="settings-row-desc" role={failed ? 'alert' : undefined}>
          {failed ? '지금은 열 수 없어요. 잠시 뒤 다시 해 주세요' : '광고에 쓰는 정보의 동의를 바꿀 수 있어요'}
        </span>
      </span>
      <span className="settings-chevron">
        <ChevronRight size={20} />
      </span>
    </button>
  );
}
