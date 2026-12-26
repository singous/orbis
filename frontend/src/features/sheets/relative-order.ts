/** Insert a stable item before or after another, without mutating the source. */
export function moveRelative<T extends { id: string }>(items: T[], id: string, target: string, after: boolean) {
  const item = items.find(entry => entry.id === id);
  if (!item || id === target) return;
  const result = items.filter(entry => entry !== item);
  const index = result.findIndex(entry => entry.id === target);
  if (index < 0) return;
  result.splice(index + Number(after), 0, item);
  return result.some((entry, i) => entry !== items[i]) ? result : undefined;
}
