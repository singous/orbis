// Keep selecting or sorting when the pointer rests against a scroll edge.
// Restrict hit testing to the data area, excluding sticky controls.
export function dragScroll(node: HTMLElement, hit: (x: number, y: number) => void,
  inset: { left: number; right: number; top: number }, horizontalOnly = false) {
  let frame = 0;
  const speed = (pos: number, lo: number, hi: number) => {
    const margin = Math.min(32, (hi - lo) / 4);
    if (pos < lo + margin) return -Math.min(18, Math.ceil((lo + margin - pos) / 2));
    if (pos > hi - margin) return Math.min(18, Math.ceil((pos - hi + margin) / 2));
    return 0;
  };
  function move(x: number, y: number) {
    cancelAnimationFrame(frame);
    const bounds = node.getBoundingClientRect();
    const left = bounds.left + inset.left, right = bounds.left + node.clientWidth - inset.right;
    const top = bounds.top + inset.top, bottom = bounds.top + node.clientHeight;
    if (left >= right || top >= bottom) return;
    const dx = speed(x, left, right), dy = horizontalOnly ? 0 : speed(y, top, bottom);
    hit(Math.max(left + 1, Math.min(right - 1, x)), Math.max(top + 1, Math.min(bottom - 1, y)));
    if (!dx && !dy) return;
    frame = requestAnimationFrame(() => {
      const beforeX = node.scrollLeft, beforeY = node.scrollTop;
      node.scrollBy(dx, dy);
      if (node.scrollLeft !== beforeX || node.scrollTop !== beforeY) move(x, y);
    });
  }
  return { move, cancel: () => cancelAnimationFrame(frame) };
}
