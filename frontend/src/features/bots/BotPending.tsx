import { useLocation } from "react-router-dom";
import GeneratedSkeleton from "../../shared/ui/GeneratedSkeleton";
import { LoadingState } from "../../shared/ui/LoadingState";

/** The route and the data request share a placeholder for the same destination. */
export default function BotPending({ label = "正在打开 Bot…" }: { label?: string }) {
  const { pathname, search } = useLocation();
  const query = new URLSearchParams(search);
  if (query.has("task")) return <div role="status" aria-label="正在打开任务…" aria-busy="true" className="mx-auto w-full max-w-3xl overflow-hidden">
    <div aria-hidden="true"><GeneratedSkeleton name="bot-task" /></div>
  </div>;
  if (pathname !== "/bots" || query.has("archived")) return <div className="m-auto">
    <LoadingState label={label} compact delayMs={150} />
  </div>;
  return <div role="status" aria-label={label} aria-busy="true" className="flex min-h-dvh flex-col overflow-hidden max-[768px]:min-h-[calc(100dvh-49px)]">
    <div aria-hidden="true" className="mx-auto my-auto w-full max-w-lg px-6 py-8 sm:pb-[10vh]">
      <GeneratedSkeleton name="bot-profile" />
    </div>
  </div>;
}
