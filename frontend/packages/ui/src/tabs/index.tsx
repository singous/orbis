import { createContext, useContext, useImperativeHandle, useLayoutEffect, useRef } from "react"
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: TabsPrimitive.Root.Props) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-horizontal:flex-col",
        className
      )}
      {...props}
    />
  )
}

const AttachedTabsContext = createContext(false)

const tabsListVariants = cva(
  "group/tabs-list inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-horizontal/tabs:h-8 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "bg-muted",
        line: "gap-1 bg-transparent",
        attached: "relative isolate h-11 w-full justify-start rounded-none bg-accent p-0 group-data-horizontal/tabs:h-11",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

// 只移动选中底板，页签文字、焦点和按钮命中区始终留在原处。
function trackAttachedTab(list: HTMLDivElement) {
  const surface = () => list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"] > [data-slot="tabs-surface"]')
  let current = surface()
  let motion: Animation | undefined
  const observer = new MutationObserver(() => {
    const next = surface()
    if (next === current) return
    const from = current?.getBoundingClientRect()
    motion?.cancel()
    current = next
    if (!next?.animate || !from?.width || next.parentElement?.matches(":focus-visible") ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const to = next.getBoundingClientRect()
    if (!to.width || Math.abs(from.top - to.top) > 1) return
    motion = next.animate([
      { transform: `translateX(${from.left - to.left}px) scaleX(${from.width / to.width})` },
      { transform: "none" },
    ], { duration: 180, easing: "cubic-bezier(.2,.7,.25,1)" })
  })
  observer.observe(list, { subtree: true, attributes: true, attributeFilter: ["aria-selected"], childList: true })
  return () => { observer.disconnect(); motion?.cancel() }
}

function TabsList({
  ref,
  className,
  variant = "default",
  ...props
}: TabsPrimitive.List.Props & VariantProps<typeof tabsListVariants>) {
  const list = useRef<HTMLDivElement>(null)
  useImperativeHandle(ref, () => list.current!, [])
  useLayoutEffect(() => {
    if (variant === "attached" && list.current) return trackAttachedTab(list.current)
  }, [variant])

  return (
    <AttachedTabsContext.Provider value={variant === "attached"}>
      <TabsPrimitive.List
        ref={list}
        data-slot="tabs-list"
        data-variant={variant}
        className={cn(tabsListVariants({ variant }), className)}
        {...props}
      />
    </AttachedTabsContext.Provider>
  )
}

// 两侧内凹圆角把当前页签接到下方内容，装饰不占用相邻页签的点击区域。
const attachedTrigger = [
  "group/attached relative inline-flex h-full shrink-0 items-center justify-center gap-2 rounded-t-lg px-4 text-sm font-medium whitespace-nowrap text-muted-foreground select-none transition-colors duration-150 motion-reduce:transition-none hover:text-foreground data-active:text-foreground forced-colors:data-active:border-b-2",
  "focus-ring focus-visible:-outline-offset-2 disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  "before:pointer-events-none before:absolute before:start-0 before:h-4 before:w-px before:bg-border first:before:hidden data-active:before:hidden [[data-active]+&]:before:hidden",
]
const attachedSurface = [
  "pointer-events-none invisible absolute inset-0 -z-1 origin-left rounded-t-lg bg-card shadow-sm group-data-active/attached:visible",
  "before:absolute before:-left-2 before:bottom-0 before:size-2 before:bg-[radial-gradient(circle_at_top_left,transparent_68%,var(--card)_72%)]",
  "after:absolute after:-right-2 after:bottom-0 after:size-2 after:bg-[radial-gradient(circle_at_top_right,transparent_68%,var(--card)_72%)]",
]

function TabsTrigger({ className, children, ...props }: TabsPrimitive.Tab.Props) {
  const attached = useContext(AttachedTabsContext)
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-trigger"
      className={attached ? cn(attachedTrigger, className) : cn(
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 aria-disabled:pointer-events-none aria-disabled:opacity-50 dark:text-muted-foreground dark:hover:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-sm group-data-[variant=line]/tabs-list:data-active:shadow-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent dark:group-data-[variant=line]/tabs-list:data-active:border-transparent dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent",
        "data-active:bg-background data-active:text-foreground dark:data-active:border-input dark:data-active:bg-input/30 dark:data-active:text-foreground",
        "after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-right-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-active:after:opacity-100",
        className
      )}
      {...props}
    >
      {attached ? <>
        <span aria-hidden="true" data-slot="tabs-surface" className={cn(attachedSurface)} />
        {children}
      </> : children}
    </TabsPrimitive.Tab>
  )
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
  return (
    <TabsPrimitive.Panel
      data-slot="tabs-content"
      className={cn("flex-1 text-sm outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
