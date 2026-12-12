import type { ControlSize } from "./control-size";

// Keep base-nova's default classes and let callers adjust the surrounding layout.
export const fieldSizes = {
  xs: { input: "h-6 px-2 py-0.5 md:text-xs", textarea: "min-h-12 px-2 py-1 md:text-xs" },
  sm: { input: "h-7 px-2.5 md:text-[13px]", textarea: "min-h-14 px-2.5 py-1.5 md:text-[13px]" },
  default: { input: "", textarea: "" },
  lg: { input: "h-9 px-3", textarea: "min-h-20 px-3 py-2.5" },
  xl: { input: "h-10 px-4 md:text-base", textarea: "min-h-24 px-4 py-3 md:text-base" },
} satisfies Record<ControlSize, { input: string; textarea: string }>;
