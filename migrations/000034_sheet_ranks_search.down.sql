DROP INDEX sheet_cells_search;
-- pg_trgm may also be in use by other applications.
ALTER SEQUENCE sheet_records_position_seq INCREMENT BY 1;
WITH ranked AS (
    SELECT sheet_id,id,row_number() OVER (PARTITION BY sheet_id ORDER BY position,id) AS pos
    FROM sheet_records
)
UPDATE sheet_records r SET position = ranked.pos FROM ranked
WHERE ranked.sheet_id = r.sheet_id AND ranked.id = r.id;
SELECT setval('sheet_records_position_seq', coalesce(max(position), 1)) FROM sheet_records;
UPDATE sheet_activity SET order_revision = order_revision + 1;
