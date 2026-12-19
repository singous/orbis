import { buttonVariants, Button } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";
import { Tooltip, TooltipContent, TooltipTrigger } from "@orbis/ui/tooltip";
import {
  RiArchiveDrawerLine, RiBookOpenLine, RiBrainLine, RiFileCopy2Fill, RiFileCopy2Line,
  RiHome4Fill, RiHome4Line, RiPuzzleLine,
} from "@remixicon/react";
import { Fragment, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

import { BotMark } from "../../shared/ui/BotMark";
import { X } from "../../shared/ui/icons";
import { workspaceRailClassName } from "./workspace-chrome";
import { workspaceRailActionClassName, workspaceRailIconClassName } from "./workspace-navigation-styles";
import { DEFAULT_WORKSPACE_PATH, resolveWorkspaceArea } from "./workspace-areas";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { WorkspaceAccountMenu } from "./WorkspaceAccountMenu";

const plannedAreas = [
  { name: "资产库", description: "管理在 Orbis 中创建的资产", Icon: RiArchiveDrawerLine },
  { name: "知识库", description: "整理和检索知识", Icon: RiBookOpenLine },
  { name: "记忆空间", description: "管理智能体的长期记忆", Icon: RiBrainLine },
  { name: "插件", description: "管理 Skill、MCP 和工具", Icon: RiPuzzleLine },
];

const railLinkClassName = cn(
  buttonVariants({ variant: "ghost" }),
  workspaceRailActionClassName,
  "rail-action text-sidebar-foreground aria-[current=page]:text-sidebar-accent-foreground",
);

export function BusinessRail({ collapsed, onExpand, onClose, children }: { collapsed: boolean; onExpand: () => void; onClose?: () => void; children?: ReactNode }) {
  const { pathname } = useLocation();
  const area = resolveWorkspaceArea(pathname);
  const current = area.menu?.id ?? area.id;
  const links = [
    { id: "home", to: DEFAULT_WORKSPACE_PATH, label: "首页", Icon: current === "home" ? RiHome4Fill : RiHome4Line },
    { id: "documents", to: "/documents", label: "文档", Icon: current === "documents" ? RiFileCopy2Fill : RiFileCopy2Line },
    { id: "bots", to: "/bots", label: "Bot", Icon: BotMark },
  ];

  return (
    <aside className={workspaceRailClassName} aria-label="应用导航">
      {onClose ? <Button className="rail-mobile-close absolute start-5 top-3" type="button" size="icon-sm" aria-label="关闭侧栏" onClick={onClose} variant="ghost"><X aria-hidden="true" /></Button> : null}
      <WorkspaceSwitcher />
      <nav className="workspace-business-nav -my-1 flex flex-none flex-col items-center gap-1 rounded-full bg-card p-1 ring-1 ring-border/80" aria-label="业务板块">
        {links.map(({ id, to, label, Icon }) => (
          <Fragment key={id}>
            <Tooltip>
              <TooltipTrigger render={
                <Link
                  to={to}
                  aria-label={id === "documents" ? "在线文档" : label}
                  aria-current={current === id ? "page" : undefined}
                  className={railLinkClassName}
                  onClick={event => {
                    if (current === id && collapsed && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
                      event.preventDefault();
                      onExpand();
                    }
                  }}
                >
                  <Icon aria-hidden="true" className={workspaceRailIconClassName} />
                </Link>
              } />
              <TooltipContent side="right" sideOffset={8}>{label}</TooltipContent>
            </Tooltip>
            {id === "documents" && children}
          </Fragment>
        ))}
        {plannedAreas.map(({ name, description, Icon }) => (
          <Tooltip key={name}>
            <TooltipTrigger render={
              <Button
                variant="ghost"
                size="icon"
                disabled
                focusableWhenDisabled
                aria-label={name}
                className={cn(workspaceRailActionClassName, "cursor-not-allowed text-muted-foreground")}
              >
                <Icon aria-hidden="true" className={workspaceRailIconClassName} />
              </Button>
            } />
            <TooltipContent side="right" sideOffset={8} className="flex-col items-start gap-0.5">
              <span className="font-medium">{name} · 暂未开放</span>
              <span className="opacity-80">{description}</span>
            </TooltipContent>
          </Tooltip>
        ))}
      </nav>
      <div className="rail-bottom mt-auto pt-7"><WorkspaceAccountMenu /></div>
    </aside>
  );
}
