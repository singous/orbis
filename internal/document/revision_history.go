package document

import (
	"context"

	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/workspace"
)

type RevisionHistory struct {
	Items           []Revision
	AfterRevision   int64
	ThroughRevision int64
	Total           int64
	NextBefore      *int64
}

type RevisionComparison struct {
	Before  Revision
	After   Revision
	Items   []VersionDifference
	HasMore bool
}

type RevisionHistoryRepository interface {
	VersionRevisions(context.Context, DirectoryScope, string, string, int64, int) (RevisionHistory, error)
	CompareRevision(context.Context, DirectoryScope, int64, string, int) (RevisionComparison, error)
}

func (s *Service) VersionRevisions(ctx context.Context, scope DirectoryScope, versionID, fromID string, before int64, limit int) (RevisionHistory, error) {
	if err := s.access.Require(ctx, scope.ActorID, scope.WorkspaceID, workspace.Read); err != nil {
		return RevisionHistory{}, err
	}
	if !validBlockID(versionID) {
		return RevisionHistory{}, fault.Field("path.version_id", "版本标识无效")
	}
	if fromID != "" && !validBlockID(fromID) {
		return RevisionHistory{}, fault.Field("query.from_id", "起始版本无效")
	}
	if before < 0 || before > MaxVersion || limit < 1 || limit > 100 {
		return RevisionHistory{}, fault.Field("query", "历史分页参数无效")
	}
	repo, ok := s.repo.(RevisionHistoryRepository)
	if !ok {
		return RevisionHistory{}, fault.Missing()
	}
	return repo.VersionRevisions(ctx, scope, versionID, fromID, before, limit)
}

func (s *Service) CompareRevision(ctx context.Context, scope DirectoryScope, revision int64, after string, limit int) (RevisionComparison, error) {
	if err := s.access.Require(ctx, scope.ActorID, scope.WorkspaceID, workspace.Read); err != nil {
		return RevisionComparison{}, err
	}
	if after != "" && !validBlockID(after) {
		return RevisionComparison{}, fault.Field("query.after_block_id", "分页位置无效")
	}
	if revision < 1 || revision > MaxVersion || limit < 1 || limit > 100 {
		return RevisionComparison{}, fault.Field("query", "修订或分页参数无效")
	}
	repo, ok := s.repo.(RevisionHistoryRepository)
	if !ok {
		return RevisionComparison{}, fault.Missing()
	}
	return repo.CompareRevision(ctx, scope, revision, after, limit)
}
