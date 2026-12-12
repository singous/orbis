import type { ComponentProps, ReactNode } from "react";
import { Button } from "../button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "../dropdown-menu";
import { MoreHorizontal } from "../icons";
import { ToolbarButton } from "../toolbar";

type ToolbarOverflowProps = {
  label: string;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  onOpenChange?: ComponentProps<typeof DropdownMenu>["onOpenChange"];
  popupProps?: Omit<ComponentProps<typeof DropdownMenuContent>, "children" | "aria-label">;
};

/** The toolbar owns visibility and action priority. The menu owns positioning and focus. */
export function ToolbarOverflow({ label, className, disabled, children, onOpenChange, popupProps }: ToolbarOverflowProps) {
  return (
    <DropdownMenu modal={false} onOpenChange={onOpenChange}>
      <ToolbarButton
        disabled={disabled}
        focusableWhenDisabled={false}
        render={
          <DropdownMenuTrigger
            render={
              <Button type="button" variant="ghost" size="icon" className={className} aria-label={label} title={label}>
                <MoreHorizontal aria-hidden="true" />
              </Button>
            }
          />
        }
      />
      <DropdownMenuContent align="end" size="sm" {...popupProps} aria-label={label}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
