import type { Summary } from "./api";
export function aggregate(rows: Summary[]) {
  const sum = (key: "input_tokens" | "output_tokens" | "cached_tokens" | "audio_ms" | "first_ms") =>
    rows.reduce<number | null>((acc, row) => (row[key] === null ? acc : (acc ?? 0) + row[key]), null);
  const total = (key: "calls" | "success" | "cancelled" | "duration_ms" | "missing" | "first_count") =>
    rows.reduce((a, row) => a + row[key], 0);
  const input = sum("input_tokens"),
    output = sum("output_tokens");
  return {
    calls: total("calls"),
    success: total("success"),
    cancelled: total("cancelled"),
    missing: total("missing"),
    duration: total("duration_ms"),
    first: sum("first_ms"),
    firstCount: total("first_count"),
    input,
    output,
    cached: sum("cached_tokens"),
    audio: sum("audio_ms"),
    tokens: input === null && output === null ? null : (input ?? 0) + (output ?? 0),
  };
}

export function bucket(rows: Summary[], key: keyof Summary) {
  const result = new Map<string, Summary[]>();
  for (const row of rows) {
    const id = String(row[key]);
    const list = result.get(id);
    if (list) list.push(row);
    else result.set(id, [row]);
  }
  return result;
}
