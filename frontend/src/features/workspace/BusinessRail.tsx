import { buttonVariants, Button } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";
import { RiFileCopy2Fill, RiFileCopy2Line, RiLayoutGridFill, RiLayoutGridLine } from "@remixicon/react";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

import { X } from "../../shared/ui/icons";
import { workspaceRailClassName } from "./workspace-chrome";
import { workspaceRailActionClassName } from "./workspace-navigation-styles";
import { DEFAULT_WORKSPACE_PATH, resolveWorkspaceArea } from "./workspace-areas";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { WorkspaceAccountMenu } from "./WorkspaceAccountMenu";

const railLinkClassName = cn(
  buttonVariants({ variant: "ghost" }),
  workspaceRailActionClassName,
  "rail-action text-sidebar-foreground aria-[current=page]:text-sidebar-accent-foreground",
);

export function BusinessRail({ collapsed, onExpand, onClose, children }: { collapsed: boolean; onExpand: () => void; onClose?: () => void; children?: ReactNode }) {
  const { pathname } = useLocation();
  const area = resolveWorkspaceArea(pathname).id;
  const home = area === "home";
  const documents = area === "documents" || area === "search";
  const links = [
    { to: DEFAULT_WORKSPACE_PATH, label: "首页", name: "首页", active: home, Icon: home ? RiLayoutGridFill : RiLayoutGridLine },
    { to: "/documents", label: "文档", name: "在线文档", active: documents, Icon: documents ? RiFileCopy2Fill : RiFileCopy2Line },
  ];

  return (
    <aside className={workspaceRailClassName} aria-label="应用导航">
      {onClose ? <Button className="rail-mobile-close absolute start-5 top-3" type="button" size="icon-sm" aria-label="关闭侧栏" onClick={onClose} variant="ghost"><X aria-hidden="true" /></Button> : null}
      <WorkspaceSwitcher />
      <nav className="workspace-business-nav -my-1 flex flex-none flex-col items-center gap-3 rounded-full bg-card p-1 ring-1 ring-border/80" aria-label="业务板块">
        {links.map(({ to, label, name, active, Icon }) => (
          <Link
            key={to}
            to={to}
            aria-label={name}
            aria-current={active ? "page" : undefined}
            className={railLinkClassName}
            onClick={event => {
              if (active && collapsed && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                event.preventDefault();
                onExpand();
              }
            }}
          >
            <Icon aria-hidden="true" className="size-[22px]" />
            <span className="text-[11px]">{label}</span>
          </Link>
        ))}
        {children}
      </nav>
      <div className="rail-bottom mt-auto pt-7"><WorkspaceAccountMenu /></div>
    </aside>
  );
}
