import type { GridPoint as Point } from "./grid-navigation";

// Keep a drag as two endpoints. Only explicit additive selections need a
// sparse set, so extending a large rectangle doesn't allocate every cell.
export function cellRange(start: Point | null, end: Point | null, extra: Point[]) {
  if (!start || !end) return null;
  const first = Math.min(start.row, end.row), last = Math.max(start.row, end.row);
  const left = Math.min(start.col, end.col), right = Math.max(start.col, end.col);
  const inside = (r: number, c: number) => r >= first && r <= last && c >= left && c <= right;
  const pinned = new Map<number, Set<number>>();
  let count = (last - first + 1) * (right - left + 1);
  let top = first, bottom = last, minCol = left, maxCol = right;
  for (const { row, col } of extra) {
    if (inside(row, col)) continue;
    const columns = pinned.get(row) ?? new Set<number>();
    if (columns.has(col)) continue;
    columns.add(col);
    pinned.set(row, columns);
    count++;
    top = Math.min(top, row);
    bottom = Math.max(bottom, row);
    minCol = Math.min(minCol, col);
    maxCol = Math.max(maxCol, col);
  }
  const has = (r: number, c: number) => inside(r, c) || !!pinned.get(r)?.has(c);
  function points() {
    const result: Point[] = [];
    for (let row = top; row <= bottom; row++) {
      for (let col = minCol; col <= maxCol; col++) if (has(row, col)) result.push({ row, col });
    }
    return result;
  }
  return { top, bottom, left: minCol, right: maxCol, count, has, points };
}

export type CellRange = NonNullable<ReturnType<typeof cellRange>>;
