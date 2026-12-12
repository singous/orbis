import { cn } from "@orbis/ui/cn";
import { matchPath } from "react-router-dom";

/** Startup and the mounted shell reserve the same navigation and content tracks. */
export const workspaceShellClassName = "workspace-shell h-dvh min-w-0 overflow-hidden bg-background text-foreground [--rail-width:60px] max-[768px]:[--rail-width:72px] [--sidebar-default-width:180px] [--sidebar-width:var(--sidebar-default-width)] data-[notebook-navigation=true]:[--sidebar-default-width:240px] motion-reduce:[&_.animate-spin]:animate-none";
export const workspaceGridClassName = "workspace-shell-grid relative grid h-full min-h-0 grid-cols-[calc(var(--rail-width)+var(--sidebar-width))_minmax(0,1fr)] in-[.sidebar-collapsed]:grid-cols-[var(--rail-width)_minmax(0,1fr)] max-[768px]:grid-cols-[minmax(0,1fr)] max-[768px]:in-[.sidebar-collapsed]:grid-cols-[minmax(0,1fr)] in-[.sidebar-animating]:transition-[grid-template-columns] in-[.sidebar-animating]:duration-(--sidebar-transition-duration) in-[.sidebar-animating]:ease-(--sidebar-transition-easing) in-[.workspace-resizing]:transition-none max-[768px]:transition-none motion-reduce:transition-none";
export const workspaceMainNavigationClassName = "workspace-main-navigation relative flex min-h-0 min-w-0 bg-(--ob-workspace-menu) max-[768px]:invisible max-[768px]:fixed max-[768px]:inset-y-0 max-[768px]:start-0 max-[768px]:z-[45] max-[768px]:w-[min(310px,calc(100vw-32px))] max-[768px]:-translate-x-full max-[768px]:transition-[transform,visibility] max-[768px]:duration-[160ms] max-[768px]:in-[.main-navigation-open]:visible max-[768px]:in-[.main-navigation-open]:translate-x-0 max-[768px]:in-[.sidebar-unavailable]:w-(--rail-width) motion-reduce:transition-none";
export const workspaceRailClassName = "workspace-business-rail flex min-h-0 w-(--rail-width) flex-none flex-col items-center overflow-auto bg-(--ob-workspace-rail) px-1 pt-2 pb-4 max-[768px]:pt-14";
const documentSections = ["/documents", "/documents/recent", "/documents/quick-notes", "/documents/archive"];

export function workspaceMainAreaClassName(pathname: string, hasContext = false) {
  return cn(
    "workspace-main-area grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] overflow-hidden [&.has-context]:grid-cols-[minmax(0,1fr)_270px] max-[1200px]:[&.has-context]:grid-cols-[minmax(0,1fr)_230px] max-[768px]:[&.has-context]:grid-cols-[minmax(0,1fr)]",
    hasContext && "has-context",
    documentSections.some(path => matchPath(path, pathname)) && "@container/document-area",
  );
}

export function workspaceContentClassName(pathname: string, documentLayout: boolean) {
  return cn(
    "workspace-content min-h-0 min-w-0 overflow-auto overscroll-contain [--ob-page-header-border:transparent] [&.workspace-document-content]:flex [&.workspace-document-content]:flex-col [&.workspace-document-content]:overflow-hidden [&.workspace-document-content]:bg-card",
    // 居中列达到最大宽度后，为两侧预留相同的滚动条空间，避免长列表的标题向左偏移。
    "@min-[1440px]/document-area:[scrollbar-gutter:stable_both-edges]",
    "bg-background",
    matchPath("/documents", pathname) && "bg-(--ob-notebook-shelf)",
    matchPath("/documents/quick-notes", pathname) && "bg-(--ob-document-surface)",
    documentLayout && "workspace-document-content",
  );
}

export const workspaceToolbarClassName = "workspace-toolbar sticky top-0 z-10 flex min-h-[55px] items-center gap-3 border-b border-transparent bg-card px-[25px] py-2.5 max-[768px]:min-h-[49px] max-[768px]:gap-2 max-[768px]:px-[13px] max-[768px]:py-2 in-[.workspace-document-content]:relative in-[.workspace-document-content]:min-h-12 in-[.workspace-document-content]:flex-none in-[.workspace-document-content]:gap-4 in-[.workspace-document-content]:px-5 in-[.workspace-document-content]:py-0 min-[768px]:data-[document-editor=true]:min-h-16 min-[768px]:data-[menu-collapsed=true]:ps-13 max-[768px]:in-[.workspace-document-content]:gap-2 max-[768px]:in-[.workspace-document-content]:px-2.5";
export const workspaceRouteClassName = "workspace-route-content focus-ring min-w-0 bg-transparent focus-visible:outline-offset-[-2px] in-[.workspace-document-content]:flex in-[.workspace-document-content]:min-h-0 in-[.workspace-document-content]:flex-1 in-[.workspace-document-content]:flex-col in-[.workspace-document-content]:overflow-hidden";

// 以固定导航轨为锚点，中心与 Logo 齐平（顶部 8px + 高度 40px 的一半）。点击区域扩至 24px。
export const workspaceMenuToggleClassName = [
  "workspace-menu-toggle absolute top-4.5 start-[calc(var(--rail-width)+2px)] z-20 size-5 rounded-sm p-0",
  "active:not-aria-[haspopup]:translate-y-0 aria-expanded:bg-transparent",
  "after:absolute after:-inset-0.5 transition-colors motion-reduce:transition-none max-[768px]:hidden",
].join(" ");
export const mobileDrawerControlClassName = "workspace-mobile-drawer-control hidden flex-none max-[768px]:inline-flex";
