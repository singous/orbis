package postgres

import (
	"context"
	"database/sql"
	"errors"

	"github.com/google/uuid"
	"gorm.io/gorm"

	"orbis.local/orbis/internal/collaborator"
	"orbis.local/orbis/internal/document"
	docstore "orbis.local/orbis/internal/document/postgres"
	"orbis.local/orbis/internal/platform/clock"
	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/workspace"
	wsstore "orbis.local/orbis/internal/workspace/postgres"
)

type Repository struct {
	db    *gorm.DB
	clock clock.Clock
}

func New(db *gorm.DB, c clock.Clock) *Repository { return &Repository{db: db, clock: c} }

func permissions(tx *gorm.DB, scope collaborator.Scope) (collaborator.Permissions, error) {
	var result collaborator.Permissions
	err := tx.Raw(`SELECT (author_id=@actor OR COALESCE(m.role IN ('owner','admin'),false)) IS TRUE AS view,
    (m.role IN ('owner','admin') OR (m.role='editor' AND author_id=@actor)) IS TRUE AS manage,
    (m.role IN ('owner','admin','editor') OR grant_row.role='editor') IS TRUE AS can_edit
    FROM document_revisions r JOIN documents d ON d.id=r.document_id AND d.workspace_id=@workspace
    LEFT JOIN workspace_members m ON m.workspace_id=d.workspace_id AND m.user_id=@actor
    LEFT JOIN document_collaborators grant_row ON grant_row.document_id=d.id AND grant_row.user_id=@actor
    WHERE r.document_id=@document AND r.version=1`, sql.Named("actor", scope.ActorID), sql.Named("workspace", scope.WorkspaceID), sql.Named("document", scope.DocumentID)).Scan(&result).Error
	return result, err
}

// The metadata endpoint calls Permissions after authorizing the document read.
func (r *Repository) Permissions(ctx context.Context, scope collaborator.Scope) (collaborator.Permissions, error) {
	return permissions(r.db.WithContext(ctx), scope)
}

func requireManagementPermission(ctx context.Context, tx *gorm.DB, scope collaborator.Scope) error {
	if err := wsstore.RequireLocked(ctx, tx, scope.WorkspaceID, scope.ActorID, workspace.Edit); err != nil {
		return err
	}
	if _, err := docstore.New(tx).Get(ctx, scope.WorkspaceID, scope.DocumentID); err != nil {
		return err
	}
	rights, err := permissions(tx, scope)
	if err != nil {
		return err
	}
	if !rights.Manage {
		return fault.Denied()
	}
	return nil
}

// 邀请与审批串行，正文提交仍可独立获取文档锁。
func lockInvitations(tx *gorm.DB, did string) error {
	return tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", "document-invitations:"+did).Error
}

func lockForCollaboratorChange(ctx context.Context, tx *gorm.DB, scope collaborator.Scope) error {
	if err := requireManagementPermission(ctx, tx, scope); err != nil {
		return err
	}
	return lockInvitations(tx, scope.DocumentID)
}

// Manage reads the collaborator list and the invitation settings visible to the caller.
func (r *Repository) Manage(ctx context.Context, scope collaborator.Scope) (collaborator.Management, error) {
	result := collaborator.Management{Members: []collaborator.Member{}, Requests: []collaborator.Request{}}
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := wsstore.RequireLocked(ctx, tx, scope.WorkspaceID, scope.ActorID, workspace.Read); err != nil {
			return err
		}
		if _, err := docstore.New(tx).Get(ctx, scope.WorkspaceID, scope.DocumentID); err != nil {
			return err
		}
		rights, err := permissions(tx, scope)
		if err != nil {
			return err
		}
		if !rights.View {
			return fault.Denied()
		}
		result.CanManage = rights.Manage
		if err := tx.Raw(`SELECT u.id,COALESCE(u.display_name,u.email) AS name,u.email,c.role,c.created_at_ms FROM document_collaborators c JOIN users u ON u.id=c.user_id WHERE c.document_id=? ORDER BY c.created_at_ms,u.id`, scope.DocumentID).Scan(&result.Members).Error; err != nil {
			return err
		}
		if !result.CanManage {
			return nil
		}
		if err := tx.Raw(`SELECT u.id,COALESCE(u.display_name,u.email) AS name,u.email,r.role,r.version,r.created_at_ms FROM document_join_requests r JOIN users u ON u.id=r.user_id WHERE r.document_id=? AND r.status='pending' ORDER BY r.created_at_ms,u.id`, scope.DocumentID).Scan(&result.Requests).Error; err != nil {
			return err
		}
		result.Link, err = findInvitationLink(tx, scope.DocumentID)
		return err
	})
	return result, err
}
func (r *Repository) Users(ctx context.Context, scope collaborator.Scope, query string) ([]collaborator.User, error) {
	result := []collaborator.User{}
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := requireManagementPermission(ctx, tx, scope); err != nil {
			return err
		}
		return tx.Raw("SELECT id,COALESCE(display_name,email) AS name,email FROM users WHERE is_active AND (lower(display_name)=lower(?) OR lower(email)=lower(?)) ORDER BY id LIMIT 20", query, query).Scan(&result).Error
	})
	return result, err
}

