import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePortalTheme } from "../internal/use-portal-theme";
import { OverlayScopeProvider, useOverlayScope } from "../internal/overlay-scope";

function InheritedOverlayScope({ children }: { children: ReactNode }) {
  const { anchor, theme, portalStyle } = usePortalTheme();
  const scope = { "data-theme": theme, className: theme === "dark" ? "dark" : undefined, style: portalStyle };
  return <><span hidden ref={anchor} /><OverlayScopeProvider value={scope}>{children}</OverlayScopeProvider></>;
}

type PortalProps = { container: Element | DocumentFragment; children?: ReactNode };

function PortalHost({ container, children }: PortalProps) {
  const scope = useOverlayScope();
  if (children == null || typeof children === "boolean") return null;
  return createPortal(<div {...scope} data-slot="portal" style={{ ...scope?.style, display: "contents" }}>{children}</div>, container);
}

function Portal(props: PortalProps) {
  return <InheritedOverlayScope><PortalHost {...props} /></InheritedOverlayScope>;
}

export { Portal, InheritedOverlayScope, OverlayScopeProvider };
export { readPortalTheme, useElementTheme } from "../internal/use-portal-theme";
export type { PortalThemeSnapshot } from "../internal/use-portal-theme";
export type { OverlayScope } from "../internal/overlay-scope";
