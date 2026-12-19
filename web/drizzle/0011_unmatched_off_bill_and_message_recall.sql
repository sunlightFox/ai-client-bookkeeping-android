ALTER TABLE messages ADD COLUMN recalled_at INTEGER;
--> statement-breakpoint
INSERT INTO bill_edits (bill_id, summary, created_at)
SELECT DISTINCT bill_id, '不在产品列表的内容已移出账单明细，未计入总数，可点修改选择已有产品', (SELECT updated_at FROM bills WHERE bills.id = bill_items.bill_id)
FROM bill_items
WHERE unmatched_product = 1;
--> statement-breakpoint
UPDATE bills
SET problems = (
  SELECT json_group_array(json(value)) FROM (
    SELECT value FROM json_each(CASE WHEN bills.problems = '' THEN '[]' ELSE bills.problems END)
    UNION ALL
    SELECT json_object(
      'kind', 'unmatched',
      'fragment', project,
      'reason', '「' || project || '」不在产品列表，未计入；如需记账请先在产品设置添加，或点修改选择已有产品',
      'needed', '请点修改选择已有产品并填写价格，或删除该条',
      'project', project,
      'amountCents', amount_cents,
      'direction', direction,
      'category', category,
      'rawText', raw_text,
      'confidence', confidence
    ) FROM bill_items WHERE bill_items.bill_id = bills.id AND unmatched_product = 1
  )
)
WHERE EXISTS (SELECT 1 FROM bill_items WHERE bill_items.bill_id = bills.id AND unmatched_product = 1);
--> statement-breakpoint
UPDATE bills
SET uncertain_count = json_array_length(CASE WHEN problems = '' THEN '[]' ELSE problems END)
WHERE EXISTS (SELECT 1 FROM bill_items WHERE bill_items.bill_id = bills.id AND unmatched_product = 1);
--> statement-breakpoint
DELETE FROM bill_items WHERE unmatched_product = 1;
