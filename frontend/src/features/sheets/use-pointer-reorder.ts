import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { dragScroll } from "./drag-scroll";

const DRAG_ACTIVATION_DISTANCE_PX = 5;

/** Reorder only after release. Cancellation and incidental clicks never write. */
export function usePointerReorder(onMove: (id: string, target: string, after: boolean) => void, horizontal = false) {
  const latestMove = useRef(onMove);
  latestMove.current = onMove;
  const [target, setTarget] = useState<{ id: string; after: boolean } | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);
  function start(event: ReactPointerEvent<HTMLElement>, id: string) {
    if (event.button !== 0) return;
    cancel.current?.();
    const handle = event.currentTarget;
    const scope = handle.closest<HTMLElement>("[data-reorder-scope]");
    const origin = { x: event.clientX, y: event.clientY };
    let moved = false;
    let destination: { id: string; after: boolean } | null = null;
    event.preventDefault();
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(event.pointerId);
    const locate = (x: number, y: number) => {
      let hit = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-reorder-id]");
      if (horizontal && !hit && scope) {
        // Short or collapsed lanes have no box below the header.
        const headerY = scope.getBoundingClientRect().top + 16;
        hit = document.elementFromPoint(x, headerY)?.closest<HTMLElement>("[data-reorder-id]");
        if (!hit) {
          const first = scope.firstElementChild as HTMLElement | null;
          const last = scope.lastElementChild as HTMLElement | null;
          if (first && x < first.getBoundingClientRect().left) hit = first;
          if (last && x > last.getBoundingClientRect().right) hit = last;
        }
      }
      if (!hit || hit.closest("[data-reorder-scope]") !== scope || hit.dataset.reorderId === id) {
        destination = null;
        setTarget(null);
        return;
      }
      const rect = hit.getBoundingClientRect();
      const after = horizontal ? x > rect.left + rect.width / 2 : y > rect.top + rect.height / 2;
      destination = { id: hit.dataset.reorderId!, after };
      setTarget(destination);
    };
    const scroll = horizontal && scope ? dragScroll(scope, locate, { top: 0, left: 0, right: 0 }, true) : null;
    const cleanup = () => {
      scroll?.cancel();
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", cleanup);
      handle.removeEventListener("lostpointercapture", cleanup);
      window.removeEventListener("blur", cleanup);
      setTarget(null);
      cancel.current = null;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < DRAG_ACTIVATION_DISTANCE_PX && !moved) return;
      moved = true;
      if (scroll && scope) {
        const box = scope.getBoundingClientRect();
        if (e.clientY < box.top || e.clientY > box.bottom) {
          scroll.cancel();
          destination = null;
          setTarget(null);
          return;
        }
      }
      (scroll?.move ?? locate)(e.clientX, e.clientY);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      const drop = destination;
      cleanup();
      if (moved && drop) latestMove.current(id, drop.id, drop.after);
    };
    cancel.current = cleanup;
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", cleanup);
    handle.addEventListener("lostpointercapture", cleanup);
    window.addEventListener("blur", cleanup);
  }
  return { target, start };
}
