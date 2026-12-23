import { aggregate, bucket } from "./usage-metrics";
import { useState } from "react";
import { Button } from "@orbis/ui/button";
import { Badge } from "@orbis/ui/badge";
import { LoadingState } from "../../shared/ui/LoadingState";
import { RefreshCw } from "../../shared/ui/icons";
import { type Summary, useModelsQuery, type Presets } from "./api";
import { Picker } from "./controls";

const dayMS = 86400000;
const zoneMS = 8 * 3600000;
const date = (ms: number) => new Date(ms + zoneMS).toISOString().slice(0, 10);
const origins: Record<string, string> = {
  test: "模型测试",
  detection: "能力检测",
  document: "文档",
  bot: "Bot",
  knowledge: "知识库",
  memory: "记忆空间",
};
const groups = {
  model_id: "模型",
  provider: "供应商",
  connection_id: "连接",
  actor_id: "成员",
  source: "业务来源",
};
type Group = keyof typeof groups;

function display(value: number | null, unit = "") {
  return value === null ? "—" : value.toLocaleString("zh-CN") + unit;
}
function pct(n: number, d: number) {
  return d ? ((100 * n) / d).toFixed(1) + "%" : "—";
}
function label(row: Summary, key: Group, presets: Presets) {
  switch (key) {
    case "actor_id":
      return row.actor_name;
    case "model_id":
      return row.model_name + " · " + row.connection_name;
    case "connection_id":
      return row.connection_name;
    case "provider":
      return presets.providers.find((p) => p.id === row.provider)?.name ?? row.provider;
    case "source":
      return origins[row.source] ?? row.source;
  }
}

