CREATE TABLE document_presence (
    session_id UUID PRIMARY KEY,
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    block_id UUID,
    cursor TEXT,
    editing BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at_ms BIGINT NOT NULL
);
CREATE INDEX document_presence_document ON document_presence(document_id,expires_at_ms);
CREATE INDEX document_presence_expiry ON document_presence(expires_at_ms);
