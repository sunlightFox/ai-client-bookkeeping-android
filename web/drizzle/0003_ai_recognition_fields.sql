ALTER TABLE bills ADD COLUMN ai_model TEXT;
--> statement-breakpoint
ALTER TABLE bills ADD COLUMN ai_note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE bills ADD COLUMN ai_error TEXT;
--> statement-breakpoint
ALTER TABLE bills ADD COLUMN source_message_ids TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE bill_items ADD COLUMN note TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE bill_items ADD COLUMN amount_mismatch INTEGER NOT NULL DEFAULT 0;
