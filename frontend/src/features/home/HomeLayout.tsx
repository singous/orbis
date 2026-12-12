import { useState, type ComponentProps, type ReactNode } from "react";
import { SearchField } from "@orbis/ui/search-field";
import { ArrowRight } from "@orbis/ui/icons";
import { Button } from "@orbis/ui/button";
import { cardVariants } from "@orbis/ui/card";
import { cn } from "@orbis/ui/cn";

export const homeCardClassName = cardVariants({
  className: "home-card min-w-0 rounded-xl border border-transparent p-4 min-[541px]:p-6",
});

/** 首页与启动占位共用几何，加载完成时保持列宽、留白和标题位置。 */
export function HomeSurface({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cn("home-page @container/home mx-auto min-h-full w-full max-w-[1440px] p-4 text-sm text-foreground min-[541px]:p-6 min-[1201px]:px-[clamp(2rem,3vw,3.5rem)] min-[1201px]:pt-8 [@media(min-width:1001px)_and_(max-height:850px)]:pt-5", className)} />;
}

export function HomeHeader({ onSearch }: { onSearch?: (keyword: string) => void }) {
  const [keyword, setKeyword] = useState("");
  return (
    <header className="home-header mb-5 flex flex-wrap items-center justify-between gap-4 min-[541px]:flex-nowrap min-[541px]:gap-6">
      <h1 className="m-0 text-2xl font-semibold tracking-tight">首页</h1>
      <form
        role="search"
        className="home-search w-full min-[541px]:w-[min(28rem,45%)]"
        onSubmit={event => {
          event.preventDefault();
          onSearch?.(keyword.trim());
        }}
      >
        <SearchField
          className="home-search-group border-transparent bg-muted/65"
          aria-label="搜索文档"
          placeholder="搜索你的知识…"
          disabled={!onSearch}
          value={keyword}
          onValueChange={setKeyword}
          onKeyDown={event => { if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault(); }}
          endAction={
            <Button variant="ghost" type="submit" size="icon-sm" className="transition-colors" aria-label="搜索" disabled={!onSearch}>
              <ArrowRight aria-hidden="true" />
            </Button>
          }
        />
      </form>
    </header>
  );
}

export function HomeGrid({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cn("home-grid grid grid-cols-1 gap-4 @min-[44rem]/home:gap-y-7 @min-[44rem]/home:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] @min-[57rem]/home:grid-cols-[minmax(0,1.39fr)_minmax(0,1fr)]", className)} />;
}

export function HomeCard({ className, plain, ...props }: ComponentProps<"section"> & { plain?: boolean }) {
  const surface = plain ? "home-card min-w-0 @max-[44rem]/home:pt-3" : homeCardClassName;
  return <section {...props} className={cn(surface, className)} />;
}

export function HomeCardHeading({ title, description, actions, className }: { title: string; description?: string; actions?: ReactNode; className?: string }) {
  return <header className={cn("home-card-heading mb-3 flex items-center justify-between gap-4", className)}><div><h2 className="m-0 text-[17px] font-semibold tracking-tight text-foreground">{title}</h2>{description ? <p className="mt-1 text-muted-foreground">{description}</p> : null}</div>{actions}</header>;
}
