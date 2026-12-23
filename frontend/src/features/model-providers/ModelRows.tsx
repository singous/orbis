import { Badge } from "@orbis/ui/badge";
import { Button } from "@orbis/ui/button";
import { Pencil, Trash2 } from "../../shared/ui/icons";
import { kinds, type Model, type Connection, type Inventory } from "./api";
import { modelIcons } from "./controls";

type RowActions = {
  probe: (model: Model, detect: boolean) => void;
  edit: (model: Model) => void;
  remove: (model: Model) => void;
  switchModel: (model: Model) => void;
};
export function ModelRows({
  visible,
  conn,
  defaults,
  protocol,
  busy,
  actions,
}: {
  visible: Model[];
  conn: Connection;
  defaults: Inventory["defaults"];
  protocol: (id: string) => string;
  busy: boolean;
  actions?: RowActions;
}) {
  return (
    <ul className="mt-2 divide-y">
      {visible.map((m) => {
        const caps = { ...m.baseline, ...m.overrides };
        const Icon = modelIcons[m.kind],
          isDefault = defaults.some((d) => d.model_id === m.id);
        return (
          <li key={m.id} className="flex min-w-0 flex-wrap items-center gap-3 py-4">
            <Icon size={19} className="text-muted-foreground" />
            <div className="min-w-36 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate font-medium" title={m.remote_id}>
                  {m.name}
                </span>
                {isDefault && <Badge variant="info">默认</Badge>}
                {(!m.enabled || !conn.enabled) && <Badge variant="secondary">已停用</Badge>}
              </div>
              <p className="mt-1 truncate text-xs text-muted-foreground">
                {m.name !== m.remote_id ? m.remote_id + " · " : ""}
                {kinds[m.kind]} · {protocol(m.protocol || conn.protocol)}
                {caps.context_window ? " · " + caps.context_window.toLocaleString() + " 上下文" : null}
                {caps.dimensions ? " · " + caps.dimensions + " 维" : null}
              </p>
            </div>
            {actions && (
              <div className="flex flex-wrap items-center gap-1 max-[520px]:ml-auto">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!m.enabled || !conn.enabled || busy}
                  onClick={() => actions.probe(m, false)}
                >
                  测试
                </Button>
                {m.kind === "llm" && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!m.enabled || !conn.enabled || busy}
                    onClick={() => actions.probe(m, true)}
                  >
                    检测能力
                  </Button>
                )}
                <Button
                  variant={m.enabled ? "ghost" : "secondary"}
                  size="sm"
                  disabled={busy}
                  aria-label={(m.enabled ? "停用" : "启用") + m.name}
                  onClick={() => actions.switchModel(m)}
                >
                  {m.enabled ? "停用" : "启用"}
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={"编辑" + m.name}
                  onClick={() => actions.edit(m)}
                  disabled={busy}
                >
                  <Pencil />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={"删除" + m.name}
                  onClick={() => actions.remove(m)}
                  disabled={busy}
                >
                  <Trash2 />
                </Button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
