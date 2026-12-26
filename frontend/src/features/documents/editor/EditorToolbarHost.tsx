import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

const EditorToolbarHostContext = createContext<{ format: HTMLElement | null; comment: HTMLElement | null }>({ format: null, comment: null });

/** Editors outside a document shell keep their inline toolbar fallback. */
export function useEditorToolbarHost(): HTMLElement | null {
  return useContext(EditorToolbarHostContext).format;
}

export function useEditorCommentHost(): HTMLElement | null {
  return useContext(EditorToolbarHostContext).comment;
}

/** The host remains mounted while the document scrolls and selection changes. */
export function EditorToolbarFrame({ children, pendingFormat }: { children: ReactNode; pendingFormat?: ReactNode }) {
  const [format, setFormat] = useState<HTMLDivElement | null>(null);
  const [comment, setComment] = useState<HTMLDivElement | null>(null);
  const slots = useMemo(() => ({ format, comment }), [format, comment]);
  return (
    <EditorToolbarHostContext.Provider value={slots}>
      <div className="document-format-bar relative z-[11] hidden min-w-0 flex-none items-center justify-between gap-2 border-b border-transparent bg-card has-[.document-format-host:not(:empty)]:flex has-[.document-comment-host:not(:empty)]:flex">
        <div className="document-format-host peer min-w-0 flex-1 empty:hidden" ref={setFormat} />
        {pendingFormat ? <div className="document-format-host min-w-0 flex-1 peer-[:not(:empty)]:hidden">{pendingFormat}</div> : null}
        <div className="document-comment-host ms-auto flex-none pe-5 empty:hidden max-[768px]:pe-1.5" ref={setComment} />
      </div>
      <div className="document-scroll-region min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain [scrollbar-gutter:stable] scroll-py-6" data-document-scroll="true">{children}</div>
    </EditorToolbarHostContext.Provider>
  );
}
