import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

const ts = (name: string) => integer(name, { mode: "timestamp_ms" });

export const customers = sqliteTable("customers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Contacts live in two independent lists: 客户 (customer) and 供应商
  // (supplier). Messages/bills hang off the contact id, so the two lists
  // never mix; rows created before suppliers existed default to customer.
  kind: text("kind", { enum: ["customer", "supplier"] }).notNull().default("customer"),
  name: text("name").notNull(),
  avatarBlobKey: text("avatar_blob_key"),
  avatarColor: text("avatar_color").notNull().default("#07c160"),
  // Legacy column from the removed per-customer 正数/负数 display choice.
  // Amounts now always display as positive whole yuan for every customer;
  // this column is kept only so existing rows need no migration.
  amountSign: text("amount_sign", { enum: ["positive", "negative"] }).notNull().default("positive"),
  remark: text("remark").notNull().default(""),
  deletedAt: ts("deleted_at"),
  isSample: integer("is_sample").notNull().default(0),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerId: integer("customer_id").notNull(),
  businessDate: text("business_date").notNull(),
  role: text("role", { enum: ["user", "system"] }).notNull(),
  kind: text("kind", { enum: ["text", "image", "file", "answer"] }).notNull(),
  content: text("content").notNull().default(""),
  blobKey: text("blob_key"),
  fileName: text("file_name"),
  mimeType: text("mime_type"),
  // Set when the user recalls （撤销） their own message: the chat shows
  // 你撤回了一条消息 and the corresponding bill card is voided.
  recalledAt: ts("recalled_at"),
  isSample: integer("is_sample").notNull().default(0),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
});

export const bills = sqliteTable("bills", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerId: integer("customer_id").notNull(),
  businessDate: text("business_date").notNull(),
  sourceMessageId: integer("source_message_id"),
  // Recognition posts directly: a recognized bill is "confirmed" （已入账）
  // immediately, even when some rows are flagged as problems. "pending"
  // is legacy only (migration 0010 posts those rows); failed/needs_text
  // are cards that could not be recognized at all and await retry/manual
  // entry, and void is a 作废 card (grey, 已作废， counts nowhere, cannot be edited).
  status: text("status", { enum: ["pending", "confirmed", "void", "needs_text", "failed"] })
    .notNull()
    .default("confirmed"),
  rawText: text("raw_text").notNull().default(""),
  aiModel: text("ai_model"),
  aiNote: text("ai_note").notNull().default(""),
  aiError: text("ai_error"),
  // Problems that are not bill rows: fragments that could not be
  // formed into a row, and — while a product list exists — anything
  // that does not match a configured product. The bill detail may only
  // contain configured products （单个产品/套餐）, so unmatched content
  // never becomes an item and never counts; it is only explained in
  // red inside the card until the user picks an existing product and
  // fills a price in 修改账单. Matched-but-uncertain lines (amount
  // unclear/missing) DO become items flagged needsAttention, shown
  // red on a light-red row, amount counted when read, ¥0 when not.
  // One user message = one bill card: these problems live on the card
  // itself (`problems`, a JSON array of {kind, fragment, reason,
  // needed, project?, amountCents?, direction?, category?, rawText?,
  // confidence?, productId?}) — no separate explanation message is
  // ever sent. Bills from before `problems` existed may have
  // uncertainCount > 0 with no stored detail; the card/edit page then
  // shows generic problem rows.
  uncertainCount: integer("uncertain_count").notNull().default(0),
  problems: text("problems").notNull().default(""),
  sourceMessageIds: text("source_message_ids").notNull().default(""),
  isSample: integer("is_sample").notNull().default(0),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
  confirmedAt: ts("confirmed_at"),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
});

export const billItems = sqliteTable("bill_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  billId: integer("bill_id").notNull(),
  project: text("project").notNull(),
  // Product matched at recognition time (null for free recognition when the
  // product list is empty, and for legacy/sample rows). The item keeps the
  // product name in `project`, so deleting/renaming a product never changes
  // historical bills.
  productId: integer("product_id"),
  // Legacy flag: items that matched no product used to post as red
  // rows. Migration 0011 moved them off the bill into `problems`
  // (explained in red, not counted), so new recognition never sets
  // this; the column is kept for existing rows/history.
  unmatchedProduct: integer("unmatched_product").notNull().default(0),
  category: text("category").notNull().default("其他"),
  quantityMilli: integer("quantity_milli"),
  unitPriceCents: integer("unit_price_cents"),
  amountCents: integer("amount_cents"),
  direction: text("direction", { enum: ["expense", "income"] }).notNull().default("expense"),
  rawText: text("raw_text").notNull().default(""),
  confidence: integer("confidence").notNull().default(90),
  needsAttention: integer("needs_attention").notNull().default(0),
  note: text("note").notNull().default(""),
  amountMismatch: integer("amount_mismatch").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const billEdits = sqliteTable("bill_edits", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  billId: integer("bill_id").notNull(),
  summary: text("summary").notNull(),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
});

export const settlements = sqliteTable("settlements", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerId: integer("customer_id").notNull(),
  amountCents: integer("amount_cents").notNull(),
  settleDate: text("settle_date").notNull(),
  remark: text("remark").notNull().default(""),
  isSample: integer("is_sample").notNull().default(0),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
});

export const categories = sqliteTable("categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  keywords: text("keywords").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  isPreset: integer("is_preset").notNull().default(0),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
});

// Products the AI may pick from during recognition, shared by 客户 and
// 供应商. A 套餐 (package) is just another product — one bill item, never
// split into its parts. Products deliberately have NO price: amounts always
// come from the price quoted in the chat. A package's 包含 is chosen by
// ticking existing single products: `containsProductIds` holds their ids
// (JSON array), and `contains` mirrors their names joined with 、 for
// display/search/AI context. Packages created before ticking existed may
// have only hand-written `contains` text and no ids; that text is kept
// and displayed as-is until the package is re-saved with ticked products.
export const products = sqliteTable("products", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["single", "package"] }).notNull().default("single"),
  contains: text("contains").notNull().default(""),
  containsProductIds: text("contains_product_ids").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: ts("created_at").notNull().$defaultFn(() => new Date()),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
