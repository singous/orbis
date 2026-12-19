import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "@orbis/ui/dialog";

import { useState } from "react";
import { Button } from "@orbis/ui/button";
import { FlaskConical } from "../../shared/ui/icons";
import { newUUID } from "../../shared/ids";
import { Drawer, Picker } from "./controls";
import { kinds, features, type Kind, type Feature, type Inventory, type Connection, type Model } from "./api";
type Common = { busy: boolean; error: string; close: () => void };
const types = Object.keys(kinds) as Kind[];
export function Defaults({
  busy,
  error,
  close,
  inventory,
  saveDefault,
}: Common & { inventory: Inventory; saveDefault: (kind: Kind, id: string) => void }) {
  const { models, connections, defaults } = inventory;
  return (
    <Drawer title="默认模型" description="对当前工作空间生效，选择后自动保存。" close={close}>
      <div className="grid gap-5">
        {types.map((kind) => {
          const id = defaults.find((d) => d.kind === kind)?.model_id;
          const options = models.filter(
            (m) => m.kind === kind && m.enabled && connections.some((c) => c.id === m.connection_id && c.enabled),
          );
          const unavailable = id && !options.some((m) => m.id === id);
          return (
            <div key={kind} className="grid gap-2">
              <h3 className="font-medium">{kinds[kind]}</h3>
              <Picker
                label={kinds[kind]}
                disabled={busy}
                value={id ?? "_none"}
                items={[
                  { value: "_none", label: "未设置" },
                  ...(unavailable ? [{ value: id, label: "已停用 · 请重新选择" }] : []),
                  ...options.map((m) => ({
                    value: m.id,
                    label: m.name + " · " + connections.find((c) => c.id === m.connection_id)?.name,
                  })),
                ]}
                onChange={(v) => saveDefault(kind, v === "_none" ? "" : v)}
              />
            </div>
          );
        })}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
    </Drawer>
  );
}
export function Disable({
  busy,
  error,
  close,
  panel,
  toggleModel,
}: Common & { panel: { value: Model }; toggleModel: (model: Model) => void }) {
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>停用默认模型？</DialogTitle>
          <DialogDescription>
            「{panel.value.name}」是空间默认{kinds[panel.value.kind]}
            。停用后，依赖它的请求将暂停，直到重新启用或更换默认模型。
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close}>
            取消
          </Button>
          <Button variant="destructive" disabled={busy} onClick={() => void toggleModel(panel.value)}>
            确认停用
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function Remove({
  busy,
  error,
  close,
  panel,
  inventory,
  remove,
}: Common & { panel: { value: Model | Connection }; inventory: Inventory; remove: () => void }) {
  const { defaults, models } = inventory;
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>删除「{panel.value.name}」？</DialogTitle>
          <DialogDescription>
            {"remote_id" in panel.value && defaults.some((d) => d.model_id === panel.value.id)
              ? "该模型是空间默认模型，请先更换或清除默认设置。"
              : !("remote_id" in panel.value) && models.some((m) => m.connection_id === panel.value.id)
                ? "连接中还有模型，请先移除下属模型。"
                : "删除后无法恢复，历史用量将保留。"}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close}>
            取消
          </Button>
          <Button
            variant="destructive"
            disabled={
              busy ||
              ("remote_id" in panel.value
                ? defaults.some((d) => d.model_id === panel.value.id)
                : models.some((m) => m.connection_id === panel.value.id))
            }
            onClick={remove}
          >
            确认删除
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function Probe({
  busy,
  error,
  close,
  panel,
  run,
  cancel,
}: Common & {
  panel: { value: Model; detect: boolean };
  run: (feature: Feature, id: string) => void;
  cancel: () => void;
}) {
  const [feature, setFeature] = useState<Feature>("tools");
  const [operationID, setOperationID] = useState(newUUID);
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {panel.detect ? "检测能力" : "测试模型"} · {panel.value.name}
          </DialogTitle>
          <DialogDescription>使用预设样本向模型发起一次真实请求，可能产生费用。</DialogDescription>
        </DialogHeader>
        {panel.detect && (
          <Picker
            label="待检测能力"
            value={feature}
            disabled={busy}
            onChange={(v) => {
              setFeature(v as Feature);
              setOperationID(newUUID());
            }}
            items={Object.entries(features).map(([value, label]) => ({ value, label }))}
          />
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={cancel}>
            取消
          </Button>
          <Button startIcon={<FlaskConical />} disabled={busy} onClick={() => run(feature, operationID)}>
            {busy ? "请求中…" : error ? "查看本次结果" : "确认调用"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
