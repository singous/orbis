import { Button } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";
import { Combobox } from "@orbis/ui/combobox";
import { Toolbar, ToolbarButton, ToolbarGroup } from "@orbis/ui/toolbar";
import { ToolbarOverflow } from "@orbis/ui/toolbar-overflow";
import { DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuSeparator } from "@orbis/ui/dropdown-menu";
import { Toggle } from "@orbis/ui/toggle";
import { Bold, Code, Image, Italic, Link2, ListTree, Paperclip, Plus, Redo2, Strikethrough, Table2, Underline, Undo2 } from "../../../shared/ui/icons";
import type { ReactNode, RefObject } from "react";
import {
  editorExtraGroupClassName, editorSecondaryToolClassName, editorSeparatedGroupClassName,
  editorToolbarClassName, editorToolbarControlClassName, editorToolbarGroupClassName,
} from "./editor-control-styles";

const TEXT_MARK_TOOLS = [
  { mark: "bold", label: "粗体", Icon: Bold },
  { mark: "italic", label: "斜体", Icon: Italic },
  { mark: "underline", label: "下划线", Icon: Underline },
  { mark: "strike", label: "删除线", Icon: Strikethrough },
] as const;

function Tool({ title, active, secondary, onClick, children }: { title: string; active?: boolean; secondary?: boolean; onClick?: () => void; children: ReactNode }) {
  return <ToolbarButton disabled={!onClick} focusableWhenDisabled={false} className={secondary ? editorSecondaryToolClassName : undefined} title={title} aria-label={title} aria-pressed={active} onMouseDown={(event) => event.preventDefault()} onClick={onClick} render={<Button variant="ghost" />}>{children}</ToolbarButton>;
}

const paragraphItems = [{value:"paragraph",label:"正文"},{value:"heading:1",label:"标题 1"},{value:"heading:2",label:"标题 2"},{value:"heading:3",label:"标题 3"},{value:"bulletListItem",label:"无序列表"},{value:"numberedListItem",label:"有序列表"},{value:"checkListItem",label:"任务清单"},{value:"quote",label:"引用"},{value:"codeBlock",label:"代码块"}];

type FormatActions = {
  onUndo: () => void;
  onRedo: () => void;
  onParagraph: (value: string) => void;
  onMark: (mark: (typeof TEXT_MARK_TOOLS)[number]["mark"]) => void;
  onLink: () => void;
  onCode: () => void;
  onTable: () => void;
  onUpload: () => void;
  onMoreOpen: () => void;
  onBlockMenu: () => void;
  onInsert: () => void;
};

type Props = {
  active?: Partial<Record<(typeof TEXT_MARK_TOOLS)[number]["mark"] | "link" | "code", boolean>>;
  paragraph?: string;
  actions?: FormatActions;
  menuOpen?: boolean;
  insertButtonRef?: RefObject<HTMLButtonElement | null>;
};

