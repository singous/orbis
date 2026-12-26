import { Input } from "@orbis/ui/input";
import type { ReactNode } from "react";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@orbis/ui/breadcrumb";
import { BookOpen, FileText } from "@orbis/ui/icons";
import { Link } from "react-router-dom";
import { formatNotebookUpdateTime } from "../notebook-update-time";
import { editorTitleClassName } from "./document-chrome";

export function DocumentBreadcrumb({ notebookId, notebookTitle = "笔记本", title, children }: {
  notebookId?: string;
  notebookTitle?: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <Breadcrumb className="document-breadcrumb min-w-0" aria-label="文档位置">
      <BreadcrumbList className="flex-nowrap gap-[9px] text-xs max-[768px]:gap-[5px]">
        <BreadcrumbItem className="min-w-0 max-w-[42%] max-[768px]:max-w-[36%]">
          <BreadcrumbLink render={<Link to={notebookId ? `/collections/${notebookId}` : "/documents"} />} title={notebookTitle} className="flex min-w-0 items-center gap-[7px]">
            <BookOpen aria-hidden="true" size={15} className="shrink-0 max-[768px]:hidden" /><span className="truncate">{notebookTitle}</span>
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator className="shrink-0 [&>svg]:size-[13px]" />
        <BreadcrumbItem className="min-w-0">{children ?? <BreadcrumbPage title={title} className="truncate font-medium">{title}</BreadcrumbPage>}</BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}

export function DocumentEditorHeading({ title, updatedAt, description, readOnly, onTitleChange }: {
  title: string;
  updatedAt?: number;
  description?: string;
  readOnly?: boolean;
  onTitleChange?: (title: string) => void;
}) {
  return (
    <>
      <h1 className="sr-only">{title || "无标题"}</h1>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground has-[+input:focus-visible]:text-info-foreground"><FileText aria-hidden="true" size={14} />块文档</p>
      <Input variant="embedded" aria-label="文档标题" className={editorTitleClassName} placeholder="无标题" value={title} readOnly={readOnly || !onTitleChange}
        onChange={event => onTitleChange?.(event.target.value)} />
      <div className="mt-2 mb-7 flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-transparent pb-5 text-xs leading-5 text-muted-foreground">
        {updatedAt !== undefined ? <time dateTime={new Date(updatedAt).toISOString()}>{formatNotebookUpdateTime(updatedAt)} 更新</time> : null}
        {updatedAt !== undefined && description ? <span aria-hidden="true">·</span> : null}
        {description ? <span>{description}</span> : null}
      </div>
    </>
  );
}
