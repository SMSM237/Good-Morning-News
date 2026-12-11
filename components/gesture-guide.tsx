"use client";

type Props = {
  onPause: (paused: boolean) => void;
  onClose: () => void;
  onSuppress: () => void;
};
function SwipeIcon({
  direction
}: {
  direction: "left" | "right";
}) {
  return <svg className="swipe-icon" viewBox="0 0 80 80" aria-hidden="true">
    <g transform={direction === "right" ? "rotate(-18 40 48)" : undefined}>
      <path d="M31 43V27c0-6 8-6 8 0v16-7c0-5 8-5 8 0v9-5c0-5 8-5 8 0v8-3c0-5 8-4 8 1v10c0 12-7 20-18 20-9 0-16-7-20-15l-6-13c-3-6 4-10 8-5l4 6" />
    </g>
    {direction === "right" ? <path d="M24 12h31m-9-9 9 9-9 9" /> : <path d="M57 12H26m9-9-9 9 9 9" />}
  </svg>;
}

/** Nonmodal, in-flow coachmark: geometry and labels are locked by the approved mock. */
export function GestureGuide({
  onPause,
  onClose,
  onSuppress
}: Props) {
  return <section className="gesture-guide" aria-label="화면 이동 안내" onPointerEnter={() => onPause(true)} onPointerLeave={event => onPause(event.currentTarget.contains(document.activeElement))} onPointerDown={() => onPause(true)} onPointerUp={event => {
    if (event.pointerType !== "mouse") onPause(false);
  }} onPointerCancel={() => onPause(false)} onFocusCapture={() => onPause(true)} onBlurCapture={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) onPause(false);
  }}>
    <button className="guide-close" onClick={onClose} aria-label="안내 닫기">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m6 6 12 12M18 6 6 18" />
      </svg>
    </button>
    <div className="guide-columns">
      <p>
        <SwipeIcon direction="right" />
        <span>오른쪽으로 밀면 쇼핑</span>
      </p>
      <p>
        <SwipeIcon direction="left" />
        <span>왼쪽으로 밀면 자동차</span>
      </p>
    </div>
    <button className="guide-never" onClick={onSuppress}>다시 보지 않기</button>
  </section>;
}
