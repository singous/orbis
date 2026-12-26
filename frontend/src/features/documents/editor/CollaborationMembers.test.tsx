import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { CollaborationMembers } from "./CollaborationMembers";
import type { DocumentPresence } from "./collaboration-provider";

const members: DocumentPresence[] = ["林文", "周青", "小池", "唐林", "顾一"].map((user_name, index) => ({
  user_name, user_id: String(index), session_id: String(index), block_id: null, editing: false,
}));

function show(list: DocumentPresence[]) {
  const client = new QueryClient();
  return render(<QueryClientProvider client={client}><CollaborationMembers members={list} userId="0" /></QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("groups users rather than sessions and keeps editing and follow controls in the full list", async () => {
  const user = userEvent.setup();
  show([...members, { ...members[1], session_id: "extra", block_id: "block", editing: true }]);
  const trigger = screen.getByRole("button", { name: "查看在线协作者" });
  expect(trigger).toHaveAccessibleDescription("5 人在线");
  expect(trigger.querySelectorAll('[data-slot="avatar-group"] [data-slot="avatar"]')).toHaveLength(3);
  expect(within(trigger).getByText("+2")).toBeVisible();
  await user.click(trigger);
  const panel = within(await screen.findByRole("dialog", { name: "在线协作者" }));
  expect(panel.getByText("正在编辑")).toBeVisible();
  expect(panel.getByText("顾一")).toBeVisible();
  await user.click(panel.getByRole("button", { name: "跟随" }));
  await user.click(panel.getByRole("button", { name: "停止跟随" }));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
});

it("limits the narrow trigger to one avatar and an accurate overflow count", () => {
  const original = window.matchMedia;
  vi.stubGlobal("matchMedia", (query: string) => ({ ...original(query), matches: query === "(max-width: 480px)" }));
  show(members);
  const trigger = screen.getByRole("button", { name: "查看在线协作者" });
  expect(trigger.querySelectorAll('[data-slot="avatar"]')).toHaveLength(1);
  expect(within(trigger).getByText("+4")).toBeVisible();
});

it("does not render an empty presence trigger", () => {
  show([]);
  expect(screen.queryByRole("button", { name: "查看在线协作者" })).toBeNull();
});
