// Package postgres implements workspace-scoped model configuration and accounting.
package postgres

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"orbis.local/orbis/internal/models"
	"orbis.local/orbis/internal/models/catalog"
	"orbis.local/orbis/internal/models/protocol"
	"orbis.local/orbis/internal/platform/fault"
	"orbis.local/orbis/internal/workspace"
	wsstore "orbis.local/orbis/internal/workspace/postgres"
)

type Repository struct{ db *gorm.DB }

func New(db *gorm.DB) *Repository { return &Repository{db} }

// RefreshCatalog persists the last effective baseline even for dormant models.
// A removed catalog item leaves the previous baseline untouched.
func (r *Repository) RefreshCatalog(ctx context.Context) error {
	type baseline struct {
		Provider     string               `json:"provider"`
		Kind         string               `json:"kind"`
		RemoteID     string               `json:"remote_id"`
		Capabilities catalog.Capabilities `json:"capabilities"`
	}
	rows := make([]baseline, 0, len(catalog.Entries))
	for _, entry := range catalog.Entries {
		rows = append(rows, baseline{entry.Provider, protocol.Kind(entry.Protocol), entry.ID, entry.Capabilities})
	}
	data, err := json.Marshal(rows)
	if err != nil {
		return err
	}
	return r.db.WithContext(ctx).Exec(`
 UPDATE models AS m SET baseline = snapshot.capabilities
 FROM model_connections AS c
 JOIN jsonb_to_recordset(?::jsonb) AS snapshot(provider text,kind text,remote_id text,capabilities jsonb)
   ON snapshot.provider = c.provider
 WHERE m.connection_id=c.id AND m.remote_id=snapshot.remote_id AND m.kind=snapshot.kind
   AND m.baseline IS DISTINCT FROM snapshot.capabilities`, string(data)).Error
}

func (r *Repository) write(ctx context.Context, a models.Scope, fn func(*gorm.DB) error) error {
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := wsstore.RequireLocked(ctx, tx, a.WorkspaceID, a.ActorID, workspace.ManageModels); err != nil {
			return err
		}
		// Serialize rare configuration edits, never network requests or usage events.
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", "models:"+a.WorkspaceID).Error; err != nil {
			return err
		}
		return fn(tx)
	})
	var state interface{ SQLState() string }
	if errors.As(err, &state) {
		switch state.SQLState() {
		case "23505":
			return fault.New(fault.Conflict, "MODEL_DUPLICATE", "连接名称或模型 ID 已存在")
		case "23503":
			return fault.New(fault.Conflict, "MODEL_IN_USE", "请先解除默认模型引用或移除连接下的模型")
		}
	}
	return missing(err)
}

func missing(err error) error {
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return fault.Missing()
	}
	return err
}

func changed(result *gorm.DB) error {
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return models.Conflict()
	}
	return nil
}

func (r *Repository) Inventory(ctx context.Context, a models.Scope, manage bool) (models.Inventory, error) {
	inv := models.Inventory{Connections: []models.Connection{}, Models: []models.Model{}, Defaults: []models.Binding{}, Detections: []models.Detection{}}
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		c := tx.Omit("secret").Where("workspace_id=?", a.WorkspaceID)
		m := tx.Where("workspace_id=?", a.WorkspaceID)
		if !manage {
			c = c.Where("enabled").Omit("secret", "base_url")
			m = m.Where("enabled AND connection_id IN (SELECT id FROM model_connections WHERE workspace_id=? AND enabled)", a.WorkspaceID)
		}
		if err := c.Order("provider,name,id").Find(&inv.Connections).Error; err != nil {
			return err
		}
		if err := m.Order("name,id").Find(&inv.Models).Error; err != nil {
			return err
		}
		visible := ""
		if !manage {
			visible = " AND m.enabled AND c.enabled"
		}
		join := ` JOIN models m ON m.id=d.model_id JOIN model_connections c ON c.id=m.connection_id WHERE m.workspace_id=?`
		if err := tx.Raw("SELECT d.* FROM model_defaults d"+join+visible, a.WorkspaceID).Scan(&inv.Defaults).Error; err != nil {
			return err
		}
		return tx.Raw("SELECT d.* FROM model_detections d"+join+visible+" AND d.model_version=m.version AND d.connection_version=c.version", a.WorkspaceID).Scan(&inv.Detections).Error
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	return inv, err
}

func connection(db *gorm.DB, a models.Scope, id string) (models.Connection, error) {
	var c models.Connection
	err := db.Where("workspace_id=? AND id=?", a.WorkspaceID, id).Take(&c).Error
	return c, missing(err)
}

func (r *Repository) Connection(ctx context.Context, a models.Scope, id string) (models.Connection, error) {
	return connection(r.db.WithContext(ctx), a, id)
}

