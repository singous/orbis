import { cn } from "@orbis/ui/cn";
import type { Profile } from "./api";

type Avatar = Profile["avatar"];

export const avatarNames: Record<Avatar, string> = {
  tide: "蓝鲸", sprout: "新芽", sun: "向阳", berry: "莓果", iris: "花瓣", ink: "墨点",
};

// Silhouettes remain distinct even in a narrow, monochrome roster.
const shapes = {
  tide: { color: "text-(--ob-brand-blue)", path: "M5 36Q4 18 21 15Q27 3 37 7L33 13Q55 10 59 31C63 51 47 58 30 57C14 57 5 51 5 36Z" },
  sprout: { color: "text-emerald-600", path: "M30 17Q14 16 14 5Q28 4 32 14Q36 1 51 4Q50 16 36 17C62 18 68 58 33 58C-5 58 0 18 30 17Z" },
  sun: { color: "text-amber-500", path: "M24 11Q32-3 40 11Q55 7 54 22Q68 30 56 41Q59 55 44 54Q33 67 21 54Q5 56 8 41Q-4 31 10 22Q9 7 24 11Z" },
  berry: { color: "text-rose-500", path: "M7 24L8 11Q8 5 14 8L24 14Q33 12 41 14L51 8Q57 5 57 13L58 29C64 53 48 58 32 58C12 58 0 49 7 24Z" },
  iris: { color: "text-violet-500", path: "M32 12C47-2 66 14 55 31C68 52 46 66 32 54C14 67-4 48 9 31C-3 15 16-2 32 12Z" },
  ink: { color: "text-slate-700 dark:text-slate-500", path: "M4 40Q10 9 33 8Q53 8 58 34L61 47Q62 58 50 55L41 52L32 57L22 52L12 55Q0 58 4 40Z" },
} satisfies Record<Avatar, { color: string; path: string }>;

export function BotAvatar({ avatar, className }: { avatar: Avatar; className?: string }) {
  const shape = shapes[avatar];
  return <svg aria-hidden="true" viewBox="0 0 64 64" className={cn("size-9 shrink-0", shape.color, className)}>
    <path fill="currentColor" d={shape.path} />
    <path fill="white" fillOpacity=".9" d="M13 35Q13 23 25 23H39Q51 23 51 35Q51 47 38 47H26Q13 47 13 35Z" />
    <g stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none">
      {avatar === "sun" || avatar === "iris"
        ? <path d="M21 35q3-7 7 0m8 0q3-7 7 0" />
        : <path d="M24 31v5m16-5v5" />}
      {avatar !== "ink" && <path d="M29 39q3 3 6 0" strokeWidth="2.2" />}
      {avatar === "ink" && <path d="M19 29h9m8 0h9" strokeWidth="2" />}
    </g>
  </svg>;
}
