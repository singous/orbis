-- A member's personal Bots and task drafts never grant access to workspace content.
CREATE TABLE bots (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES workspaces(id),
    owner_id UUID NOT NULL REFERENCES users(id),
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    avatar TEXT NOT NULL,
    role TEXT NOT NULL CHECK (char_length(role) <= 60),
    instructions TEXT NOT NULL CHECK (char_length(instructions) <= 4000),
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    version BIGINT NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
    created_at_ms BIGINT NOT NULL,
    updated_at_ms BIGINT NOT NULL,
    CHECK (NOT (is_primary AND is_archived)),
    UNIQUE (workspace_id, owner_id, id)
);
CREATE UNIQUE INDEX bots_one_primary ON bots (workspace_id, owner_id) WHERE is_primary;
CREATE INDEX bots_roster ON bots (workspace_id, owner_id, is_archived, is_primary DESC, updated_at_ms DESC, id);

CREATE TABLE bot_tasks (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL,
    bot_id UUID NOT NULL,
    title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
    role TEXT NOT NULL,
    instructions TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft', 'cancelled')),
    version BIGINT NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
    created_at_ms BIGINT NOT NULL,
    updated_at_ms BIGINT NOT NULL,
    FOREIGN KEY (workspace_id, owner_id, bot_id) REFERENCES bots(workspace_id, owner_id, id),
    UNIQUE (workspace_id, owner_id, id)
);
CREATE INDEX bot_tasks_browse ON bot_tasks (workspace_id, owner_id, bot_id, updated_at_ms DESC, id);

CREATE TABLE bot_messages (
    task_id UUID NOT NULL REFERENCES bot_tasks(id),
    position INTEGER NOT NULL CHECK (position > 0),
    body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
    created_at_ms BIGINT NOT NULL,
    PRIMARY KEY (task_id, position)
);

-- Deliberately retain a tombstone when a document is removed. Never cache its title or text.
CREATE TABLE bot_task_documents (
    task_id UUID NOT NULL REFERENCES bot_tasks(id),
    document_id UUID NOT NULL,
    position INTEGER NOT NULL CHECK (position > 0),
    content_version BIGINT NOT NULL,
    PRIMARY KEY (task_id, document_id),
    UNIQUE (task_id, position)
);

CREATE TABLE bot_operations (
    workspace_id UUID NOT NULL,
    owner_id UUID NOT NULL,
    operation_id UUID NOT NULL,
    request_hash TEXT NOT NULL,
    bot_id UUID NOT NULL,
    task_id UUID,
    result_version BIGINT NOT NULL,
    created_at_ms BIGINT NOT NULL,
    PRIMARY KEY (workspace_id, owner_id, operation_id),
    FOREIGN KEY (workspace_id, owner_id, bot_id) REFERENCES bots(workspace_id, owner_id, id),
    FOREIGN KEY (workspace_id, owner_id, task_id) REFERENCES bot_tasks(workspace_id, owner_id, id)
);
