import { expect, type Page } from "@playwright/test";
import { documentId } from "./document-editor";
import { installSheetRouteFixture, sheetRoutePath } from "./sheet-route";
import { initialSheet, initialView, records } from "./sheet-workspace";
import { now } from "./home";

const progress = [
  { id: "todo", label: "待开始", color: "pink" },
  { id: "doing", label: "进行中", color: "amber" },
  { id: "done", label: "已完成", color: "green" },
];
export const priority = [
  { id: "high", label: "重要紧急", color: "pink" },
  { id: "middle", label: "重要不紧急", color: "amber" },
  { id: "low", label: "常规任务", color: "blue" },
];
const people = ["陈雨", "林夏", "周宁", "方舟"].map((display_name, i) => ({
  display_name, user_id: "00000000-0000-4000-8000-00000000003" + i, email: `member${i}@example.com`,
  workspace_id: initialSheet.workspace_id, role: "editor", version: 1, created_at_ms: now, updated_at_ms: now,
}));
const fields = [
  { id: "name", name: "任务描述", kind: "text" },
  { id: "summary", name: "任务进展", kind: "text" },
  { id: "owner", name: "执行人", kind: "person" },
  { id: "status", name: "进度", kind: "select", options: progress },
  { id: "due", name: "预计完成日期", kind: "datetime", date_format: "YYYY/MM/DD" },
  { id: "priority", name: "优先级", kind: "select", options: priority },
].map(field => ({ default: null, options: [], ...field }));
export const grid = { ...initialView, name: "任务管理表", field_ids: fields.map(f => f.id),
  widths: { name: 212, summary: 206, owner: 140, status: 112, due: 152, priority: 140 },
  filters: [], sorts: [], group_field_id: "priority", row_height: 32 };
export const board = { ...grid, id: "board", name: "进度看板", kind: "kanban", group_field_id: "status",
  field_ids: ["name", "due", "owner", "priority", "summary", "status"] };
export const exampleRows = [
  ["完成年度财务报告", "已完成各部门数据汇总，正在核对年度支出。", "high", "doing"],
  ["组织年度员工大会", "已确认会场与参会名单。", "high", "done"],
  ["优化供应链管理", "待确认供应商交付周期和备选方案。", "high", "todo"],
  ["制定数据安全策略", "正在梳理权限分级和审计规则。", "middle", "doing"],
  ["开展员工满意度调查", "问卷已发放，汇总反馈后安排访谈。", "middle", "doing"],
  ["规划产品春季发布", "准备新品演示和渠道资料。", "low", "todo"],
  ["更新新员工手册", "已完成校对和发布。", "low", "done"],
  ["整理客户访谈纪要", "归纳反馈，并为下一次评审准备客户需求清单。", "low", "doing"],
].map(([name, summary, priority, status], i) => ({
  ...records[0], id: "record-" + i, position: i,
  values: { name, summary, priority, status, owner: [people[i % people.length].user_id], due: now + (i + 2) * 86400000 },
}));

export async function openGroupedSheet(page: Page, views = [grid, board], source = exampleRows) {
  await installSheetRouteFixture(page);
  const writes: Array<Record<string, unknown>> = [];
  const sheet = { ...initialSheet, id: documentId, title: "任务管理", updated_at_ms: now, definition: { fields, views } };
  await page.route("**/api/v1/workspaces/*/members?**", route => route.fulfill({ json: {
    code: "OK", message: "", request_id: "sheet-people", data: { items: people, pagination: { page: 1, page_size: 100, total: people.length } },
  } }));
  await page.route("**/api/v1/workspaces/*/sheets/**", async route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    const group = searchParams.get("group");
    const kanban = searchParams.get("view") === board.id;
    const rows = source.filter(row => row.values.name.includes(searchParams.get("search") || ""));
    let data: unknown;
    if (request.method() === "PUT") {
      const body = request.postDataJSON();
      writes.push(body);
      sheet.definition = body.definition;
      sheet.version++;
      data = sheet;
    } else if (pathname.endsWith("/changes")) {
      writes.push(request.postDataJSON());
      data = { records: [], deleted: [], data_revision: writes.length + 1, order_revision: 0 };
    } else if (pathname.endsWith("/stats")) {
      const options = kanban ? progress : priority;
      data = { total: rows.length, groups: options.map(option => ({
        value: option.id, count: rows.filter(row => row.values[kanban ? "status" : "priority"] === option.id).length,
      })) };
    } else if (pathname.endsWith("/records")) {
      data = { items: group === null ? rows : rows.filter(row => row.values.status === group), previous_cursor: "", next_cursor: "", schema_version: 1, duplicate_ids: {} };
    } else if (pathname.endsWith("/" + sheet.id)) data = sheet;
    else return route.fallback();
    await route.fulfill({ json: { code: "OK", message: "", request_id: "sheet-layout", data } });
  });
  await page.goto(sheetRoutePath);
  await expect(page.locator(".sheet-group-heading").first()).toBeVisible();
  await expect(page.locator(".sheet-person-name").first()).toHaveText("陈雨");
  return writes;
}
