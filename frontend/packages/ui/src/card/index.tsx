import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../cn";

/** Keep the same edge treatment on semantic links, articles and draggable records. */
export const cardVariants = cva(
  [
    "shadow-(--card-shadow) transition-[background-color,box-shadow] duration-150 motion-reduce:transition-none",
    "hover:shadow-(--card-shadow-active) focus-within:shadow-(--card-shadow-active)",
    "has-[[aria-haspopup][aria-expanded=true]]:shadow-(--card-shadow-active)",
  ],
  {
    variants: {
      appearance: {
        default: [
          "bg-(--card-surface) hover:bg-(--card-surface-active) focus-within:bg-(--card-surface-active)",
          "has-[[aria-haspopup][aria-expanded=true]]:bg-(--card-surface-active)",
        ],
        panel: "bg-card",
        artwork: "",
      },
    },
    defaultVariants: { appearance: "default" },
  },
);

type CardProps = useRender.ComponentProps<"div"> & VariantProps<typeof cardVariants>;

export function Card({ appearance, className, render, ...props }: CardProps) {
  return useRender({
    defaultTagName: "div",
    render,
    state: { slot: "card" },
    props: mergeProps<"div">({ className: cn("min-w-0 rounded-xl", cardVariants({ appearance }), className) }, props),
  });
}
