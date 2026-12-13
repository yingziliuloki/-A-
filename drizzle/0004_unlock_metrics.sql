CREATE TABLE unlock_metric (
  code TEXT PRIMARY KEY,
  checked_day TEXT NOT NULL,
  payload TEXT NOT NULL,
  retry_at INTEGER NOT NULL DEFAULT 0
);
