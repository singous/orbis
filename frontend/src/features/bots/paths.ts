export function botPath(id?: string, task?: string | null, archived = false, source?: string) {
  const params = new URLSearchParams();
  if (task) params.set("task", task);
  if (source && !task && !archived) params.set("source", source);
  if (archived) params.set("archived", "1");
  return (id ? `/bots/${id}` : "/bots") + (params.size ? "?" + params : "");
}
