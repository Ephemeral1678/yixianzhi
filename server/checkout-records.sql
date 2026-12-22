-- These receipts have no payment or entitlement links.
CREATE TABLE checkout_records (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT UNIQUE NOT NULL,
  owner TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  generation INTEGER NOT NULL,
  request_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('wechat','alipay')),
  plan TEXT NOT NULL,
  price_fen INTEGER NOT NULL CHECK(price_fen > 0),
  created_at INTEGER NOT NULL,
  UNIQUE(owner,generation,request_id)
);
CREATE INDEX checkout_records_account ON checkout_records(owner,generation,created_at);
CREATE INDEX checkout_records_time ON checkout_records(created_at);
PRAGMA user_version=8;
