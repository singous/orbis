package workspace

import "context"

type documentAccessKey struct{}

type DocumentGrantScope struct {
	ID         string
	Permission Permission
}

// WithDocumentAccess only admits a grant for one document on its scoped routes.
func WithDocumentAccess(ctx context.Context, documentID string, permission Permission) context.Context {
	return context.WithValue(ctx, documentAccessKey{}, DocumentGrantScope{ID: documentID, Permission: permission})
}

func DocumentAccess(ctx context.Context) DocumentGrantScope {
	scope, _ := ctx.Value(documentAccessKey{}).(DocumentGrantScope)
	return scope
}
