import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EditorLayout, EditorOutlineStore } from "./EditorLayout";
import { NAVIGATE_OUTLINE_EVENT, scrollToOutlineHeading } from "./outline-navigation";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mountScroller() {
  vi.useFakeTimers();
  let resize = () => {};
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  const { container } = render(
    <div className="document-scroll-region" style={{ scrollPaddingTop: "24px" }}>
      <div className="ProseMirror"><h2>目标</h2></div>
    </div>,
  );
  const node = screen.getByRole("heading");
  const region = container.firstElementChild as HTMLElement;
  Object.defineProperties(region, { clientHeight: { value: 800 }, scrollHeight: { value: 100000 } });
  let position = 40000;
  vi.spyOn(region, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 113, 900, 800));
  vi.spyOn(node, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 113 + position - region.scrollTop, 500, 32));
  const stop = scrollToOutlineHeading(node);
  return { node, region, stop, move: (next: number) => { position = next; resize(); } };
}

it("aligns to the document inset again when measured blocks replace estimated heights", () => {
  const { region, node, move, stop } = mountScroller();
  vi.advanceTimersByTime(100);
  expect(region.scrollTop).toBe(39976);
  move(68000);
  vi.advanceTimersByTime(100);
  expect(node.getBoundingClientRect().top).toBe(113 + 24);
  move(99900);
  vi.advanceTimersByTime(100);
  expect(region.scrollTop).toBe(99200);
  stop();
});

it.each(["wheel", "pointerdown", "touchstart", "keydown"])("releases the viewport on %s", type => {
  const { region, node, move } = mountScroller();
  vi.advanceTimersByTime(20);
  node.dispatchEvent(new Event(type, { bubbles: true }));
  region.scrollTop = 39500;
  move(69000);
  vi.advanceTimersByTime(200);
  expect(region.scrollTop).toBe(39500);
});

it("loads once and only navigates to the last requested heading", async () => {
  const store = new EditorOutlineStore();
  store.setRemote(["First", "Second"].map((text, root_index) => ({ text, id: text, level: 2, root_index })), 0);
  let finish!: () => void;
  const load = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const { container } = render(
    <EditorLayout outlineStore={store} loadOutlineContent={load}><div className="ProseMirror" /></EditorLayout>,
  );
  const jumps: string[] = [];
  container.querySelector(".ProseMirror")!.addEventListener(NAVIGATE_OUTLINE_EVENT, event => jumps.push((event as CustomEvent<string>).detail));
  fireEvent.click(screen.getByRole("button", { name: "文档大纲" }));
  fireEvent.click(screen.getByRole("button", { name: "First" }));
  fireEvent.click(screen.getByRole("button", { name: "文档大纲" }));
  fireEvent.click(screen.getByRole("button", { name: "Second" }));
  expect(load).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  expect(jumps).toEqual(["Second"]);
});

it("only reserves a column after pinning, not when hovering the stripes", () => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1100);
  const store = new EditorOutlineStore();
  store.setRemote([{ id: "a", level: 1, text: "章节", root_index: 0 }], 0);
  const { container } = render(<EditorLayout outlineStore={store}><article>文档正文</article></EditorLayout>);
  const rail = container.querySelector(".editor-outline-rail")!;
  const stripes = screen.getByRole("button", { name: "文档大纲" });
  const article = screen.getByText("文档正文");
  const width = () => (rail as HTMLElement).style.width;
  const outline = () => screen.queryByRole("complementary", { name: "文档大纲" });
  expect(width()).toBe("0px");
  fireEvent.pointerOver(rail, { pointerType: "mouse" });
  expect(outline()).toBeNull();
  fireEvent.pointerOver(stripes, { pointerType: "mouse" });
  expect(outline()).toHaveClass("absolute", "shadow-lg");
  expect(width()).toBe("0px");
  fireEvent.pointerOut(rail, { pointerType: "mouse", relatedTarget: article });
  expect(outline()).toBeNull();
  fireEvent.pointerOver(stripes, { pointerType: "mouse" });
  fireEvent.click(screen.getByRole("button", { name: "固定大纲" }));
  fireEvent.pointerOut(rail, { pointerType: "mouse", relatedTarget: article });
  expect(outline()).toBeVisible();
  expect(outline()).not.toHaveClass("absolute");
  expect(width()).toBe("224px");
  fireEvent.click(screen.getByRole("button", { name: "取消固定大纲" }));
  expect(outline()).toBeNull();
  expect(width()).toBe("0px");
});
