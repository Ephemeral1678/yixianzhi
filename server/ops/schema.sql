-- Operator overrides are independent of deployment credentials and of sold order snapshots.
CREATE TABLE ops_settings (
  key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  version INTEGER NOT NULL CHECK(version>0),
  updated_at INTEGER NOT NULL
);
CREATE TABLE ops_audit (
  id INTEGER PRIMARY KEY, actor TEXT NOT NULL, role TEXT NOT NULL,
  action TEXT NOT NULL, subject TEXT NOT NULL,
  before_value INTEGER, after_value INTEGER, reason TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX orders_revenue ON orders(paid_at) WHERE status='paid';
CREATE INDEX orders_created ON orders(created_at);
CREATE INDEX ai_ops_time ON ai_operations(created_at,kind);
CREATE INDEX ai_ops_latest ON ai_operations(kind,updated_at DESC);
CREATE INDEX support_unanswered ON support(created_at) WHERE reply IS NULL;
PRAGMA user_version=7;
