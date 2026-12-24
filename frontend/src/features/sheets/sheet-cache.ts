import { replaceEqualDeep, type InfiniteData, type QueryClient, type QueryKey } from "@tanstack/react-query";
import type { ChangeReceipt, OrderAnchor, RecordPage } from "./api";
import { groupKeys } from "./grouping";
import type { Changes, Row, Sheet, View } from "./model";

export type PageParam = { cursor: string; offset: number; anchor?: OrderAnchor };
export type GridPage = RecordPage & { before?: OrderAnchor; after?: OrderAnchor };
export type GridPages = InfiniteData<GridPage, PageParam>;
export type Scope = readonly ["sheets", string | null | undefined, string];

export function queryVersion(sheet: Sheet | undefined, view: View | undefined) {
  return JSON.stringify([sheet?.schema_version, view?.sorts, view?.filters, view?.group_field_id, view?.highlight_duplicates]);
}

// A read started before a write may finish after its receipt. Keep the newer
// row but take membership and boundaries from the page that was requested.
function keepNewer(previous: Map<string, Row>, page: RecordPage): RecordPage {
  return { ...page, items: page.items.map(row => {
    const before = previous.get(row.id);
    return before && before.version > row.version ? before : row;
  }) };
}

export function shareGrid(oldData: unknown, newData: unknown) {
  const old = oldData as GridPages | undefined;
  const next = newData as GridPages;
  if (!old) return next;
  const byId = new Map(old.pages.flatMap(page => page.items.map(row => [row.id, row] as const)));
  return replaceEqualDeep(old, { ...next, pages: next.pages.map(page => keepNewer(byId, page)) });
}

export function shareColumn(oldData: unknown, newData: unknown) {
  const old = oldData as RecordPage | undefined;
  const next = newData as RecordPage;
  if (!old) return next;
  return replaceEqualDeep(old, keepNewer(new Map(old.items.map(row => [row.id, row])), next));
}

export function refreshData(client: QueryClient, scope: Scope) {
  return client.invalidateQueries({
    queryKey: scope, predicate: ({ queryKey }) => ["board", "records", "stats", "detail"].includes(String(queryKey[3])),
  });
}

// Hiding and moving columns can use the existing projection. Revealing
// an absent field needs new payloads, but leaves the current window intact.
export function refreshExpandedViews(client: QueryClient, scope: Scope, before: Sheet, after: Sheet) {
  for (const view of after.definition.views) {
    const old = before.definition.views.find(v => v.id === view.id);
    if (!old || queryVersion(before, old) !== queryVersion(after, view)) continue;
    if (!view.field_ids.some(id => !old.field_ids.includes(id))) continue;
    void client.invalidateQueries({
      queryKey: [...scope, view.kind === "grid" ? "records" : "board", view.id],
    });
  }
}

function requiresRead(key: QueryKey, view: View, fields: Set<string>, membership: boolean,
  affectedGroups: Set<string> | undefined) {
  const board = key[3] === "board";
  const search = key[7];
  if (board && affectedGroups && !affectedGroups.has(String(key[8]))) return false;
  if (membership || search || fields.has(view.group_field_id) || view.filters.some(f => fields.has(f.field_id))) return true;
  if (key[3] === "stats") return false;
  return view.sorts.some(s => fields.has(s.field_id)) || view.highlight_duplicates.some(id => fields.has(id));
}

// An acknowledged move entirely inside the cached manual window changes
// no membership. Keep every page and its scroll coordinates, replacing the
// now-expired cursors with ID anchors at the new boundaries.
function moveWindow(current: GridPages, request: Changes, receipt: ChangeReceipt): GridPages | undefined {
  if (request.records.length !== 1 || receipt.records.length !== 1 || current.pages.some(page => !page.items.length)) return;
  const [patch] = request.records;
  const anchorID = patch.before_id || patch.after_id;
  if (!anchorID || !patch.version || patch.values) return;
  const all = current.pages.flatMap(page => page.items);
  const source = all.findIndex(row => row.id === patch.id);
  if (source < 0 || all[source].version !== patch.version) return;
  all.splice(source, 1);
  const anchor = all.findIndex(row => row.id === anchorID);
  if (anchor < 0) return;
  all.splice(anchor + Number(!!patch.after_id), 0, receipt.records[0]);
  const revision = receipt.order_revision;
  const pageParams: PageParam[] = [];
  let start = 0;
  const pages = current.pages.map((page, i): GridPage => {
    const items = all.slice(start, start + page.items.length);
    start += items.length;
    const offset = current.pageParams[i].offset;
    const first = items[0].id;
    pageParams.push(offset ? { offset, cursor: "", anchor: { revision, side: "at", id: first } } : { offset, cursor: "" });
    const before = !!(page.before || page.previous_cursor);
    const after = !!(page.after || page.next_cursor);
    return { ...page, items, next_cursor: "", previous_cursor: "",
      before: before ? { revision, side: "before", id: first } : undefined,
      after: after ? { revision, side: "after", id: items[items.length - 1].id } : undefined,
    };
  });
  return { pages, pageParams };
}

