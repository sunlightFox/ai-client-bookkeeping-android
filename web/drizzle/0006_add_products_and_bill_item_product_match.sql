CREATE TABLE products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'single',
  contains TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
ALTER TABLE bill_items ADD COLUMN product_id INTEGER;
--> statement-breakpoint
ALTER TABLE bill_items ADD COLUMN unmatched_product INTEGER NOT NULL DEFAULT 0;
