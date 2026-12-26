-- Prevent an application rollback from silently erasing credentials or usage.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM model_connections) OR EXISTS (SELECT 1 FROM model_usage_events) THEN
        RAISE EXCEPTION 'Model data exists. Back it up and use a compatible application rollback.';
    END IF;
END $$;

DROP TABLE model_checks, model_usage_events, model_detections, model_defaults, models, model_connections;
