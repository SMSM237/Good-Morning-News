/** One adjacent page at a time. Edges have progressively increasing resistance. */
export function swipeOffset(distance: number, width: number, index: number) {
  if (width <= 0) return 0;
  if ((index === 0 && distance > 0) || (index === 2 && distance < 0)) {
    return Math.sign(distance) * width * 0.12 * (1 - Math.exp(-Math.abs(distance) / width));
  }
  return Math.max(-width, Math.min(width, distance));
}
export function swipeDestination(index: number, distance: number, width: number, elapsed: number) {
  const far = Math.abs(distance) >= Math.min(100, width * 0.25);
  const flick = Math.abs(distance) >= 32 && Math.abs(distance) / Math.max(1, elapsed) > 0.5;
  return far || flick ? Math.max(0, Math.min(2, index + (distance > 0 ? -1 : 1))) : index;
}
