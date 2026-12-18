CREATE TABLE orders (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, generation INTEGER NOT NULL,
  request_id TEXT NOT NULL, channel TEXT NOT NULL CHECK(channel IN ('wechat','alipay')),
  plan TEXT NOT NULL, price_fen INTEGER NOT NULL CHECK(price_fen>0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','closed')),
  created_at INTEGER NOT NULL, paid_at INTEGER, trade_id TEXT, checked_at INTEGER,
  UNIQUE(owner,generation,request_id), UNIQUE(channel,trade_id)
);
CREATE INDEX order_account ON orders(owner,generation,created_at DESC);
CREATE INDEX order_pending ON orders(status,checked_at);
CREATE TABLE subscriptions (
  order_id TEXT PRIMARY KEY REFERENCES orders(id), owner TEXT NOT NULL, generation INTEGER NOT NULL,
  starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL, credits INTEGER NOT NULL CHECK(credits>0)
);
CREATE INDEX subscription_account ON subscriptions(owner,generation,ends_at);
CREATE TABLE credit_usage (
  operation_id TEXT NOT NULL, cycle INTEGER NOT NULL, owner TEXT NOT NULL, generation INTEGER NOT NULL,
  period TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('held','used','released')), created_at INTEGER NOT NULL,
  PRIMARY KEY(operation_id,cycle)
);
CREATE INDEX credits_account ON credit_usage(owner,generation,period,status);
CREATE TABLE payment_receipts (
  order_id TEXT NOT NULL REFERENCES orders(id), trade_id TEXT NOT NULL, source TEXT NOT NULL,
  received_at INTEGER NOT NULL, PRIMARY KEY(order_id,trade_id)
);
CREATE TABLE billing_events (
  id INTEGER PRIMARY KEY, order_id TEXT, event TEXT NOT NULL, detail TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE reconciliation (
  order_id TEXT PRIMARY KEY, reason TEXT NOT NULL, updated_at INTEGER NOT NULL, resolved_at INTEGER
);
PRAGMA user_version=5;
