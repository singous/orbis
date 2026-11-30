import { InheritedOverlayScope } from "@orbis/ui/portal";
import { cn } from "@orbis/ui/cn";
import { Popover as BrandPopover, PopoverContent } from "@orbis/ui/popover";
import { useMemo, useRef, type ReactNode } from "react";
import { sheetPopoverClassName } from "./sheet-chrome";

const ANCHOR_GAP = 6;
const VIEWPORT_MARGIN = 8;

export type Anchor = { left: number; top: number; element?: HTMLElement };
export function anchorAt(element: Element): Anchor {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.bottom + ANCHOR_GAP, element: element instanceof HTMLElement ? element : undefined };
}

export function Popover({ anchor, label, children, onClose, wide = false, className, anchorElement, onEscape, onTab }: {
  anchor: Anchor;
  label: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  className?: string;
  anchorElement?: HTMLElement | null;
  onEscape?: () => void;
  onTab?: (backward: boolean) => void;
}) {
  const trigger = anchorElement ?? anchor.element;
  const point = useMemo(() => ({
    getBoundingClientRect: () => DOMRect.fromRect({ x: anchor.left, y: anchor.top }),
  }), [anchor.left, anchor.top]);
  const popup = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(true);
  const opener = useRef(trigger ?? document.activeElement);
  return <InheritedOverlayScope>
    <BrandPopover open onOpenChange={(open, details) => {
      if (open) return;
      const target = details.event.target;
      if (details.reason === "focus-out" || (target instanceof Element && target.closest('[data-slot="toast-viewport"]'))) {
        details.cancel();
        return;
      }
      if (details.reason === "outside-press") {
        if (target instanceof Node && anchorElement?.contains(target)) {
          details.cancel();
          return;
        }
        restoreFocus.current = false;
      }
      if (details.reason === "escape-key" && onEscape) {
        restoreFocus.current = false;
        onEscape();
      } else {
        onClose();
      }
    }}>
      <PopoverContent
        anchor={trigger?.isConnected ? trigger : point}
        sideOffset={trigger?.isConnected ? ANCHOR_GAP : 0}
        align="start" positionMethod="fixed" collisionPadding={VIEWPORT_MARGIN}
        ref={popup} aria-label={label} size="sm"
        initialFocus={() => !popup.current?.contains(document.activeElement)}
        className={cn(sheetPopoverClassName, className, wide && "wide w-90 [@media(max-width:760px)]:w-[min(360px,calc(100vw-16px))]")}
        finalFocus={() => restoreFocus.current && opener.current instanceof HTMLElement && opener.current.isConnected ? opener.current : false}
        onKeyDown={event => {
          // Nested portals handle their own keys. F6 belongs to the toast viewport.
          if (event.key === "F6" || !(event.target instanceof HTMLElement) || !event.currentTarget.contains(event.target)) return;
          if (event.key === "Escape") return;
          event.stopPropagation();
          if (event.key === "Tab" && onTab) {
            event.preventDefault();
            restoreFocus.current = false;
            onTab(event.shiftKey);
            return;
          }
          const menu = event.target.closest('[role="menu"]');
          if (!menu || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
          const items = Array.from(menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
          if (!items.length) return;
          event.preventDefault();
          const current = items.indexOf(event.target as HTMLButtonElement);
          const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
            : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
          items[next].focus();
        }}
      >
        {children}
      </PopoverContent>
    </BrandPopover>
  </InheritedOverlayScope>;
}
