import type { Kind } from "./model";

// 选择器里的键入用于搜索，不能把首个按键当成字段值写进草稿。
export function cellEditorKind(kind: Kind) {
  switch (kind) {
    case "text": case "url": case "phone": case "email": return "text";
    case "number": return "number";
    case "select": case "multi_select": case "person": return "choice";
    case "image": case "attachment": return "file";
    case "datetime": case "progress": case "rating": case "checkbox": return kind;
    case "created_by": case "created_at": case "updated_by": case "updated_at": return "readonly";
  }
}
