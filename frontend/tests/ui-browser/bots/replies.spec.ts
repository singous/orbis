import { expect, test } from "@playwright/test";
import { installSession, pagination, user, workspace } from "../fixtures/session";

const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const profile = { id: id(3), avatar: "tide", name: "小满", role: "研究员", instructions: "核对来源", is_primary: true,
  is_archived: false, created_at_ms: 1, updated_at_ms: 2, version: 1 };
const target = { id: id(5), name: "仅供测试的空间模型", revision: "connection-1/model-3" };

for (const scenario of ["success", "revoked", "lost-response"] as const) test(`explicit reply with controlled model fixture, ${scenario}`, async ({ page }) => {
  const revoked = scenario === "revoked";
  await installSession(page);
  let generated = false;
  let reads = 0;
  const requests: Record<string, unknown>[] = [];
  const receipts: string[] = [];
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    const task = { id: id(4), title: "查阅评审结论", bot_id: profile.id, status: "draft", version: generated ? 2 : 1, created_at_ms: 2, updated_at_ms: 3 };
    const brief = { task, role: profile.role, instructions: profile.instructions, messages: [{ position: 1, body: task.title, created_at_ms: 2 }], unavailable_sources: 0 };
    let data: unknown = {};
    let status = 200;
    if (path.endsWith("/me")) data = user;
    else if (path.endsWith("/workspaces")) data = { items: [workspace], pagination };
    else if (path.endsWith("/bots")) data = { items: [profile], pagination: { ...pagination, total: 1 } };
    else if (path.endsWith("/tasks")) data = { items: [task], pagination: { ...pagination, total: 1 } };
    else if (path.endsWith("/context")) data = { ...brief, materials: [], target, unavailable_sources: revoked ? 1 : 0 };
    else if (path.includes("/bot-operations/")) {
      receipts.push(path.slice(path.lastIndexOf("/") + 1));
      data = { bot_id: profile.id, task_id: task.id, version: 2 };
    } else if (path.endsWith("/runs")) {
      requests.push(route.request().postDataJSON());
      generated = true;
      if (scenario === "lost-response") return route.abort("failed");
      data = { bot_id: profile.id, task_id: task.id, version: 2 };
      status = 202;
    } else if (path.endsWith(task.id)) {
      const running = generated && reads++ === 0;
      data = { ...brief, sources: revoked ? [{ id: id(7), title: "历史文档", version: 2, changed: false }] : [], runs: revoked ? [{
        id: id(6), task_version: 1, model_name: target.name, status: "succeeded",
        reply: "从历史文档提取的旧结果", hidden: false, failure: "", queued_at_ms: 3, finished_at_ms: 4,
      }] : generated ? [{
        id: id(6), task_version: 2, model_name: target.name, status: running ? "running" : "succeeded",
        reply: running ? "" : "这是仅供测试的结果", hidden: false, failure: "", queued_at_ms: 3, finished_at_ms: running ? null : 4,
      }] : [] };
    }
    return route.fulfill({ status, json: { code: status === 202 ? "ACCEPTED" : "OK", message: "", request_id: "bot-test", data } });
  });
  await page.goto(`/bots/${id(3)}?task=${id(4)}`);
  if (revoked) await expect(page.getByText("从历史文档提取的旧结果")).toBeVisible();
  await page.getByRole("button", { name: "查看简报" }).click();
  const run = page.getByRole("button", { name: "生成一次回复" });
  await expect(run).toBeVisible();
  expect(requests).toHaveLength(0);
  if (revoked) {
    await expect(run).toBeDisabled();
    await expect(page.getByRole("dialog")).toContainText("请先核对");
    await page.keyboard.press("Escape");
    await expect(page.getByText("从历史文档提取的旧结果")).toHaveCount(0);
    await expect(page.getByText("关联资料已发生变化，原回复已隐藏。")).toBeVisible();
    await expect(page.getByText("历史文档")).toHaveCount(0);
    return;
  }
  await expect(page.getByRole("dialog")).toContainText(target.name);
  await run.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "执行记录" })).toContainText("正在生成");
  await expect(page.getByRole("region", { name: "执行记录" })).toContainText("这是仅供测试的结果");
  expect(receipts).toEqual(scenario === "lost-response" ? [requests[0].operation_id] : []);
  expect(requests).toEqual([{ model_id: target.id, model_revision: target.revision, expected_version: 1, operation_id: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
});

test("the roster follows a background run without reading another task's answer", async ({ page }) => {
  await installSession(page);
  const task = { id: id(4), title: "核对评审结论", bot_id: profile.id, status: "draft", version: 2, created_at_ms: 2, updated_at_ms: 3 };
  let reads = 0;
  const unexpected: string[] = [];
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = {};
    if (path.endsWith("/me")) data = user;
    else if (path.endsWith("/workspaces")) data = { items: [workspace], pagination };
    else if (path.endsWith("/bots")) data = { items: [profile], pagination: { ...pagination, total: 1 } };
    else if (path.endsWith("/tasks")) data = {
      items: [{ ...task, run_status: ++reads === 1 ? "running" : "succeeded" }], pagination: { ...pagination, total: 1 },
    };
    else if (path.includes("/tasks/")) unexpected.push(path);
    return route.fulfill({ json: { code: "OK", message: "", request_id: "background", data } });
  });
  await page.goto(`/bots/${profile.id}`);
  const list = page.getByRole("region", { name: "任务历史" });
  await expect(list.getByRole("link", { name: /核对评审结论.*正在生成/ })).toBeVisible();
  await expect(list.getByRole("link", { name: /核对评审结论.*已回复/ })).toBeVisible({ timeout: 8000 });
  expect(unexpected).toEqual([]);
});