export function Usage({ presets }: { presets: Presets }) {
  const [days, setDays] = useState("7"),
    [group, setGroup] = useState<Group>("model_id");
  const [filters, setFilters] = useState<Partial<Record<Group, string>>>({});
  const today = Math.floor((Date.now() + zoneMS) / dayMS) * dayMS - zoneMS;
  const start = today - (Number(days) - 1) * dayMS;
  const query = useModelsQuery<{ items: Summary[] }>(`/model-usage?from_ms=${start}&until_ms=${today + dayMS}`);
  const all = query.data?.items ?? [];
  const rows = all.filter((row) =>
    (Object.keys(filters) as Group[]).every((k) => !filters[k] || filters[k] === row[k]),
  );
  const stats = aggregate(rows);
  const byDay = bucket(rows, "day");
  const series = Array.from({ length: Number(days) }, (_, i) => {
    const day = date(start + i * dayMS);
    return { day, ...aggregate(byDay.get(day) ?? []) };
  });
  const max = Math.max(...series.map((item) => item.calls), 1);
  const breakdown = Array.from(bucket(rows, group))
    .map(([id, subset]) => {
      return { id, name: label(subset[subset.length - 1], group, presets), ...aggregate(subset) };
    })
    .sort((a, b) => b.calls - a.calls);
  return (
    <div className="space-y-6 pt-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-32">
          <Picker
            label="统计时间"
            items={["1", "7", "30", "90"].map((n) => ({
              value: n,
              label: n === "1" ? "今天" : "最近 " + n + " 天",
            }))}
            value={days}
            onChange={(v) => {
              setDays(v);
              setFilters({});
            }}
          />
        </div>
        {(["model_id", "actor_id", "source"] as Group[]).map((k) => (
          <div key={k} className="max-w-full min-w-32 flex-1">
            <Picker
              label={"筛选" + groups[k]}
              value={filters[k] || "_all"}
              search
              items={[
                { value: "_all", label: "全部" + groups[k] },
                ...Array.from(
                  new Map(all.map((row) => [row[k], { value: row[k], label: label(row, k, presets) }])).values(),
                ),
              ]}
              onChange={(v) => setFilters({ ...filters, [k]: v === "_all" ? undefined : v })}
            />
          </div>
        ))}
        <Button
          size="icon"
          variant="bright"
          aria-label="刷新统计"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw />
        </Button>
      </div>
      {query.isPending ? (
        <LoadingState label="正在加载统计…" />
      ) : query.isError ? (
        <p role="alert">{query.error.message}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              ["调用次数", display(stats.calls)],
              ["Token 消耗", display(stats.tokens)],
              ["成功率", pct(stats.success, stats.calls)],
              ["平均耗时", stats.calls ? display(Math.round(stats.duration / stats.calls), " ms") : "—"],
            ].map(([k, v]) => (
              <div key={k} className="min-w-0 rounded-xl border p-4">
                <div className="text-muted-foreground">{k}</div>
                <div className="mt-2 break-words text-xl font-semibold tabular-nums">{v}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
            <span>输入 {display(stats.input)}</span>
            <span>输出 {display(stats.output)}</span>
            <span>缓存命中 {display(stats.cached)}</span>
            <span>转写 {stats.audio === null ? "—" : display(Math.round(stats.audio / 100) / 10, " 秒")}</span>
            <span>
              首包 {stats.firstCount ? display(Math.round((stats.first ?? 0) / stats.firstCount), " ms") : "—"}
            </span>
            <span>
              失败 {stats.calls - stats.success - stats.cancelled} · 取消 {stats.cancelled}
            </span>
            {stats.missing > 0 && <Badge variant="secondary">{stats.missing} 次未上报用量</Badge>}
          </div>
          {stats.calls === 0 ? (
            <div className="rounded-xl border border-dashed py-16 text-center text-muted-foreground">
              所选范围内暂无调用记录
            </div>
          ) : (
            <>
              <section className="rounded-xl border p-5">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="font-semibold">调用趋势</h2>
                  <span className="text-xs text-muted-foreground">北京时间 · 次</span>
                </div>
                <div className="flex h-36 items-end gap-px border-b md:gap-1" aria-label="每日调用次数">
                  {series.map((day) => (
                    <div
                      key={day.day}
                      title={day.day + " · " + day.calls + " 次"}
                      className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
                    >
                      {series.length <= 7 && <span className="text-xs tabular-nums">{day.calls}</span>}
                      <div
                        className="w-full max-w-14 rounded-t bg-info-foreground"
                        style={{ height: (day.calls / max) * 78 + "%" }}
                      />
                      <span className="sr-only">
                        {day.day} {day.calls} 次
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                  {series.length <= 7 ? (
                    series.map((d) => (
                      <span key={d.day} className="flex-1 text-center">
                        {d.day.slice(5)}
                      </span>
                    ))
                  ) : (
                    <>
                      <span>{series[0].day}</span>
                      <span>{series[series.length - 1].day}</span>
                    </>
                  )}
                </div>
              </section>
              <section>
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="font-semibold">用量分布</h2>
                  <div className="w-36">
                    <Picker
                      label="分组维度"
                      items={Object.entries(groups).map(([value, label]) => ({ value, label: "按" + label }))}
                      value={group}
                      onChange={(v) => setGroup(v as Group)}
                    />
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[630px] text-right text-sm tabular-nums">
                    <thead className="text-xs text-muted-foreground">
                      <tr>
                        {[
                          groups[group],
                          "调用次数",
                          "成功率",
                          "输入 Token",
                          "输出 Token",
                          "缓存命中",
                          "转写时长",
                        ].map((h) => (
                          <th className="pb-3 font-medium first:text-left" key={h}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {breakdown.map((row) => (
                        <tr className="border-t" key={row.id}>
                          <td className="max-w-52 break-words py-3 text-left">
                            {row.name}
                            <div className="mt-1 h-1 rounded bg-info">
                              <div
                                className="h-full rounded bg-info-foreground"
                                style={{ width: pct(row.calls, stats.calls) }}
                              />
                            </div>
                          </td>
                          <td>{row.calls}</td>
                          <td>{pct(row.success, row.calls)}</td>
                          <td>{display(row.input)}</td>
                          <td>{display(row.output)}</td>
                          <td>{display(row.cached)}</td>
                          <td>{row.audio === null ? "—" : display(row.audio / 1000, " 秒")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
