import { Kbd } from "@orbis/ui/kbd";
import { cn } from "@orbis/ui/cn";
import { Pagination } from "@orbis/ui/pagination";
import { reportError } from "../../shared/api/request-feedback";
import { Dialog, DialogClose } from "@orbis/ui/dialog";
import { CommandPopup, CommandInput, CommandList, CommandResult, CommandMessage, CommandFooter } from "../../shared/ui/command";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useStore } from "zustand";
import { authStore, getAuthSessionKey } from "../../shared/auth/auth-store";
import { preparePendingNavigation } from "../../shared/navigation/pending-navigation";
import { Button } from "@orbis/ui/button";
import { LoadingState } from "../../shared/ui/LoadingState";
import { Combobox } from "@orbis/ui/combobox";
import { X } from "../../shared/ui/icons";
import type { SearchFilters, SearchResult } from "./api";
import { resultHref, SEARCH_MAX_LENGTH, SEARCH_STATUS_OPTIONS, SEARCH_TYPE_LABELS } from "./search-state";
import { matchPaletteCategories, parsePaletteInput, SEARCH_PALETTE_CATEGORIES, type SearchPaletteCategory } from "./search-palette-model";
import { usePaletteSearch } from "./use-palette-search";
import { SEARCH_RESULT_ICONS, visibleSearchResults } from "./search-result-presentation";

const resultKey = (result: SearchResult) => `${result.type}:${result.workspace_id}:${result.id}`;
const plainClick = (event: MouseEvent) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;

