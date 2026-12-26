import { memo, useCallback, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";
import { Pin, X } from "@orbis/ui/icons";
import { editorOutlineLinkClassName } from "./editor-control-styles";

export type Heading = { id: string; text: string; level: number };

const headingSelector = ":is(h1,h2,h3,h4,h5,h6)[data-orbis-block-id]";

function useReadingPosition(layout: RefObject<HTMLDivElement | null>, headings: Heading[]) {
  const [active, setActive] = useState(0);
  useLayoutEffect(() => {
    const host = layout.current;
    const scroller = host?.closest(".document-scroll-region");
    if (!host || !scroller || !headings.length) return;
    const ids = new Map(headings.map((heading, index) => [heading.id, index]));
    let frame = 0;
    let nodes: HTMLElement[] | undefined;
    function measure() {
      frame = 0;
      if (!host || !scroller) return;
      // 只在正文结构变化时重建索引，滚动时二分查找，避免逐个测量长文档的屏外块。
      nodes ??= Array.from(host.querySelectorAll<HTMLElement>(`.ProseMirror ${headingSelector}`))
        .filter(node => ids.has(node.dataset.orbisBlockId!));
      const line = scroller.getBoundingClientRect().top + 40;
      let lo = 0, hi = nodes.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (nodes[mid].getBoundingClientRect().top <= line) lo = mid + 1;
        else hi = mid;
      }
      const atEnd = scroller.scrollTop > 0 && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 2;
      const node = nodes[atEnd ? nodes.length - 1 : Math.max(0, lo - 1)];
      setActive(node ? ids.get(node.dataset.orbisBlockId!) ?? 0 : 0);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    // 悬停手柄、批注标记和行内编辑也会增删 DOM，但不会替换标题元素。
    const changes = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === "attributes" && (record.target as Element).matches("h1,h2,h3,h4,h5,h6")) {
          nodes = undefined;
          schedule();
          return;
        }
        for (const changed of [record.addedNodes, record.removedNodes]) {
          for (const node of changed) {
            if (node instanceof Element && (node.matches(headingSelector) || node.querySelector(headingSelector))) {
              nodes = undefined;
              schedule();
              return;
            }
          }
        }
      }
    });
    const article = host.querySelector(".editor-canvas") ?? host;
    changes.observe(article, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-orbis-block-id"] });
    const resize = new ResizeObserver(schedule);
    resize.observe(article);
    resize.observe(scroller);
    scroller.addEventListener("scroll", schedule, { passive: true });
    measure();
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      resize.disconnect();
      scroller.removeEventListener("scroll", schedule);
    };
  }, [layout, headings]);
  return active;
}

type Props = {
  layout: RefObject<HTMLDivElement | null>;
  width: number;
  viewportHeight: number;
  headings: Heading[];
  loading: boolean;
  pinned: boolean;
  canPin: boolean;
  onPin: (value: boolean) => void;
  onNavigate: (id: string) => void;
};

const HeadingLink = memo(function HeadingLink({ item, active, onSelect }: {
  item: Heading;
  active: boolean;
  onSelect: (id: string) => void;
}) {
  return <Button type="button" variant="ghost" title={item.text}
    aria-current={active ? "location" : undefined}
    className={cn(editorOutlineLinkClassName, active && "bg-info font-semibold text-info-foreground")}
    style={{ paddingLeft: 8 + (item.level - 1) * 10 }}
    onClick={() => onSelect(item.id)}>
    <span className="truncate">{item.text}</span>
  </Button>;
});