func (r *Repository) Resolve(ctx context.Context, a models.Scope, id, kind string) (models.Model, models.Connection, error) {
	var m models.Model
	var c models.Connection
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		q := tx.Where("workspace_id=?", a.WorkspaceID)
		if id == "" {
			q = q.Where("id=(SELECT model_id FROM model_defaults WHERE workspace_id=? AND kind=?)", a.WorkspaceID, kind)
		} else {
			q = q.Where("id=?", id)
		}
		if err := q.Take(&m).Error; err != nil {
			return missing(err)
		}
		var err error
		c, err = connection(tx, a, m.ConnectionID)
		return err
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	return m, c, err
}

func (r *Repository) SaveConnection(ctx context.Context, a models.Scope, c models.Connection) error {
	return r.write(ctx, a, func(tx *gorm.DB) error {
		if c.Version == 1 {
			return tx.Create(&c).Error
		}
		var n int64
		if err := tx.Model(&models.Model{}).Where("workspace_id=? AND connection_id=? AND protocol='' AND kind<>?", a.WorkspaceID, c.ID, protocol.Kind(c.Protocol)).Count(&n).Error; err != nil {
			return err
		}
		if n != 0 {
			return fault.New(fault.Conflict, "MODEL_PROTOCOL", "请先为继承当前协议的模型指定匹配的协议")
		}
		return changed(tx.Where("workspace_id=? AND version=?", a.WorkspaceID, c.Version-1).Select("*").Updates(&c))
	})
}

func (r *Repository) SaveModels(ctx context.Context, a models.Scope, items []models.Model, version int64) error {
	return r.write(ctx, a, func(tx *gorm.DB) error {
		c, err := connection(tx, a, items[0].ConnectionID)
		if err != nil {
			return err
		}
		if c.Version != version {
			return models.Conflict()
		}
		if items[0].Version == 1 {
			return tx.Create(&items).Error
		}
		m := items[0]
		return changed(tx.Where("workspace_id=? AND version=?", a.WorkspaceID, m.Version-1).Select("*").Updates(&m))
	})
}

func (r *Repository) Remove(ctx context.Context, a models.Scope, resource, id string, version int64) error {
	return r.write(ctx, a, func(tx *gorm.DB) error {
		var target any = &models.Model{}
		if resource == "connection" {
			target = &models.Connection{}
		}
		var row struct{ Version int64 }
		if err := tx.Model(target).Select("version").Where("id=? AND workspace_id=?", id, a.WorkspaceID).Take(&row).Error; err != nil {
			return err
		}
		if row.Version != version {
			return models.Conflict()
		}
		return changed(tx.Where("id=? AND workspace_id=?", id, a.WorkspaceID).Delete(target))
	})
}

func (r *Repository) SetDefault(ctx context.Context, a models.Scope, b models.Binding, prev string) error {
	return r.write(ctx, a, func(tx *gorm.DB) error {
		var old models.Binding
		if err := tx.Where("workspace_id=? AND kind=?", a.WorkspaceID, b.Kind).Limit(1).Find(&old).Error; err != nil {
			return err
		}
		if old.ModelID != prev {
			return models.Conflict()
		}
		if b.ModelID == "" {
			return tx.Where("workspace_id=? AND kind=?", a.WorkspaceID, b.Kind).Delete(&models.Binding{}).Error
		}
		var n int64
		if err := tx.Table("models m").Joins("JOIN model_connections c ON c.id=m.connection_id").Where("m.id=? AND m.workspace_id=? AND m.kind=? AND m.enabled AND c.enabled", b.ModelID, a.WorkspaceID, b.Kind).Count(&n).Error; err != nil {
			return err
		}
		if n == 0 {
			return fault.Missing()
		}
		return tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "workspace_id"}, {Name: "kind"}}, DoUpdates: clause.AssignmentColumns([]string{"model_id"})}).Create(&b).Error
	})
}

func (r *Repository) Detection(ctx context.Context, a models.Scope, d models.Detection) error {
	return r.write(ctx, a, func(tx *gorm.DB) error {
		var n int64
		if err := tx.Table("models m").Joins("JOIN model_connections c ON c.id=m.connection_id").Where("m.id=? AND m.workspace_id=? AND m.version=? AND c.version=?", d.ModelID, a.WorkspaceID, d.ModelVersion, d.ConnectionVersion).Count(&n).Error; err != nil {
			return err
		}
		if n == 0 {
			return models.Conflict()
		}
		return tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "model_id"}, {Name: "feature"}}, DoUpdates: clause.AssignmentColumns([]string{"model_version", "connection_version", "supported", "checked_ms"})}).Create(&d).Error
	})
}
