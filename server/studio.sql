CREATE TABLE photo_checks (
 owner TEXT NOT NULL, digest TEXT NOT NULL, expires_at INTEGER NOT NULL,
 PRIMARY KEY(owner,digest)
);
CREATE INDEX checks_expiry ON photo_checks(expires_at);
CREATE TABLE support (
 id TEXT PRIMARY KEY,owner TEXT NOT NULL,order_id TEXT,body TEXT NOT NULL,
 reply TEXT,created_at INTEGER NOT NULL,answered_at INTEGER
);
CREATE INDEX support_owner ON support(owner,created_at);
PRAGMA user_version=6;
