"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="message-page">
      <span className="brand-mark" aria-hidden="true">F<span>ARCHIVE</span></span>
      <h1>뉴스 보관함에 연결할 수 없습니다.</h1>
      <p>잠시 후 다시 시도해 주세요. 저장된 뉴스나 정상 완료 상태로 대신 표시하지 않습니다.</p>
      <button type="button" onClick={reset}>다시 불러오기</button>
    </main>
  );
}
