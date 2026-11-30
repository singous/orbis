CREATE TABLE document_collaborators (
 document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role TEXT NOT NULL CHECK(role IN ('viewer','editor')),
 added_by UUID REFERENCES users(id) ON DELETE SET NULL,
 created_at_ms BIGINT NOT NULL,
 PRIMARY KEY(document_id,user_id)
);
CREATE INDEX document_collaborators_user ON document_collaborators(user_id,document_id);
CREATE TABLE document_invitation_links (
 document_id UUID PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
 generation UUID NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('viewer','editor')),
 require_approval BOOLEAN NOT NULL DEFAULT FALSE,
 version BIGINT NOT NULL DEFAULT 1
);
CREATE TABLE document_join_requests (
 document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 generation UUID NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('viewer','editor')),
 status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')),
 version BIGINT NOT NULL DEFAULT 1,
 created_at_ms BIGINT NOT NULL,
 PRIMARY KEY(document_id,user_id)
);
