DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  avatar_blob_key TEXT,
  avatar_color TEXT NOT NULL DEFAULT '#07c160',
  remark TEXT NOT NULL DEFAULT '',
  deleted_at INTEGER,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  business_date TEXT NOT NULL,
  role TEXT NOT NULL,
  kind TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  blob_key TEXT,
  file_name TEXT,
  mime_type TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  business_date TEXT NOT NULL,
  source_message_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  raw_text TEXT NOT NULL DEFAULT '',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE bill_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_id INTEGER NOT NULL,
  project TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '其他',
  quantity_milli INTEGER,
  unit_price_cents INTEGER,
  amount_cents INTEGER,
  direction TEXT NOT NULL DEFAULT 'expense',
  raw_text TEXT NOT NULL DEFAULT '',
  confidence INTEGER NOT NULL DEFAULT 90,
  needs_attention INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE bill_edits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_id INTEGER NOT NULL,
  summary TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  amount_cents INTEGER NOT NULL,
  settle_date TEXT NOT NULL,
  remark TEXT NOT NULL DEFAULT '',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  keywords TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_preset INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_messages_customer_date ON messages (customer_id, business_date);
--> statement-breakpoint
CREATE INDEX idx_bills_customer_date ON bills (customer_id, business_date);
--> statement-breakpoint
CREATE INDEX idx_bill_items_bill ON bill_items (bill_id);
--> statement-breakpoint
CREATE INDEX idx_settlements_customer ON settlements (customer_id);
