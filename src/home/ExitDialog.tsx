/** 메인 화면에서 뒤로 버튼을 누르면 묻는 종료 확인 창 (표 K2). 바로 꺼지지 않게 한 번 더 묻는다 */
export function ExitDialog({ onStay, onExit }: { onStay: () => void; onExit: () => void }) {
  return (
    <div className="exit-overlay" onClick={onStay}>
      <section className="game-dialog" role="dialog" aria-modal="true" aria-labelledby="exit-title" onClick={(ev) => ev.stopPropagation()}>
        <h2 id="exit-title" className="dialog-title">
          아케이드박스를 종료할까요?
        </h2>
        <p className="dialog-body">모은 코인과 기록은 저장돼 있어요.</p>
        <div className="dialog-actions">
          <button type="button" className="btn btn-primary" onClick={onStay}>
            계속하기
          </button>
          <button type="button" className="btn btn-secondary" onClick={onExit}>
            종료하기
          </button>
        </div>
      </section>
    </div>
  );
}