export function applyReceipt(client: QueryClient, scope: Scope, request: Changes, receipt: ChangeReceipt) {
  const sheet = client.getQueryData<Sheet>([...scope, "meta"]);
  if (!sheet) return;
  const saved = new Map(receipt.records.map(row => [row.id, row]));
  const deleted = new Set(receipt.deleted);
  const fields = new Set(request.records.flatMap(row => Object.keys(row.values ?? {})));
  for (const field of sheet.definition.fields) {
    if (field.kind === "updated_at" || field.kind === "updated_by") fields.add(field.id);
  }
  const membership = request.records.some(row => row.version === 0 || row.delete);
  const reordered = receipt.order_revision > (sheet.order_revision ?? 0);

  function patchPage(page: RecordPage) {
    let changed = false;
    const items: Row[] = [];
    for (const row of page.items) {
      const updated = saved.get(row.id);
      if (deleted.has(row.id)) { changed = true; continue; }
      if (updated && updated.version > row.version) {
        changed = true;
        items.push(updated);
      } else items.push(row);
    }
    return changed ? { ...page, items } : page;
  }

  // Identify source and destination lanes before patching the cached cards.
  const queries = client.getQueryCache().findAll({ queryKey: scope });
  const affected = new Map<string, Set<string>>();
  for (const view of sheet.definition.views) {
    if (view.kind !== "kanban" || !fields.has(view.group_field_id) || membership) continue;
    const groups = new Set(receipt.records.flatMap(row => groupKeys(row.values[view.group_field_id])));
    const found = new Set<string>();
    for (const { queryKey, state } of queries) {
      if (queryKey[3] !== "board" || queryKey[4] !== view.id) continue;
      for (const row of (state.data as RecordPage | undefined)?.items ?? []) {
        if (saved.has(row.id)) {
          found.add(row.id);
          groups.add(String(queryKey[8]));
          for (const key of groupKeys(row.values[view.group_field_id])) groups.add(key);
        }
      }
    }
    if (found.size === saved.size) affected.set(view.id, groups);
  }

  for (const { queryKey: key, state } of queries) {
    if (key[3] === "detail") {
      const newer = saved.get(String(key[4]));
      if (newer && newer.version > ((state.data as Row | undefined)?.version ?? 0))
        client.setQueryData(key, newer);
      if (deleted.has(String(key[4]))) client.removeQueries({ queryKey: key, exact: true });
      continue;
    }
    if (!["records", "board", "stats"].includes(String(key[3]))) continue;
    const view = sheet.definition.views.find(v => v.id === key[4]);
    if (key[6] !== (sheet.order_revision ?? 0)) continue;
    if (!view || key[5] !== queryVersion(sheet, view)) {
      // A previously used sort/filter can become active again.
      void client.invalidateQueries({ queryKey: key, exact: true, refetchType: "none" });
      continue;
    }
    if (key[3] === "records" && state.data) {
      const current = state.data as GridPages;
      if (reordered && key[6] === receipt.order_revision - 1 && !key[7] &&
          !view.group_field_id && !view.sorts.length && !view.filters.length &&
          !view.highlight_duplicates.length && !state.isInvalidated) {
        const moved = moveWindow(current, request, receipt);
        if (moved) client.setQueryData([...key.slice(0, 6), receipt.order_revision, ""], moved);
      }
      const pages = current.pages.map(patchPage);
      if (pages.some((page, i) => page !== current.pages[i]))
        client.setQueryData(key, { ...current, pages });
    } else if (key[3] === "board" && state.data) {
      const next = patchPage(state.data as RecordPage);
      if (next !== state.data) client.setQueryData(key, next);
    }
    // Old order cursors are unusable. A new order key will start a fresh window.
    if (!reordered && requiresRead(key, view, fields, membership, affected.get(view.id)))
      void client.invalidateQueries({ queryKey: key, exact: true });
  }
  if (reordered) {
    client.setQueryData([...scope, "meta"], { ...sheet, order_revision: receipt.order_revision });
  }
}