export const EditorOutline = memo(function EditorOutline({ layout, width, viewportHeight, headings, loading, pinned, canPin, onPin, onNavigate }: Props) {
  const active = useReadingPosition(layout, headings);
  const id = useId();
  const [preview, setPreview] = useState(false);
  const open = pinned || preview;
  const rail = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);
  const focusList = useRef(false);

  useLayoutEffect(() => {
    const container = open ? list.current : trigger.current;
    const current = container?.children[active] as HTMLElement | undefined;
    if (!container || !current) return;
    if (open && focusList.current) {
      focusList.current = false;
      current.focus({ preventScroll: true });
    }
    const top = current.offsetTop;
    if (!open || top < container.scrollTop || top + current.offsetHeight > container.scrollTop + container.clientHeight) {
      container.scrollTop = top - (container.clientHeight - current.offsetHeight) / 2;
    }
  }, [open, active, headings]);

  const close = useCallback(() => {
    onPin(false);
    setPreview(false);
    trigger.current?.focus({ preventScroll: true });
  }, [onPin]);

  useLayoutEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      if (!rail.current?.contains(event.target as Node)) setPreview(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pinned) {
        setPreview(false);
        trigger.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open, pinned]);

  if (!headings.length) return null;
  return <div ref={rail} style={{ width, height: viewportHeight }} className="editor-outline-rail pointer-events-none sticky top-0 z-10 col-start-1 row-start-1 grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] self-start"
    onPointerLeave={event => {
      if (event.pointerType === "mouse" && !rail.current?.querySelector(":focus-visible")) setPreview(false);
    }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPreview(false); }}>
    <Button ref={trigger} type="button" variant="ghost" aria-label="文档大纲" aria-controls={open ? id : undefined} aria-expanded={open}
      className={cn("editor-outline-toggle relative col-start-1 row-start-1 block h-auto max-h-[52vh] w-5 self-center overflow-hidden rounded-none border-0 p-0 text-muted-foreground hover:bg-transparent @min-[1200px]/editor-layout:w-7", open ? "opacity-0" : "pointer-events-auto")}
      tabIndex={open ? -1 : 0}
      onPointerEnter={event => { if (event.pointerType === "mouse") setPreview(true); }}
      onClick={() => { focusList.current = true; setPreview(true); }}>
      {headings.map(({ id, level }, index) => (
        <span key={id} aria-hidden="true" data-active={index === active || undefined} data-level={level} className="flex h-4 w-full items-center justify-center">
          <span className={cn("h-0.5 rounded-full", active === index ? "bg-info-foreground" : "bg-muted-foreground/30")}
            style={{ width: Math.max(6, 19 - level * 2) }} />
        </span>
      ))}
    </Button>
    {open && <aside id={id} aria-label="文档大纲"
      className={cn("editor-outline pointer-events-auto flex min-h-0 min-w-0 flex-col px-2 py-3",
        pinned ? "col-start-1 row-start-1 my-2 overflow-hidden" :
          "absolute inset-y-0 start-0 w-60 max-w-[calc(100cqi-12px)] rounded-xl border border-border bg-popover text-popover-foreground shadow-lg motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-100")}>
      <header className="mb-2 flex items-center gap-1 ps-2">
        <strong className="flex-1 text-sm">大纲</strong>
        {canPin && <Button type="button" variant="ghost" size="icon-sm" aria-label={pinned ? "取消固定大纲" : "固定大纲"}
          aria-pressed={pinned} onClick={() => { if (pinned) close(); else { onPin(true); setPreview(false); } }}>
          <Pin aria-hidden="true" className={pinned ? "fill-current text-info-foreground" : "text-muted-foreground"} />
        </Button>}
        <Button type="button" variant="ghost" size="icon-sm" aria-label="收起大纲"
          onClick={close}>
          <X aria-hidden="true" />
        </Button>
      </header>
      <nav ref={list} aria-label="文档标题" aria-busy={loading} className="relative min-h-0 space-y-0.5 overflow-y-auto overscroll-contain scrollbar-none"
        onClick={event => {
          event.stopPropagation();
          if (!pinned && (event.target as Element).closest("button")) close();
        }}>
        {headings.map((item, index) => (
          <HeadingLink key={item.id} item={item} active={index === active} onSelect={onNavigate} />
        ))}
      </nav>
    </aside>}
  </div>;
});