export function DocumentFormatToolbar({ active, paragraph = "paragraph", actions, menuOpen, insertButtonRef }: Props) {
  return (<Toolbar className={editorToolbarClassName} aria-label="文档格式">
      <ToolbarGroup className={editorToolbarGroupClassName} aria-label="编辑历史">
        <Tool title="撤销" onClick={actions?.onUndo}><Undo2 size={16} /><span className="hidden @min-[48rem]/format:in-[.document-format-host]:inline">撤销</span></Tool>
        <Tool secondary title="重做" onClick={actions?.onRedo}><Redo2 size={16} /><span className="hidden @min-[48rem]/format:in-[.document-format-host]:inline">重做</span></Tool>
      </ToolbarGroup>
      <Combobox
        value={paragraph}
        disabled={!actions}
        onValueChange={value => { if (value !== null) actions?.onParagraph(value); }}
        items={paragraphItems}
        label="段落类型"
        size="sm"
        className={cn("editor-block-type w-26 flex-none bg-muted/70 @max-[29rem]/format:w-[85px]", editorToolbarControlClassName)}
        renderTrigger={trigger => <ToolbarButton focusableWhenDisabled={false} render={trigger} />}
      />
      <ToolbarGroup className={cn(editorToolbarGroupClassName, "editor-text-style-tools")} aria-label="文字样式">
        {TEXT_MARK_TOOLS.map(({ mark, label, Icon }) => <ToolbarButton key={mark} disabled={!actions} focusableWhenDisabled={false} render={<Toggle title={label} aria-label={label}
          pressed={Boolean(active?.[mark])} onPressedChange={() => actions?.onMark(mark)}
          className={cn(editorToolbarControlClassName, mark !== "bold" && editorSecondaryToolClassName)}
          onMouseDown={event => event.preventDefault()}><Icon size={16} /></Toggle>} />)}
      </ToolbarGroup>
      <ToolbarGroup className={cn(editorToolbarGroupClassName, editorSeparatedGroupClassName, editorExtraGroupClassName)} aria-label="行内格式">
        <Tool title="链接" active={active?.link} onClick={actions?.onLink}><Link2 size={16} /></Tool>
        <Tool title="行内代码" active={active?.code} onClick={actions?.onCode}><Code size={16} /></Tool>
      </ToolbarGroup>
      <ToolbarGroup className={cn(editorToolbarGroupClassName, editorSeparatedGroupClassName, editorExtraGroupClassName)} aria-label="表格与附件">
        <Tool title="表格" onClick={actions?.onTable}><Table2 size={16} /></Tool>
        <Tool title="上传媒体或附件" onClick={actions?.onUpload}><Image size={16} /><Paperclip size={13} /></Tool>
      </ToolbarGroup>
      <ToolbarOverflow
        label="更多格式"
        disabled={!actions}
        className="editor-more-tools hidden @max-[39rem]/format:inline-flex aria-expanded:inline-flex"
        onOpenChange={open => { if (open) actions?.onMoreOpen(); }}
        popupProps={{ className: "editor-more-menu w-48 ring-1 ring-border" }}
      >
        <DropdownMenuItem icon={<ListTree />} onClick={actions?.onBlockMenu}>当前块操作</DropdownMenuItem>
        <DropdownMenuItem icon={<Redo2 />} onClick={actions?.onRedo}>重做</DropdownMenuItem>
        <DropdownMenuSeparator />
        {TEXT_MARK_TOOLS.filter(tool => tool.mark !== "bold").map(({ label, mark, Icon }) => (
          <DropdownMenuCheckboxItem
            key={mark}
            checked={Boolean(active?.[mark])}
            closeOnClick
            onCheckedChange={() => actions?.onMark(mark)}
          >
            <Icon aria-hidden="true" />{label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuItem icon={<Link2 />} onClick={actions?.onLink}>链接</DropdownMenuItem>
        <DropdownMenuCheckboxItem checked={Boolean(active?.code)} closeOnClick onCheckedChange={actions?.onCode}>
          <Code aria-hidden="true" />行内代码
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={<Table2 />} onClick={actions?.onTable}>表格</DropdownMenuItem>
        <DropdownMenuItem icon={<Paperclip />} onClick={actions?.onUpload}>上传媒体或附件</DropdownMenuItem>
      </ToolbarOverflow>
      <ToolbarButton focusableWhenDisabled={false} disabled={!actions} render={<Button ref={insertButtonRef} type="button" className={cn(editorToolbarControlClassName, "orbis-tiptap-insert ml-auto border-transparent text-foreground hover:bg-accent aria-expanded:bg-sidebar-accent @min-[39rem]/format:in-[.document-format-host]:ms-1")} aria-label="插入内容" aria-expanded={menuOpen} onClick={actions?.onInsert} variant="ghost"><Plus size={15} />插入</Button>} />
    </Toolbar>
  );
}
