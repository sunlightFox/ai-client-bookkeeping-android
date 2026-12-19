ALTER TABLE bills ADD COLUMN problems TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
DELETE FROM messages
WHERE role = 'system'
  AND kind = 'answer'
  AND (
    instr(content, '处没识别清楚，未计入账单：') > 0
    OR instr(content, '处没识别清楚，未生成账单：') > 0
    OR instr(content, '条需要补齐后才能确认入账') > 0
    OR instr(content, '这条内容没识别清楚，未生成账单') > 0
  );
