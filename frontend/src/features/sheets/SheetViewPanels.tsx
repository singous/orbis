import { Activity, createContext, memo, useContext, useLayoutEffect, useRef, useState, type DependencyList, type ReactNode } from "react";
import type { View } from "./model";

type Content = { children: ReactNode; inputs: DependencyList };

// 隐藏时保留上次的内容。返回时仅在当前视图的渲染依赖变化后更新记录树。
const Panel = memo(function Panel({ children }: Content & { active: boolean }) {
  return children;
}, (prev, next) => !next.active || (
  prev.inputs.length === next.inputs.length &&
  next.inputs.every((value, index) => Object.is(value, prev.inputs[index]))
));

const MAX_PANELS = 3;
const ViewActive = createContext(true);

// Portal 位于面板 DOM 之外。切走时即卸载临时控件，避免暂停的退出动画覆盖下一页。
export function ActiveViewOnly({ children }: { children: ReactNode }) {
  return useContext(ViewActive) ? children : null;
}

export function SheetViewPanels({ views, activeId, children, inputs }: Content & {
  views: View[];
  activeId: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const previous = useRef(activeId);
  useLayoutEffect(() => {
    const from = views.findIndex(view => view.id === previous.current);
    const to = views.findIndex(view => view.id === activeId);
    previous.current = activeId;
    const content = panel.current?.querySelector<HTMLElement>(".sheet-board, .sheet-grid-scroll");
    if (from < 0 || from === to || !content?.animate || document.activeElement?.matches('[role="tab"]:focus-visible') ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const motion = content.animate([
      { opacity: 0.78, transform: `translateX(${to > from ? 8 : -8}px)` },
      { opacity: 1, transform: "none" },
    ], { duration: 180, easing: "cubic-bezier(.2,.7,.25,1)" });
    return () => motion.cancel();
  }, [activeId, views]);

  const [recent, setRecent] = useState([activeId]);
  const retained = recent.filter(id => id !== activeId && views.some(view => view.id === id));
  const ids = [activeId, ...retained].slice(0, MAX_PANELS);
  if (recent[0] !== activeId || recent.length !== ids.length) setRecent(ids);

  // 淘汰按访问顺序，DOM 仍按页签顺序。Activity 在隐藏时撤销订阅和导航拦截。
  return views.filter(view => ids.includes(view.id)).map(({ id }) => {
    const active = id === activeId;
    return (
      <ViewActive.Provider key={id} value={active}>
        <Activity mode={active ? "visible" : "hidden"}>
          <div ref={active ? panel : undefined} className="flex min-h-0 flex-1 flex-col overflow-clip">
            <Panel active={active} inputs={inputs}>{children}</Panel>
          </div>
        </Activity>
      </ViewActive.Provider>
    );
  });
}
