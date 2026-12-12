import { buttonVariants } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";

export const workspaceRailActionClassName = "size-9 rounded-full p-0 hover:bg-accent aria-expanded:bg-accent max-[768px]:size-11";
export const workspaceRailIconClassName = "size-[18px] max-[768px]:size-5";
export const workspaceFunctionMenuClassName = "workspace-function-menu flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain px-[9px] pb-2.5 [&>.document-tree-panel]:p-0";
export const workspaceFunctionNavClassName = "workspace-function-nav flex flex-col gap-1";
export function workspaceFunctionLinkClassName({ isActive = false, className }: { isActive?: boolean; className?: string } = {}) {
  return cn(buttonVariants({ variant: isActive ? "secondary" : "ghost" }), "workspace-function-link w-full min-w-0 justify-start whitespace-normal min-h-[39px] gap-2.5 rounded-md text-sidebar-foreground hover:bg-accent hover:text-accent-foreground", isActive && "bg-sidebar-accent font-semibold text-sidebar-accent-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground", className);
}
export const workspaceNavFooterClassName = "workspace-nav-footer mt-auto pt-[25px]";
