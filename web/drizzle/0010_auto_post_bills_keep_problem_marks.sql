INSERT INTO bill_edits (bill_id, summary, created_at)
SELECT id, '默认直接入账：历史待确认账单已入账，问题行保留标红', updated_at
FROM bills
WHERE status = 'pending';
--> statement-breakpoint
UPDATE bills
SET status = 'confirmed',
    confirmed_at = COALESCE(confirmed_at, updated_at),
    updated_at = updated_at
WHERE status = 'pending';
