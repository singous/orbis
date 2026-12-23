CREATE TABLE model_connections (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id),
    provider TEXT NOT NULL,
    name TEXT NOT NULL,
    base_url TEXT NOT NULL,
    secret BYTEA NOT NULL,
    protocol TEXT NOT NULL,
    enabled BOOLEAN NOT NULL,
    version BIGINT NOT NULL CHECK (version > 0),
    UNIQUE(workspace_id, id)
);
CREATE UNIQUE INDEX model_connection_names ON model_connections(workspace_id, lower(name));

CREATE TABLE models (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL,
    connection_id UUID NOT NULL,
    remote_id TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('llm','embedding','rerank','asr')),
    protocol TEXT NOT NULL DEFAULT '',
    enabled BOOLEAN NOT NULL,
    baseline JSONB NOT NULL,
    overrides JSONB NOT NULL,
    version BIGINT NOT NULL CHECK (version > 0),
    UNIQUE(workspace_id, kind, id),
    UNIQUE(workspace_id, connection_id, kind, remote_id),
    FOREIGN KEY(workspace_id, connection_id) REFERENCES model_connections(workspace_id,id)
);

CREATE TABLE model_defaults (
    workspace_id UUID NOT NULL,
    kind TEXT NOT NULL,
    model_id UUID NOT NULL,
    PRIMARY KEY(workspace_id,kind),
    FOREIGN KEY(workspace_id,kind,model_id) REFERENCES models(workspace_id,kind,id)
);

CREATE TABLE model_detections (
    model_id UUID NOT NULL REFERENCES models(id) ON DELETE CASCADE,
    model_version BIGINT NOT NULL,
    connection_version BIGINT NOT NULL,
    feature TEXT NOT NULL,
    supported BOOLEAN NOT NULL,
    checked_ms BIGINT NOT NULL,
    PRIMARY KEY(model_id,feature)
);

-- Retain historical identity when an administrator removes a connection or a model.
CREATE TABLE model_usage_events (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id),
    actor_id UUID NOT NULL REFERENCES users(id),
    created_ms BIGINT NOT NULL,
    connection_id UUID NOT NULL,
    connection_name TEXT NOT NULL,
    provider TEXT NOT NULL,
    model_id UUID NOT NULL,
    model_name TEXT NOT NULL,
    kind TEXT NOT NULL,
    source TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('success','failed','cancelled')),
    duration_ms BIGINT NOT NULL,
    first_ms BIGINT,
    input_tokens BIGINT,
    output_tokens BIGINT,
    cached_tokens BIGINT,
    audio_ms BIGINT
);
CREATE INDEX model_usage_time ON model_usage_events(workspace_id,created_ms DESC);

-- Short-lived, idempotent receipts for paid checks. No audio, prompt or raw response.
CREATE TABLE model_checks (
    workspace_id UUID NOT NULL REFERENCES workspaces(id),
    actor_id UUID NOT NULL REFERENCES users(id),
    id UUID NOT NULL,
    model_id UUID NOT NULL,
    feature TEXT NOT NULL,
    created_ms BIGINT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running','success','failed','cancelled')),
    message TEXT NOT NULL DEFAULT '',
    result JSONB,
    PRIMARY KEY(workspace_id,actor_id,id)
);
CREATE INDEX model_check_expiry ON model_checks(created_ms);
