import { createContext, type ReactNode } from "react";
import { useManagedFiles } from "./use-managed-files";

export const FileContentContext = createContext<{ scope: string; resolve: (value: string) => Promise<string> } | null>(null);

/** Private resources are opt-in for authenticated editing and preview surfaces. */
export function AuthenticatedFileContent({ children, version }: { children: ReactNode; version?: number }) {
  const files = useManagedFiles("/assets", version);
  return <FileContentContext.Provider value={files}>{children}</FileContentContext.Provider>;
}
