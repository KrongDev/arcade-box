import './store-notice.css';

/**
 * 메인 화면의 스토어 안내 (스펙 5.2 표의 5번 줄): 새 묶음이 더 새 껍데기를 요구해서 받지 않았을 때.
 * 앱은 지금 버전으로 그대로 쓸 수 있고, 스토어에서 앱을 업데이트하면 새 버전을 받는다.
 */
export function StoreNotice({ onOpen }: { onOpen: () => void }) {
  return (
    <section className="store-notice ab-card" role="status">
      <p className="store-notice-text">스토어에서 앱을 업데이트하면 새 버전을 받아요</p>
      <button type="button" className="ab-btn ab-btn--sm store-notice-btn" onClick={onOpen}>
        스토어 열기
      </button>
    </section>
  );
}