export function GlobalSearchPalette({ initialFilters, onClose, isOpen = true, onExited = () => {} }: { initialFilters: Partial<SearchFilters>; onClose: () => void; isOpen?: boolean; onExited?: () => void }) {
  const navigate = useNavigate();
  const sessionKey = useStore(authStore, getAuthSessionKey);
  const [input, setInput] = useState(initialFilters.q ?? "");
  const [scope, setScope] = useState(() => SEARCH_PALETTE_CATEGORIES.find(item => item.type === initialFilters.type));
  const [status, setStatus] = useState<SearchFilters["status"]>(initialFilters.status ?? "active");
  const [page, setPage] = useState(initialFilters.page ?? 1);
  const [composing, setComposing] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  const openingRequest = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const composingQuery = composing ? parsePaletteInput(input) : null;
  const categories = matchPaletteCategories(input);
  const categoryMode = (!scope && !input.trim()) || (/^@\S*$/.test(input.trimStart()) && categories.length > 0);
  const ScopeIcon = scope && SEARCH_RESULT_ICONS[scope.type];
  const filters: SearchFilters = {
    q: categoryMode ? "" : composingQuery?.q ?? input.trim(),
    type: composingQuery?.category?.type ?? scope?.type ?? "all",
    status,
    page,
  };
  const { results, pendingInput } = usePaletteSearch(filters, { enabled: isOpen, composing });
  const resultItems = !pendingInput && !results.isError && filters.q ? visibleSearchResults(results.data?.items ?? []) : [];
  const options = categoryMode ? categories.map(item => item.type) : resultItems.map(resultKey);
  const selectedIndex = Math.max(0, selected ? options.indexOf(selected) : 0);
  const activeKey = options[selectedIndex];
  const activeId = activeKey ? `${listId}-${activeKey}` : undefined;
  const waiting = Boolean(filters.q && (pendingInput || results.isPending));

  useEffect(() => { setSelected(null); }, [input, scope, status, page]);
  useEffect(() => () => { openingRequest.current?.abort(); }, []);
  useLayoutEffect(() => { if (!isOpen) openingRequest.current?.abort(); }, [isOpen]);

  function close() {
    openingRequest.current?.abort();
    onClose();
  }

  function cancelOpening() {
    openingRequest.current?.abort();
    openingRequest.current = null;
    setOpening(false);
  }

  function changeInput(value: string) {
    cancelOpening();
    setInput(value);
    setPage(1);
  }

  // 仅在分隔符输入完成后将别名转成标签，保留 @docs 等普通文本和输入法组词。
  function updateQuery(value: string, isComposing: boolean) {
    if (!isComposing && /^@\S+\s/.test(value.trimStart())) {
      const { category, q } = parsePaletteInput(value);
      if (category) {
        setScope(category);
        changeInput(q);
        return;
      }
    }
    changeInput(value);
  }

  function chooseCategory(category: SearchPaletteCategory) {
    setScope(category);
    changeInput("");
    inputRef.current?.focus();
  }

  function clearCategory() {
    setScope(undefined);
    changeInput(input);
    inputRef.current?.focus();
  }

  async function openResult(result: SearchResult) {
    if (openingRequest.current) return;
    const controller = new AbortController();
    openingRequest.current = controller;
    setOpening(true);

    const sourceSession = sessionKey;
    try {
      await preparePendingNavigation(controller.signal);
      if (controller.signal.aborted || getAuthSessionKey(authStore.getState()) !== sourceSession) return;
      const href = resultHref(result);
      onClose();
      navigate(href);
    } catch (error) {
      if (!controller.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) {
        reportError(error);
      }
    } finally {
      if (openingRequest.current === controller) openingRequest.current = null;
      if (!controller.signal.aborted) setOpening(false);
    }
  }

  function activate() {
    if (!activeKey || opening || pendingInput || composing) return;
    if (categoryMode) chooseCategory(categories[selectedIndex]);
    else if (resultItems[selectedIndex]) void openResult(resultItems[selectedIndex]);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || composing || event.keyCode === 229) {
      // Let the input method consume Escape without dismissing the palette.
      if (event.key === "Escape") event.stopPropagation();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      inputRef.current?.focus();
      return;
    }
    if (event.key === "Backspace" && !input && scope) {
      event.preventDefault();
      clearCategory();
      return;
    }
    if (event.key === "Enter") { event.preventDefault(); activate(); return; }
    if (!options.length || opening) return;
    let next = selectedIndex;
    if (event.key === "ArrowDown") next = (selectedIndex + 1) % options.length;
    else if (event.key === "ArrowUp") next = (selectedIndex - 1 + options.length) % options.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = options.length - 1;
    else return;
    event.preventDefault();
    setSelected(options[next]);
    listRef.current?.querySelectorAll<HTMLElement>('[role="option"]')[next]?.scrollIntoView?.({ block: "nearest" });
  }

  return <Dialog open={isOpen} onOpenChange={open => { if (!open) close(); }} onOpenChangeComplete={open => { if (!open) onExited(); }}>
    <CommandPopup preset="workspace" title="全局搜索" initialFocus={inputRef} inert={!isOpen ? true : undefined}>
      <CommandInput
        ref={inputRef}
        type="search"
        aria-label="搜索任何内容"
        placeholder={scope?.description ?? "搜索文档、笔记本或文件…"}
        aria-autocomplete="list"
        listId={listId}
        activeId={activeId}
        value={input}
        maxLength={SEARCH_MAX_LENGTH}
        onChange={event => updateQuery(event.currentTarget.value, composing)}
        onKeyDown={handleKey}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={event => { setComposing(false); updateQuery(event.currentTarget.value, false); }}
      >
        {input && (
          <Button
            aria-label="清空搜索"
            size="icon-xs"
            variant="ghost"
            className="rounded-full text-muted-foreground"
            onClick={() => { changeInput(""); inputRef.current?.focus(); }}
          >
            <X aria-hidden="true" size={14} />
          </Button>
        )}
        <DialogClose render={<Button aria-keyshortcuts="Escape" size="sm" variant="ghost" className="px-1 text-muted-foreground" />}>
          <Kbd className="h-6 rounded-md px-1.5 max-[560px]:hidden">Esc</Kbd>
          <span className="text-xs min-[560px]:sr-only">关闭搜索</span>
        </DialogClose>
      </CommandInput>

      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-3 sm:px-5">
        {scope && ScopeIcon && (
          <Button
            size="sm"
            variant="ghost"
            aria-label={`清除类型筛选：${scope.label}`}
            className="h-7.5 gap-1.5 bg-info text-info-foreground hover:bg-info hover:text-info-foreground"
            startIcon={<ScopeIcon />}
            endIcon={<X className="size-3.5" />}
            onClick={clearCategory}
          >
            {scope.label}
          </Button>
        )}
        <Combobox<SearchFilters["status"]>
          items={SEARCH_STATUS_OPTIONS}
          value={status}
          label="内容状态"
          size="sm"
          onValueChange={value => {
            if (value === null) return;
            cancelOpening();
            setStatus(value);
            setPage(1);
          }}
          popupProps={{ role: "region", "aria-label": "内容状态选项", className: "min-w-32" }}
        />
        {scope && !input && (
          <span className="ms-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground max-[480px]:hidden">
            输入 <Kbd>@</Kbd> 切换类型
          </span>
        )}
        {!waiting && filters.q && !results.isError && results.data && (
          <span className="ms-auto text-xs text-muted-foreground" role="status">找到 {results.data.pagination.total} 条结果</span>
        )}
      </div>

      <div className={cn("min-h-0 overflow-y-auto overscroll-contain", (categoryMode || filters.q) && "px-2 pb-2")}>
        {categoryMode && <p className="mx-3 mb-1 mt-2 text-xs font-medium text-muted-foreground">选择搜索内容</p>}
        {waiting && <LoadingState label="正在搜索…" compact />}
        {!waiting && filters.q && !results.isError && results.data && !resultItems.length && (
          <CommandMessage kind="empty" description="没有匹配的内容。试试其他关键词。" />
        )}
        <CommandList
          ref={listRef}
          id={listId}
          aria-label={categoryMode ? "搜索内容类型" : "搜索结果"}
          aria-busy={waiting || opening}
          layout={categoryMode ? "categories" : "results"}
        >
          {categoryMode ? categories.map(category => {
            const Icon = SEARCH_RESULT_ICONS[category.type];
            return (
              <Button
                key={category.type}
                id={`${listId}-${category.type}`}
                role="option"
                aria-selected={activeKey === category.type}
                tabIndex={-1}
                type="button"
                variant="ghost"
                className="group h-auto min-w-0 justify-start gap-3 rounded-xl p-2.5 text-start hover:bg-accent aria-selected:bg-accent"
                onMouseMove={() => setSelected(category.type)}
                onClick={() => chooseCategory(category)}
              >
                <span className="grid size-8 flex-none place-items-center rounded-lg bg-muted text-muted-foreground group-aria-selected:bg-info group-aria-selected:text-info-foreground">
                  <Icon aria-hidden="true" size={18} />
                </span>
                <span className="grid min-w-0 gap-0.5">
                  <strong className="text-sm font-medium">{category.label}</strong>
                  <span className="truncate text-xs font-normal text-muted-foreground">{category.description}</span>
                </span>
                <span className="ms-auto font-mono text-xs font-normal text-muted-foreground">{category.alias}</span>
              </Button>
            );
          }) : resultItems.map(result => {
            const Icon = SEARCH_RESULT_ICONS[result.type];
            const key = resultKey(result);
            return <CommandResult key={key} selected={activeKey === key} icon={Icon} title={result.title || "未命名内容"} path={result.location} excerpt={result.snippet ? <>{result.match === "comment" ? "评论：" : ""}{result.snippet}</> : undefined} metadata={<>{SEARCH_TYPE_LABELS[result.type]}{result.status === "archived" ? " · 归档" : ""}</>} element={<Link id={`${listId}-${key}`} aria-disabled={opening || undefined} data-search-result tabIndex={-1} onMouseMove={() => setSelected(key)} to={resultHref(result)} onClick={event => { if (plainClick(event)) { event.preventDefault(); void openResult(result); } }} />} />;
          })}
        </CommandList>
        {!waiting && !results.isError && filters.q && results.data && results.data.pagination.total_pages > 1 ? <Pagination
          label="搜索结果分页"
          size="xs"
          className="mt-4 justify-center"
          hasPrevious={results.data.pagination.has_previous && !opening}
          hasNext={results.data.pagination.has_next && !opening}
          onPrevious={() => setPage(current => current - 1)}
          onNext={() => setPage(current => current + 1)}
        >第 {results.data.pagination.page} / {results.data.pagination.total_pages} 页</Pagination> : null}
      </div>
      {(options.length > 0 || opening) && (
        <CommandFooter>
          <span className="inline-flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> 选择</span>
          <span className="inline-flex items-center gap-1.5" role={opening ? "status" : undefined}>
            {opening ? "正在准备打开…" : <><Kbd>Enter</Kbd>{categoryMode ? "筛选" : "打开"}</>}
          </span>
        </CommandFooter>
      )}
    </CommandPopup>
  </Dialog>;
}