type existingRolePolicy uint8

const (
	preserveEditorRole existingRolePolicy = iota
	replaceExistingRole
)

func grantRole(tx *gorm.DB, did, user, role string, actor *string, now int64, policy existingRolePolicy) error {
	return tx.Exec(`INSERT INTO document_collaborators(document_id,user_id,role,added_by,created_at_ms)
		SELECT ?,id,?,?,? FROM users WHERE id=? AND is_active
		ON CONFLICT(document_id,user_id) DO UPDATE SET role =
			CASE WHEN ? AND document_collaborators.role='editor' THEN 'editor' ELSE EXCLUDED.role END`,
		did, role, actor, now, user, policy == preserveEditorRole).Error
}

func (r *Repository) Add(ctx context.Context, scope collaborator.Scope, user, role string) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockForCollaboratorChange(ctx, tx, scope); err != nil {
			return err
		}
		var count int64
		if err := tx.Table("users").Where("id=? AND is_active", user).Count(&count).Error; err != nil {
			return err
		}
		if count != 1 {
			return fault.Missing()
		}
		if err := grantRole(tx, scope.DocumentID, user, role, &scope.ActorID, r.clock.Now().UnixMilli(), replaceExistingRole); err != nil {
			return err
		}
		return tx.Exec("UPDATE document_join_requests SET status='approved',version=version+1 WHERE document_id=? AND user_id=? AND status='pending'", scope.DocumentID, user).Error
	})
}
func (r *Repository) Remove(ctx context.Context, scope collaborator.Scope, user string) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockForCollaboratorChange(ctx, tx, scope); err != nil {
			return err
		}
		if err := tx.Exec("DELETE FROM document_presence WHERE document_id=? AND user_id=?", scope.DocumentID, user).Error; err != nil {
			return err
		}
		return tx.Exec("DELETE FROM document_collaborators WHERE document_id=? AND user_id=?", scope.DocumentID, user).Error
	})
}
func conflict() error {
	return fault.New(fault.Conflict, "INVITATION_CHANGED", "邀请或申请已变化，请重新载入")
}

func findInvitationLink(tx *gorm.DB, documentID string) (*collaborator.Link, error) {
	var link collaborator.Link
	row := tx.Raw(`SELECT document_id,generation,role,require_approval AS approval,version
		FROM document_invitation_links WHERE document_id=?`, documentID).Scan(&link)
	if row.Error != nil {
		return nil, row.Error
	}
	if row.RowsAffected == 0 {
		return nil, nil
	}
	return &link, nil
}

