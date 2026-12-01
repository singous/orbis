import type { ApiRequestOptions, SessionTokens } from "../api/api-client";
import { createContext, useContext, useMemo } from "react";
import { useStore } from "zustand";

import { authStore, getAuthSessionKey } from "./auth-store";

export const DocumentAccessContext = createContext<{ workspaceId: string; documentId: string; role: string } | null>(null);

// A workspace reader may have permission to upload through the current document.
export const DocumentUploadContext = createContext<string | undefined>(undefined);

export type AuthRequestOptions = {
  documentId?: string;
  uploadDocumentId?: string;
  accessToken: string;
  refreshToken: string | null;
  workspaceId?: string | null;
  feedback?: ApiRequestOptions["feedback"];
  canNotify?: () => boolean;
  onTokenRefresh: (accessToken: string, refreshToken: string) => void;
  onUnauthorized: () => void;
  refreshCoordinator?: (refresh: () => Promise<SessionTokens | null>) => Promise<SessionTokens | null>;
};

export function authRequestOptions(auth: AuthRequestOptions) {
  return { token: auth.accessToken, refreshToken: auth.refreshToken, workspaceId: auth.workspaceId, onTokenRefresh: auth.onTokenRefresh, onUnauthorized: auth.onUnauthorized, refreshCoordinator: auth.refreshCoordinator, feedback: auth.feedback, canNotify: auth.canNotify };
}

export function useOptionalAuthRequest(): AuthRequestOptions | null {
  const state = useStore(authStore);
  const documentAccess = useContext(DocumentAccessContext);
  const uploadDocumentId = useContext(DocumentUploadContext);
  return useMemo(() => {
    if (!state.accessToken) return null;
    const sessionKey = getAuthSessionKey(state);
    return {
      accessToken: state.accessToken,
      refreshToken: state.refreshToken,
      workspaceId: documentAccess?.workspaceId ?? state.workspace?.id ?? null,
      documentId: documentAccess?.documentId,
      uploadDocumentId,
      canNotify: () => getAuthSessionKey(authStore.getState()) === sessionKey,
      refreshCoordinator: (refresh: () => Promise<SessionTokens | null>) => state.refreshSession(state.credentialID, state.refreshToken!, refresh),
      onTokenRefresh: (accessToken: string, refreshToken: string) => {
        if (authStore.getState().credentialID === state.credentialID) {
          state.setTokens(accessToken, refreshToken);
        }
      },
      onUnauthorized: () => {
        if (getAuthSessionKey(authStore.getState()) === sessionKey) {
          state.clearSession();
        }
      },
    };
  }, [state, documentAccess, uploadDocumentId]);
}

export function useAuthRequest(): AuthRequestOptions {
  const auth = useOptionalAuthRequest();
  if (!auth) throw new Error("Authenticated access required");
  return auth;
}
