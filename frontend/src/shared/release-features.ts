/** Release-specific frontend entry points. Deferred features retain their data and APIs. */
export const releaseFeatures: Record<"documentSharing" | "documentFavorites" | "documentCollaboration" | "sites" | "sheetForms" | "boardCreation" | "boardAndSheetSharing" | "boardAndSheetCollaboration" | "notebookSharing", boolean> = {
  documentSharing: true,
  documentFavorites: true,
  documentCollaboration: true,
  boardAndSheetSharing: false,
  boardAndSheetCollaboration: false,
  notebookSharing: false,
  sites: false,
  sheetForms: false,
  boardCreation: false,
};