func (r *Repository) SaveLink(ctx context.Context, scope collaborator.Scope, input collaborator.LinkChange) (collaborator.Link, error) {
	result := collaborator.Link{}
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockForCollaboratorChange(ctx, tx, scope); err != nil {
			return err
		}
		current, err := findInvitationLink(tx, scope.DocumentID)
		if err != nil {
			return err
		}
		if current == nil {
			if input.ExpectedVersion != 0 {
				return conflict()
			}
			result = collaborator.Link{DocumentID: scope.DocumentID, Generation: uuid.NewString(), Role: input.Role, Approval: input.Approval, Version: 1}
			return tx.Exec("INSERT INTO document_invitation_links(document_id,generation,role,require_approval,version) VALUES(?,?,?,?,?)", result.DocumentID, result.Generation, result.Role, result.Approval, result.Version).Error
		}
		result = *current
		if result.Version != input.ExpectedVersion {
			return conflict()
		}
		if input.Role == "viewer" && result.Role == "editor" && !input.Reset {
			if err := tx.Exec("UPDATE document_join_requests SET role='viewer',version=version+1 WHERE document_id=? AND role='editor' AND status='pending'", scope.DocumentID).Error; err != nil {
				return err
			}
		}
		result.Role = input.Role
		result.Approval = input.Approval
		result.Version++
		if input.Reset {
			result.Generation = uuid.NewString()
			if err := tx.Exec("UPDATE document_join_requests SET status='rejected',version=version+1 WHERE document_id=? AND status='pending'", scope.DocumentID).Error; err != nil {
				return err
			}
		}
		return tx.Exec("UPDATE document_invitation_links SET generation=?,role=?,require_approval=?,version=? WHERE document_id=?", result.Generation, result.Role, result.Approval, result.Version, scope.DocumentID).Error
	})
	return result, err
}
func (r *Repository) Join(ctx context.Context, user, did, generation string) (collaborator.Joined, error) {
	result := collaborator.Joined{}
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// 与管理员修改保持同一锁序。
		if err := lockInvitations(tx, did); err != nil {
			return err
		}
		var rows []struct {
			WorkspaceID, Title, Role string
			Approval                 bool
		}
		if err := tx.Raw("SELECT d.workspace_id,d.title,l.role,l.require_approval AS approval FROM document_invitation_links l JOIN documents d ON d.id=l.document_id WHERE l.document_id=? AND l.generation=?", did, generation).Scan(&rows).Error; err != nil {
			return err
		}
		if len(rows) == 0 {
			return fault.Missing()
		}
		row := rows[0]
		if _, err := docstore.New(tx).Get(ctx, row.WorkspaceID, did); err != nil {
			return err
		}
		result.Access = collaborator.Access{DocumentID: did, WorkspaceID: row.WorkspaceID, Title: row.Title, Role: row.Role}
		var grants []string
		if err := tx.Table("document_collaborators").Where("document_id=? AND user_id=?", did, user).Pluck("role", &grants).Error; err != nil {
			return err
		}
		if len(grants) > 0 && (grants[0] == "editor" || grants[0] == row.Role) {
			result.Role = grants[0]
			result.Status = "joined"
			return nil
		}
		if row.Approval {
			var statuses []string
			if err := tx.Table("document_join_requests").Where("document_id=? AND user_id=? AND generation=?", did, user, generation).Pluck("status", &statuses).Error; err != nil {
				return err
			}
			if len(statuses) > 0 && statuses[0] == "rejected" {
				result.Status = "rejected"
				return nil
			}
			result.Status = "pending"
			return tx.Exec(`INSERT INTO document_join_requests(document_id,user_id,generation,role,status,created_at_ms) VALUES(?,?,?,?,'pending',?)
    ON CONFLICT(document_id,user_id) DO UPDATE SET generation=EXCLUDED.generation,role=EXCLUDED.role,status='pending',version=document_join_requests.version+1,created_at_ms=EXCLUDED.created_at_ms WHERE document_join_requests.status<>'pending' OR document_join_requests.generation<>EXCLUDED.generation`, did, user, generation, row.Role, r.clock.Now().UnixMilli()).Error
		}
		result.Status = "joined"
		if err := grantRole(tx, did, user, row.Role, nil, r.clock.Now().UnixMilli(), preserveEditorRole); err != nil {
			return err
		}
		return tx.Exec("UPDATE document_join_requests SET status='approved',version=version+1 WHERE document_id=? AND user_id=? AND status='pending'", did, user).Error
	})
	return result, err
}
func (r *Repository) Decide(ctx context.Context, scope collaborator.Scope, user string, version int64, approve bool) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockForCollaboratorChange(ctx, tx, scope); err != nil {
			return err
		}
		var request struct{ Role string }
		err := tx.Table("document_join_requests").Where("document_id=? AND user_id=? AND status='pending' AND version=?", scope.DocumentID, user, version).Take(&request).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return conflict()
		}
		if err != nil {
			return err
		}
		status := "rejected"
		if approve {
			status = "approved"
			if err := grantRole(tx, scope.DocumentID, user, request.Role, &scope.ActorID, r.clock.Now().UnixMilli(), preserveEditorRole); err != nil {
				return err
			}
		}
		return tx.Exec("UPDATE document_join_requests SET status=?,version=version+1 WHERE document_id=? AND user_id=?", status, scope.DocumentID, user).Error
	})
}
func (r *Repository) Access(ctx context.Context, user, did string) (collaborator.Access, error) {
	result := collaborator.Access{}
	var rows []collaborator.Access
	err := r.db.WithContext(ctx).Raw(`SELECT d.id AS document_id,d.workspace_id,d.title,CASE WHEN m.role IN ('owner','admin','editor') THEN m.role ELSE COALESCE(c.role,m.role) END AS role FROM documents d
 LEFT JOIN workspace_members m ON m.workspace_id=d.workspace_id AND m.user_id=? LEFT JOIN document_collaborators c ON c.document_id=d.id AND c.user_id=?
 WHERE d.id=? AND (m.user_id IS NOT NULL OR c.user_id IS NOT NULL)`, user, user, did).Scan(&rows).Error
	if err != nil {
		return result, err
	}
	if len(rows) == 0 {
		return result, fault.Missing()
	}
	result = rows[0]
	_, err = docstore.New(r.db).Get(ctx, result.WorkspaceID, did)
	return result, err
}
func (r *Repository) Shared(ctx context.Context, user string) ([]collaborator.Access, error) {
	rows := []collaborator.Access{}
	// 从受邀文档逐级验证其所属目录，归档的祖先也会隐藏该文档。
	err := r.db.WithContext(ctx).Raw(`WITH RECURSIVE ancestors AS (
      SELECT d.id AS document_id,d.id,d.parent_id,d.workspace_id,d.collection_id,1 AS depth FROM document_collaborators a
      JOIN documents d ON d.id=a.document_id AND NOT d.is_archived WHERE a.user_id=?
      UNION ALL SELECT a.document_id,p.id,p.parent_id,a.workspace_id,a.collection_id,a.depth+1 FROM ancestors a
      JOIN documents p ON p.id=a.parent_id AND p.workspace_id=a.workspace_id AND p.collection_id=a.collection_id AND NOT p.is_archived WHERE a.depth<?
    ) SELECT d.id AS document_id,d.workspace_id,d.title,
      CASE WHEN m.role IN ('owner','admin','editor') THEN m.role ELSE c.role END AS role
      FROM ancestors a JOIN documents d ON d.id=a.document_id
      JOIN document_collaborators c ON c.document_id=d.id AND c.user_id=?
      JOIN collections n ON n.id=d.collection_id AND NOT n.is_archived
      JOIN collection_groups g ON g.id=n.group_id AND NOT g.is_archived
      JOIN workspaces w ON w.id=d.workspace_id AND w.is_active
      LEFT JOIN workspace_members m ON m.workspace_id=d.workspace_id AND m.user_id=c.user_id
      WHERE a.parent_id IS NULL ORDER BY c.created_at_ms DESC,d.id`, user, document.MaxDirectoryDepth, user).Scan(&rows).Error
	return rows, err
}

func (r *Repository) Asset(ctx context.Context, scope collaborator.Scope, id string, version int64) error {
	if _, err := r.Access(ctx, scope.ActorID, scope.DocumentID); err != nil {
		return err
	}
	doc, err := docstore.New(r.db).Get(ctx, scope.WorkspaceID, scope.DocumentID)
	if err != nil {
		return err
	}
	if version == 0 {
		version = doc.ContentVersion
	}
	if version > doc.ContentVersion || version < 1 {
		return fault.Missing()
	}
	referenced, err := docstore.ReferencesAsset(ctx, r.db, doc.ID, version, id)
	if err != nil {
		return err
	}
	if referenced {
		return nil
	}
	var own int64
	if err := r.db.WithContext(ctx).Table("assets").Where("id=? AND workspace_id=? AND owner_id=?", id, scope.WorkspaceID, scope.ActorID).Count(&own).Error; err != nil {
		return err
	}
	if own == 0 {
		return fault.Missing()
	}
	return nil
}
