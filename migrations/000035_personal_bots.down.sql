-- Never silently discard personal drafts or assistant profiles.
LOCK TABLE bots, bot_tasks, bot_operations IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM bots) THEN
        RAISE EXCEPTION 'Preserve Bot profiles and private tasks before downgrading';
    END IF;
END $$;
DROP TABLE bot_operations;
DROP TABLE bot_task_documents;
DROP TABLE bot_messages;
DROP TABLE bot_tasks;
DROP TABLE bots;
