CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, owner TEXT, name TEXT, size INTEGER, checksum TEXT, created INTEGER, nonce TEXT, hash TEXT UNIQUE, expires INTEGER, max_downloads INTEGER, downloads INTEGER DEFAULT 0, revoked INTEGER DEFAULT 0, access_count INTEGER DEFAULT 0, download_count INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS owner ON docs(owner,created);
CREATE TABLE IF NOT EXISTS events (owner TEXT, occurred INTEGER, document_name TEXT, action TEXT, success INTEGER);
CREATE INDEX IF NOT EXISTS history ON events(owner,occurred);
CREATE TRIGGER IF NOT EXISTS capacity BEFORE INSERT ON docs WHEN (SELECT COALESCE(SUM(size),0) FROM docs)+NEW.size>9000000000 BEGIN SELECT RAISE(ABORT,'storage_limit'); END;
