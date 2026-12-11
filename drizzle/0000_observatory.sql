CREATE TABLE kv (k TEXT PRIMARY KEY, value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE company (code TEXT PRIMARY KEY, meta TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
--> statement-breakpoint
CREATE TABLE obs (code TEXT PRIMARY KEY REFERENCES company(code), brief TEXT NOT NULL, detail TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE rules (version INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE research (code TEXT PRIMARY KEY REFERENCES company(code), note TEXT NOT NULL, watch INTEGER NOT NULL, review TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE reports (id TEXT PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, version INTEGER NOT NULL, rows TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE jobs (id TEXT PRIMARY KEY, kind TEXT NOT NULL, at TEXT NOT NULL, state TEXT NOT NULL, cursor INTEGER NOT NULL DEFAULT 0, message TEXT NOT NULL, lease TEXT, until_time INTEGER);
--> statement-breakpoint
CREATE TABLE notice (id TEXT PRIMARY KEY, at TEXT NOT NULL, title TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0);
