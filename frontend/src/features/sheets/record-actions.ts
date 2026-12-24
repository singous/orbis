import { newUUID } from "../../shared/ids";
import { cellText, KINDS, MAX_BATCH, parseCell, type Field, type Patch, type Row } from "./model";
import { decodeCells, encodeCells } from "./clipboard";
import type { CellRange } from "./cell-range";

// Keep the displayed date when it round-trips. Include a zone and the
// actual time only when the display format would truncate a stored instant.
function clipboardText(field: Field, value: Row["values"][string]) {
  const text = cellText(field, value);
  if (field.kind === "datetime" && typeof value === "number" && parseCell(field, text) !== value)
    return new Date(value + 8 * 3600000).toISOString().replace("Z", "+08:00");
  return text;
}

export function copyRecordCells(rows: Row[], fields: Field[], range?: CellRange): string {
  const first = range?.top ?? 0, left = range?.left ?? 0;
  const columns = fields.slice(left, range ? range.right + 1 : undefined);
  return encodeCells(rows.slice(first, range ? range.bottom + 1 : undefined).map((row, r) =>
    columns.map((field, c) => !range || range.has(first + r, left + c)
      ? clipboardText(field, row.values[field.id]) : "")));
}

export function pasteRecordCells(text: string, rows: Row[], fields: Field[], range?: CellRange): Patch[] {
  const data = decodeCells(text);
  const selection = range && range.count > 1 ? range : undefined;
  const top = range?.top ?? 0, left = range?.left ?? 0;
  const height = selection ? selection.bottom - top + 1 : data.length;
  const width = selection ? selection.right - left + 1 : 0;
  const single = data.length === 1 && data[0].length === 1;
  if (selection && !single && (data.length !== height || data.some(line => line.length !== width)))
    throw new Error("粘贴范围与选区不一致，请选择相同大小的区域或一个起始单元格");
  const patches: Patch[] = [];
  for (let r = 0; r < height; r++) {
    const line = data[single ? 0 : r];
    const row = rows[top + r];
    const values: Row["values"] = {};
    for (let c = 0; c < (width || line.length); c++) {
      if (selection && !selection.has(top + r, left + c)) continue;
      const field = fields[left + c];
      if (!field) throw new Error("粘贴内容超出字段范围");
      values[field.id] = parseCell(field, line[single ? 0 : c]);
    }
    if (Object.keys(values).length)
      patches.push({ id: row?.id ?? newUUID(), version: row?.version ?? 0, values });
  }
  if (patches.length > MAX_BATCH) throw new Error(`每次最多粘贴 ${MAX_BATCH} 行`);
  return patches;
}
export function duplicateRecord(row: Row, fields: Field[], relative: boolean): Patch {
  return { id: newUUID(), version: 0, ...(relative ? { after_id: row.id } : {}),
    values: Object.fromEntries(fields.filter(field => !KINDS[field.kind].system).map(field => [field.id, structuredClone(row.values[field.id] ?? null)])) };
}
