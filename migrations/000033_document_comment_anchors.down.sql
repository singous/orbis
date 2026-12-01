LOCK TABLE document_comments IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM document_comments WHERE anchor IS NOT NULL) THEN
        RAISE EXCEPTION 'Document comments contain quoted text; preserve their anchors before downgrading';
    END IF;
END $$;
DROP INDEX document_comments_open_anchors;
ALTER TABLE document_comments DROP COLUMN anchor;
