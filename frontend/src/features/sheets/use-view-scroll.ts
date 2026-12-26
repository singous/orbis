import { useLayoutEffect, useRef, type RefObject } from "react";

// 在虚拟列表的布局钩子之后调用。滚动事件可能晚于页签切换，隐藏前以 DOM 的实际位置为准。
export function useViewScroll(ref: RefObject<HTMLElement | null>) {
  const offset = useRef<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (offset.current) {
      node.scrollLeft = offset.current.left;
      node.scrollTop = offset.current.top;
    }
    return () => {
      offset.current = { left: node.scrollLeft, top: node.scrollTop };
    };
  }, [ref]);
}
