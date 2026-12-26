export const NAVIGATE_OUTLINE_EVENT = "orbis-navigate-outline";

// 远距离跳转直接到目标附近，避免平滑滚动逐个渲染沿途的屏外块。
const NEAR_SCROLL_MS = 160;

/** 在目标高亮期间跟踪延迟布局。一旦用户接管滚动，立即停止校准。 */
export function scrollToOutlineHeading(node: HTMLElement) {
  const region = node.closest<HTMLElement>(".document-scroll-region");
  if (!region) {
    const frame = requestAnimationFrame(() => node.scrollIntoView?.({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }

  const inset = parseFloat(getComputedStyle(region).scrollPaddingTop) || 0;
  const controller = new AbortController();
  let frame = 0;
  let start: number | undefined;
  let initialDistance = 0;
  let stableFrames = 0;
  const observer = new ResizeObserver(schedule);

  function stop() {
    controller.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
  }

  function schedule() {
    if (!frame && !controller.signal.aborted) frame = requestAnimationFrame(align);
  }

  function align(now: number) {
    frame = 0;
    if (!node.isConnected || !region?.contains(node)) return stop();
    const offset = node.getBoundingClientRect().top - region.getBoundingClientRect().top - region.clientTop - inset;
    if (start === undefined) {
      start = now;
      if (Math.abs(offset) <= region.clientHeight && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        initialDistance = offset;
      }
    }
    // 每帧按标题的当前位置计算，不能复用 content-visibility 占位时的绝对坐标。
    const remaining = initialDistance * Math.max(0, 1 - (now - start) / NEAR_SCROLL_MS) ** 3;
    const maxTop = Math.max(0, region.scrollHeight - region.clientHeight);
    const top = Math.min(maxTop, Math.max(0, region.scrollTop + offset - remaining));
    if (Math.abs(top - region.scrollTop) > 0.5) {
      region.scrollTop = top;
      stableFrames = 0;
    } else {
      stableFrames++;
    }
    if (remaining || stableFrames < 3) schedule();
  }

  for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    region.addEventListener(type, stop, { capture: true, passive: true, signal: controller.signal });
  }
  observer.observe(node.closest(".ProseMirror") ?? node);
  observer.observe(region);
  schedule();
  return stop;
}
