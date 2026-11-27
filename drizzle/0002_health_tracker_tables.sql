DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE food_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  name TEXT NOT NULL,
  calories INTEGER NOT NULL,
  meal TEXT NOT NULL DEFAULT 'snack',
  note TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE step_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  steps INTEGER NOT NULL,
  source TEXT,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE settings (
  id INTEGER PRIMARY KEY,
  calorie_goal INTEGER NOT NULL DEFAULT 2000,
  step_goal INTEGER NOT NULL DEFAULT 10000
);
