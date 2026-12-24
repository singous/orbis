import { expect, it } from "vitest";
import { copyRecordCells, duplicateRecord, pasteRecordCells } from "./record-actions";
import { newField, type Row } from "./model";
const text = newField("text");
const system = newField("created_at");
const row = { id: "row", version: 3, values: { [text.id]: "A\tB\nC", [system.id]: 1000 } } as Row;
it("round-trips quoted cell text and preserves observed row versions", () => {
  const copied = copyRecordCells([row], [text]);
  expect(pasteRecordCells(copied, [row], [text])).toEqual([{ id: row.id, version: 3, values: { [text.id]: row.values[text.id] } }]);
});
it("validates the entire paste before creating any writes", () => {
  expect(() => pasteRecordCells("one\ttwo", [row], [text])).toThrow("字段范围");
  expect(() => pasteRecordCells("A", [row], [system])).toThrow();
  expect(() => pasteRecordCells(Array(201).fill("A").join("\n"), [], [text])).toThrow("200");
});
it("duplicates only editable values and retains relative placement intent", () => {
  const copy = duplicateRecord(row, [text, system], true);
  expect(copy.id).not.toBe(row.id);
  expect(copy).toMatchObject({ version: 0, after_id: row.id, values: { [text.id]: row.values[text.id] } });
  expect(copy.values).not.toHaveProperty(system.id);
  expect(duplicateRecord(row, [text], false)).not.toHaveProperty("after_id");
});

const person = {
  ...newField("person"), id: "owner", name: "开发人员",
  options: [
    { id: "u1", label: "小鱼", email: "fish@example.test", color: "gray" },
    { id: "u2", label: "同名", email: "a@example.test", color: "gray" },
    { id: "u3", label: "同名", email: "b@example.test", color: "gray" },
  ],
};

it("round-trips members without guessing ambiguous display names or dropping trailing empty rows", () => {
  const values = [["u1", "u3"], ["u2"], null];
  const rows = values.map((owner, i) => ({ ...row, id: String(i), values: { owner } }));
  const text = copyRecordCells(rows, [person]);
  expect(text).toContain("小鱼、b@example.test");
  expect(text).not.toContain("u1");
  expect(pasteRecordCells(text, rows, [person]).map(patch => patch.values?.owner)).toEqual(values);
  expect(pasteRecordCells(" 小鱼，u1；A@EXAMPLE.TEST", [row], [person])[0].values).toEqual({ owner: ["u1", "u2"] });
  expect(() => pasteRecordCells("小鱼\n同名", rows, [person])).toThrow("同名");
  expect(() => pasteRecordCells("非成员", rows, [person])).toThrow("工作空间成员");
  expect(() => pasteRecordCells("u1", rows, [{ ...person, options: [] }])).toThrow("未找到");
  expect(() => pasteRecordCells("u1", rows, [newField("image")])).toThrow("附件");
});

it("preserves a hidden time, date-only slashes, newlines and person IDs in a mixed rectangle", () => {
  const date = { ...newField("datetime"), id: "date", date_format: "YYYY/MM/DD" };
  const fields = [person, date, { ...text, id: "notes" }];
  const source = [0, 1].map(i => ({ ...row, id: "src" + i, values: {
    owner: ["u1"], date: i ? Date.parse("2026-12-27T00:00:00.361Z") : Date.parse("2026-12-26T16:00:00Z"),
    notes: 'Test "quotes"\n\tline',
  } }));
  const target = [0, 1].map(i => ({ ...row, id: "dest" + i, version: i + 3 }));
  const result = pasteRecordCells(copyRecordCells(source, fields), target, fields);
  expect(result).toEqual(target.map((r, i) => ({ id: r.id, version: r.version, values: source[i].values })));
});
