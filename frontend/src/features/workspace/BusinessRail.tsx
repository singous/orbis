import { buttonVariants, Button } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";
import { Tooltip, TooltipContent, TooltipTrigger } from "@orbis/ui/tooltip";
import {
  RiArchiveDrawerLine, RiBookOpenLine, RiBrainLine, RiFileCopy2Fill, RiFileCopy2Line,
  RiHome4Fill, RiHome4Line, RiPuzzleFill, RiPuzzleLine, RiRobot2Line,
} from "@remixicon/react";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

import { X } from "../../shared/ui/icons";
import { workspaceRailClassName } from "./workspace-chrome";
import { workspaceRailActionClassName, workspaceRailIconClassName } from "./workspace-navigation-styles";
import { DEFAULT_WORKSPACE_PATH, resolveWorkspaceArea } from "./workspace-areas";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { WorkspaceAccountMenu } from "./WorkspaceAccountMenu";

const plannedAreas = [
  { name: "Bot", description: "搭建自己的智能体", Icon: RiRobot2Line },
  { name: "资产库", description: "管理在 Orbis 中创建的资产", Icon: RiArchiveDrawerLine },
  { name: "知识库", description: "整理和检索知识", Icon: RiBookOpenLine },
  { name: "记忆空间", description: "管理智能体的长期记忆", Icon: RiBrainLine },
];

const railLinkClassName = cn(
  buttonVariants({ variant: "ghost" }),
  workspaceRailActionClassName,
  "rail-action text-sidebar-foreground aria-[current=page]:text-sidebar-accent-foreground",
);

export function BusinessRail({ collapsed, onExpand, onClose, children }: { collapsed: boolean; onExpand: () => void; onClose?: () => void; children?: ReactNode }) {
  const { pathname } = useLocation();
  const area = resolveWorkspaceArea(pathname);
  const home = area.id === "home";
  const documents = area.menu?.id === "documents";
  const links = [
    { to: DEFAULT_WORKSPACE_PATH, label: "首页", name: "首页", active: home, Icon: home ? RiHome4Fill : RiHome4Line },
    { to: "/documents", label: "文档", name: "在线文档", active: documents, Icon: documents ? RiFileCopy2Fill : RiFileCopy2Line },
  ];

  const renderLink = ({ to, label, name, active, Icon }: (typeof links)[number]) => (
    <Tooltip key={to}>
      <TooltipTrigger render={
        <Link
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
          <Icon aria-hidden="true" className={workspaceRailIconClassName} />
        </Link>
      } />
      <TooltipContent side="right" sideOffset={8}>{label}</TooltipContent>
    </Tooltip>
  );

  return (
    <aside className={workspaceRailClassName} aria-label="应用导航">
      {onClose ? <Button className="rail-mobile-close absolute start-5 top-3" type="button" size="icon-sm" aria-label="关闭侧栏" onClick={onClose} variant="ghost"><X aria-hidden="true" /></Button> : null}
      <WorkspaceSwitcher />
      <nav className="workspace-business-nav -my-1 flex flex-none flex-col items-center gap-1 rounded-full bg-card p-1 ring-1 ring-border/80" aria-label="业务板块">
        {links.map(renderLink)}
        {children}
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
        {renderLink({ to: "/plugins/model-providers", label: "插件", name: "插件", active: area.id === "plugins", Icon: area.id === "plugins" ? RiPuzzleFill : RiPuzzleLine })}
      </nav>
      <div className="rail-bottom mt-auto pt-7"><WorkspaceAccountMenu /></div>
    </aside>
  );
}
