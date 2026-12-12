import type { ReactNode } from "react";
import type { Notebook } from "@/shared/api/schemas";
import { NotebookIcon } from "./NotebookIcon";
import { NotebookCoverIdentity, notebookCoverIconClassName, NotebookCoverPending } from "./NotebookCoverIdentity";

type NotebookIdentityProps = {
  notebook?: Pick<Notebook, "icon" | "title">;
} & (
  | { variant: "cover"; metadata: ReactNode }
  | { variant: "sidebar"; metadata?: never }
);

/** 侧栏只显示标题，笔记本封面保留图标和统计信息。 */
export function NotebookIdentity({ notebook, variant, metadata }: NotebookIdentityProps) {
  const title = notebook?.title ?? "正在加载…";
  if (variant === "sidebar") return <span className="truncate">{title}</span>;
  if (!notebook) return <NotebookCoverPending metadata={metadata} />;
  return <NotebookCoverIdentity title={title} metadata={metadata}
    icon={<NotebookIcon icon={notebook.icon} size="lg" className={notebookCoverIconClassName} />}
  />;
}
