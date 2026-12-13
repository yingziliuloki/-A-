CREATE TABLE cloud_item (
  run TEXT NOT NULL,
  code TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  ready_at INTEGER NOT NULL DEFAULT 0,
  attempt INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(run, code)
);
CREATE TABLE cloud_catalog (
  scope TEXT NOT NULL, exchange TEXT NOT NULL, page INTEGER NOT NULL,
  more INTEGER NOT NULL, items TEXT NOT NULL,
  PRIMARY KEY(scope, exchange, page)
);
