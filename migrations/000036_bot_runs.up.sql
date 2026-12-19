-- One explicitly requested private reply per task revision. The running
-- deadline fences an abandoned invocation instead of replaying a paid call.
CREATE TABLE bot_runs (
    id UUID PRIMARY KEY,
    task_id UUID NOT NULL REFERENCES bot_tasks(id),
    task_version BIGINT NOT NULL CHECK (task_version > 0),
    model_id UUID NOT NULL,
    model_revision TEXT NOT NULL,
    model_name TEXT NOT NULL,
    source_fingerprint TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed','cancelled')),
    reply TEXT NOT NULL DEFAULT '',
    failure TEXT NOT NULL DEFAULT '',
    queued_at_ms BIGINT NOT NULL,
    deadline_ms BIGINT NOT NULL,
    finished_at_ms BIGINT,
    UNIQUE (task_id, task_version),
    CHECK ((status IN ('queued','running')) = (finished_at_ms IS NULL)),
    CHECK ((status = 'succeeded') = (reply <> '')),
    CHECK ((status = 'failed') = (failure <> ''))
);
CREATE UNIQUE INDEX bot_runs_active ON bot_runs(task_id) WHERE status IN ('queued','running');
CREATE INDEX bot_runs_waiting ON bot_runs(queued_at_ms,id) WHERE status = 'queued';
CREATE INDEX bot_runs_deadline ON bot_runs(deadline_ms,id) WHERE status IN ('queued','running');
