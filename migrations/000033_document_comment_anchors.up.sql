ALTER TABLE document_comments
    ADD COLUMN anchor JSONB,
    ADD CONSTRAINT document_comments_anchor_root CHECK (anchor IS NULL OR parent_id IS NULL);

CREATE INDEX document_comments_open_anchors
    ON document_comments(workspace_id, document_id, created_at_ms, id)
    WHERE anchor IS NOT NULL AND NOT is_resolved;
