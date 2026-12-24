-- Reserve integer gaps for relative placement, including existing sheets.
ALTER SEQUENCE sheet_records_position_seq INCREMENT BY 65536;
UPDATE sheet_records SET position = position * 65536;
SELECT setval('sheet_records_position_seq', coalesce(max(position), 1)) FROM sheet_records;
UPDATE sheet_activity SET order_revision = order_revision + 1;

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX sheet_cells_search ON sheet_cells USING gin (lower(text_value) gin_trgm_ops)
    WHERE text_value IS NOT NULL;
