LOCK TABLE bot_runs IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM bot_runs) THEN
        RAISE EXCEPTION 'Preserve Bot run history before downgrading';
    END IF;
END $$;
DROP TABLE bot_runs;
