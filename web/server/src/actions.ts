// AI 智能客户记账 — server actions.
// Every recognition (text, image, mixed, retry, query) calls the model the
// user selected in 设置 → 大模型： the Muse built-in multimodal AI via
// ctx.inference (default), or a user-configured OpenAI-compatible model.
// There is no rule/regex/keyword parsing fallback and no silent switch
// between models; failures surface as a failed card with a retry button.
import { defineAction, InferenceSchemaError, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as schema from "./schema";

type Db = ReturnType<Ctx["db"]>;
type CustomerRow = typeof schema.customers.$inferSelect;
type BillRow = typeof schema.bills.$inferSelect;
type ItemRow = typeof schema.billItems.$inferSelect;
type ProductRow = typeof schema.products.$inferSelect;

const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const dateField = z.string().regex(dateRe, "日期格式应为 YYYY-MM-DD");
const uploadField = z.object({
  dataBase64: z.string().min(1).max(12_000_000),
  mimeType: z.string().min(1).max(100),
  fileName: z.string().max(200).default(""),
});

const customerSchema = z.object({
  id: z.number(),
  kind: z.enum(["customer", "supplier"]),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  avatarColor: z.string(),
  remark: z.string(),
  deleted: z.boolean(),
  isSample: z.boolean(),
  createdAt: z.string(),
});
const itemSchema = z.object({
  id: z.number(),
  project: z.string(),
  productId: z.number().nullable(),
  unmatchedProduct: z.boolean(),
  category: z.string(),
  quantity: z.number().nullable(),
  unitPriceCents: z.number().nullable(),
  amountCents: z.number().nullable(),
  direction: z.enum(["expense", "income"]),
  rawText: z.string(),
  confidence: z.number(),
  needsAttention: z.boolean(),
  note: z.string(),
  amountMismatch: z.boolean(),
});
const billSchema = z.object({
  id: z.number(),
  customerId: z.number(),
  customerName: z.string(),
  customerKind: z.enum(["customer", "supplier"]),
  customerDeleted: z.boolean(),
  businessDate: z.string(),
  sourceMessageId: z.number().nullable(),
  status: z.enum(["pending", "confirmed", "void", "needs_text", "failed"]),
  rawText: z.string(),
  aiModel: z.string().nullable(),
  aiNote: z.string(),
  aiError: z.string().nullable(),
  sourceMessageIds: z.array(z.number()),
  uncertainCount: z.number(),
  // Problems that are not bill rows, explained in red inside this card
  // (never a separate message): unformable fragments (red ¥0 rows) and
  // content matching no configured product (kind=unmatched — not a
  // detail row, not counted, until an existing product is chosen in
  // 修改账单）. Matched-but-uncertain lines are items instead.
  problems: z.array(
    z.object({
      kind: z.enum(["unmatched", "unformable"]),
      fragment: z.string(),
      reason: z.string(),
      needed: z.string(),
      project: z.string().nullable(),
      amountCents: z.number().nullable(),
      direction: z.enum(["expense", "income"]).nullable(),
      category: z.string().nullable(),
      rawText: z.string().nullable(),
      confidence: z.number().nullable(),
      productId: z.number().nullable(),
    }),
  ),
  isSample: z.boolean(),
  createdAt: z.string(),
  confirmedAt: z.string().nullable(),
  updatedAt: z.string(),
  items: z.array(itemSchema),
  expenseCents: z.number(),
  incomeCents: z.number(),
  netCents: z.number(),
  attentionCount: z.number(),
});
const messageSchema = z.object({
  id: z.number(),
  customerId: z.number(),
  businessDate: z.string(),
  role: z.enum(["user", "system"]),
  kind: z.enum(["text", "image", "file", "answer"]),
  content: z.string(),
  blobUrl: z.string().nullable(),
  fileName: z.string().nullable(),
  mimeType: z.string().nullable(),
  recalledAt: z.string().nullable(),
  createdAt: z.string(),
});
const categorySchema = z.object({
  id: z.number(),
  name: z.string(),
  isPreset: z.boolean(),
});
// Products have no price by design: name + kind （单个产品/套餐）. A
// package's 包含 is the single products ticked for it (containsProductIds
// + resolved containsNames); `contains` is the display text — ticked
// names joined with 、, or legacy hand-written text for old packages.
// Prices always come from the chat quote.
const productSchema = z.object({
  id: z.number(),
  name: z.string(),
  kind: z.enum(["single", "package"]),
  contains: z.string(),
  containsProductIds: z.array(z.number()),
  containsNames: z.array(z.string()),
});
const settlementSchema = z.object({
  id: z.number(),
  customerId: z.number(),
  amountCents: z.number(),
  settleDate: z.string(),
  remark: z.string(),
  isSample: z.boolean(),
  createdAt: z.string(),
});
const okResponse = z.object({ ok: z.literal(true) });

const PRESET_CATEGORIES: string[] = ["餐饮", "交通", "办公", "商品", "服务", "运费", "收入", "其他"];

/**
 * All amounts are whole yuan. Storage stays in cents, but every amount is
 * rounded to the nearest yuan (half up) at the boundaries: recognition,
 * edits, settlements, serialization, aggregation and export. Historical
 * rows with cents are rounded per item before summing, so the displayed
 * items always add up to the displayed totals; stored rows are untouched.
 */
function roundYuanCents(cents: number): number {
  return Math.sign(cents) * Math.round(Math.abs(cents) / 100) * 100;
}

/**
 * Format an amount as a positive whole-yuan value with no sign (¥14,
 * 净额 ¥28). Internal values keep their sign and income/expense direction;
 * only the display drops the sign, for every customer.
 */
function yuan(cents: number): string {
  return `¥${Math.abs(roundYuanCents(cents)) / 100}`;
}

/**
 * Rewrite ¥/元 amounts inside stored AI text to positive whole yuan for
 * display: decimals are rounded and any +/- sign on an amount is dropped,
 * so answers written under the old per-customer sign choice also show
 * positive.
 */
function integerizeAmountText(text: string): string {
  return text
    .replace(
      /(?<!\d)[+-]?\s*([¥￥])\s*[+-]?\s*(\d[\d,]*(?:\.\d+)?)/g,
      (_m, sym: string, num: string) => {
        const value = Number(num.replace(/,/g, ""));
        if (!Number.isFinite(value)) return `${sym}${num}`;
        return `${sym}${Math.round(Math.abs(value))}`;
      },
    )
    .replace(
      /(?<!\d)[+-]?\s*(\d[\d,]*(?:\.\d+)?)\s*元/g,
      (_m, num: string) => {
        const value = Number(num.replace(/,/g, ""));
        if (!Number.isFinite(value)) return `${num}元`;
        return `${Math.round(Math.abs(value))}元`;
      },
    )
    .replace(
      /(净额|总支出|总收入|支出|收入|金额|未结算|已结算|应结|总计|小计)([：:为是\s]{0,4})[+-](\d)/g,
      "$1$2$3",
    );
}

async function getSetting(db: Db, key: string): Promise<string | null> {
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key));
  return row?.value ?? null;
}
async function setSetting(db: Db, key: string, value: string): Promise<void> {
  const existing = await getSetting(db, key);
  if (existing === null) await db.insert(schema.settings).values({ key, value });
  else await db.update(schema.settings).set({ value }).where(eq(schema.settings.key, key));
}

// ---------------------------------------------------------------------------
// 大模型设置 — Muse 内置模型 (default, no configuration) or a custom
// OpenAI-compatible model. The custom API key is stored only in the server
// settings table and never returned to the client (masked form only),
// never written to logs or error messages.
// ---------------------------------------------------------------------------

const BUILTIN_MODEL_LABEL = "Muse 内置模型";

type ModelMode = "builtin" | "custom";

interface ModelConfig {
  mode: ModelMode;
  baseUrl: string;
  apiKey: string;
  modelName: string;
  /** Human label recorded on bills, e.g. Muse 内置模型 / 自定义模型 · gpt-x. */
  label: string;
}

function maskApiKey(apiKey: string): string {
  if (!apiKey) return "";
  if (apiKey.length <= 8) return "****";
  return `${apiKey.slice(0, 3)}****${apiKey.slice(-4)}`;
}

/** Validate and normalize a user-entered OpenAI-compatible base URL. */
function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) throw new Error("请填写接口地址 Base URL");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("接口地址格式不正确，请填写完整的 Base URL，如 https://api.openai.com/v1");
  }
  if (url.protocol !== "https:") {
    throw new Error("接口地址需以 https:// 开头");
  }
  if (url.username || url.password) {
    throw new Error("接口地址里不要包含账号密码，API Key 请填在 API Key 一栏");
  }
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === "::1"
  ) {
    throw new Error("接口地址不能是本机或局域网地址，请填写模型服务商的公网接口地址");
  }
  return trimmed;
}

function chatCompletionsUrl(baseUrl: string): string {
  return baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl}/chat/completions`;
}

async function loadModelConfig(db: Db): Promise<ModelConfig> {
  const mode = (await getSetting(db, "model_mode")) === "custom" ? "custom" : "builtin";
  const baseUrl = (await getSetting(db, "model_base_url")) ?? "";
  const apiKey = (await getSetting(db, "model_api_key")) ?? "";
  const modelName = (await getSetting(db, "model_name")) ?? "";
  return {
    mode,
    baseUrl,
    apiKey,
    modelName,
    label: mode === "custom" ? `自定义模型 · ${modelName || "未命名"}` : BUILTIN_MODEL_LABEL,
  };
}

/** Client-facing model settings: the API key only ever leaves as a mask. */
function publicModelSettings(config: ModelConfig) {
  return {
    mode: config.mode,
    label: config.label,
    baseUrl: config.baseUrl,
    modelName: config.modelName,
    apiKeyMasked: maskApiKey(config.apiKey),
    hasApiKey: config.apiKey.length > 0,
  };
}

const modelSettingsSchema = z.object({
  mode: z.enum(["builtin", "custom"]),
  label: z.string(),
  baseUrl: z.string(),
  modelName: z.string(),
  apiKeyMasked: z.string(),
  hasApiKey: z.boolean(),
});

/**
 * One real chat-completions request to the user's custom model. Throws a
 * readable Chinese error on any failure — callers never fall back to the
 * built-in model or to rule parsing.
 */
async function callCustomModel(
  config: ModelConfig,
  opts: { system?: string; prompt: string; images?: AiImage[]; timeoutMs: number },
): Promise<string> {
  if (!config.baseUrl || !config.modelName || !config.apiKey) {
    throw new Error("自定义模型还没配置完整，请到「设置 → 大模型」填写接口地址、API Key 和模型名称");
  }
  const scrub = (text: string) => text.split(config.apiKey).join("****").slice(0, 300);
  const images = opts.images ?? [];
  const userContent =
    images.length > 0
      ? [
          { type: "text", text: opts.prompt },
          ...images.map((img) => ({
            type: "image_url",
            image_url: { url: `data:${img.mimeType};base64,${img.dataBase64}` },
          })),
        ]
      : opts.prompt;
  const messages = [
    ...(opts.system ? [{ role: "system", content: opts.system }] : []),
    { role: "user", content: userContent },
  ];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  let res: Response;
  try {
    res = await fetch(chatCompletionsUrl(config.baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({ model: config.modelName, messages, temperature: 0, stream: false }),
      signal: controller.signal,
    });
  } catch (e) {
    const reason =
      e instanceof Error && e.name === "AbortError"
        ? "请求超时"
        : e instanceof Error
          ? scrub(e.message)
          : "网络错误";
    throw new Error(`自定义模型调用失败：无法连接接口地址（${reason}），请检查 Base URL 和网络后重试`);
  } finally {
    clearTimeout(timer);
  }

  const bodyText = await res.text().catch(() => "");
  if (!res.ok) {
    let detail = "";
    try {
      const parsed = JSON.parse(bodyText) as { error?: { message?: string } | string; message?: string };
      detail =
        typeof parsed.error === "string" ? parsed.error : (parsed.error?.message ?? parsed.message ?? "");
    } catch {
      detail = bodyText.trimStart().startsWith("<")
        ? "接口返回了网页而不是模型响应，地址可能填错了"
        : bodyText;
    }
    throw new Error(
      `自定义模型调用失败（HTTP ${res.status}）${detail ? `：${scrub(detail)}` : ""}，请检查接口地址、API Key 和模型名称后重试`,
    );
  }

  let data: { choices?: Array<{ message?: { content?: unknown } }> };
  try {
    data = JSON.parse(bodyText) as typeof data;
  } catch {
    throw new Error("自定义模型返回的内容无法解析，请确认该接口是 OpenAI 兼容的 chat/completions 接口");
  }
  const content = data.choices?.[0]?.message?.content;
  if (typeof content === "string" && content.trim()) return content;
  if (Array.isArray(content)) {
    const text = content
      .map((part) =>
        part && typeof part === "object" && "text" in part ? String((part as { text: unknown }).text ?? "") : "",
      )
      .join("");
    if (text.trim()) return text;
  }
  throw new Error("自定义模型没有返回内容，请重试或检查模型名称");
}

async function ensureSeed(ctx: Ctx, today: string): Promise<string> {
  const db = ctx.db<typeof schema>();
  let current = await getSetting(db, "current_date");
  if (!current || !dateRe.test(current)) {
    current = dateRe.test(today) ? today : new Date().toISOString().slice(0, 10);
    await setSetting(db, "current_date", current);
  }
  if ((await getSetting(db, "categories_seeded")) === null) {
    const existing = await db.select().from(schema.categories);
    if (existing.length === 0) {
      await db.insert(schema.categories).values(
        PRESET_CATEGORIES.map((name, i) => ({ name, keywords: "", sortOrder: i, isPreset: 1 })),
      );
    }
    await setSetting(db, "categories_seeded", "1");
  }
  return current;
}

async function blobUrl(ctx: Ctx, key: string | null): Promise<string | null> {
  if (!key) return null;
  try {
    return await ctx.blobs.getUrl(key);
  } catch {
    return null;
  }
}

async function serializeCustomer(ctx: Ctx, c: CustomerRow) {
  return {
    id: c.id,
    kind: c.kind,
    name: c.name,
    avatarUrl: await blobUrl(ctx, c.avatarBlobKey),
    avatarColor: c.avatarColor,
    remark: c.remark,
    deleted: c.deletedAt !== null,
    isSample: c.isSample === 1,
    createdAt: c.createdAt.toISOString(),
  };
}

/**
 * Wording stored before direct posting said problems were 未计入 / had to
 * be fixed 才能确认入账. Bills now post immediately with problem rows
 * flagged red, so normalize that legacy wording on the way out (stored
 * rows themselves are untouched).
 */
function normalizeProblemText(text: string): string {
  return integerizeAmountText(text)
    .replace(/，请在修改里选择产品后才能确认入账/g, "，点修改选择产品改正")
    .replace(/，请在修改里补齐后才能确认入账/g, "，点修改填写价格改正")
    .replace(/补齐后才能确认入账/g, "点修改补齐改正")
    .replace(/后才能确认入账/g, "后改正")
    .replace(/才能确认入账/g, "改正")
    .replace(/未计入账单/g, "已标红待修改")
    .replace(/未计入总数/g, "已标红待修改")
    // 不在产品列表，未计入 / 未计入；如需记账 is current wording
    // (unmatched content is not counted); only legacy bare 未计入
    // becomes 已标红待修改.
    .replace(/(?<!不在产品列表，)未计入(?!；如需记账)/g, "已标红待修改")
    .replace(/待确认/g, "待修改")
    .replace(/需确认/g, "需修改");
}

function serializeItem(i: ItemRow) {
  return {
    id: i.id,
    project: i.project,
    productId: i.productId,
    unmatchedProduct: i.unmatchedProduct === 1,
    category: i.category,
    quantity: i.quantityMilli === null ? null : i.quantityMilli / 1000,
    unitPriceCents: i.unitPriceCents === null ? null : roundYuanCents(i.unitPriceCents),
    amountCents: i.amountCents === null ? null : roundYuanCents(i.amountCents),
    direction: i.direction,
    rawText: i.rawText,
    confidence: i.confidence,
    needsAttention: i.needsAttention === 1,
    note: normalizeProblemText(i.note),
    amountMismatch: i.amountMismatch === 1,
  };
}

function billTotals(items: ItemRow[]) {
  let expense = 0;
  let income = 0;
  let attention = 0;
  for (const i of items) {
    if (i.amountCents === null || i.needsAttention === 1) attention += 1;
    if (i.amountCents !== null) {
      if (i.direction === "income") income += roundYuanCents(i.amountCents);
      else expense += roundYuanCents(i.amountCents);
    }
  }
  return { expenseCents: expense, incomeCents: income, netCents: income - expense, attentionCount: attention };
}

interface BillProblem {
  kind: "unmatched" | "unformable";
  fragment: string;
  reason: string;
  needed: string;
  /** Original wording for unmatched content, prefilled in 修改账单. */
  project: string | null;
  /** Quoted amount for unmatched content (not counted until fixed). */
  amountCents: number | null;
  direction: "expense" | "income" | null;
  category: string | null;
  rawText: string | null;
  confidence: number | null;
  /** Product the user already picked in 修改账单 but has not priced yet. */
  productId: number | null;
}

/** Uncertain places stored on the bill (JSON array text); [] when none/legacy. */
function parseProblems(b: BillRow): BillProblem[] {
  if (!b.problems) return [];
  try {
    const parsed = JSON.parse(b.problems) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p): p is Record<string, unknown> => p !== null && typeof p === "object")
      .map((p) => ({
        kind: p.kind === "unmatched" ? ("unmatched" as const) : ("unformable" as const),
        fragment: typeof p.fragment === "string" ? p.fragment : "",
        reason: typeof p.reason === "string" ? normalizeProblemText(p.reason) : "",
        needed: typeof p.needed === "string" ? normalizeProblemText(p.needed) : "",
        project: typeof p.project === "string" ? p.project : null,
        amountCents: typeof p.amountCents === "number" ? roundYuanCents(p.amountCents) : null,
        direction:
          p.direction === "income" ? ("income" as const) : p.direction === "expense" ? ("expense" as const) : null,
        category: typeof p.category === "string" ? p.category : null,
        rawText: typeof p.rawText === "string" ? p.rawText : null,
        confidence: typeof p.confidence === "number" ? p.confidence : null,
        productId: typeof p.productId === "number" ? p.productId : null,
      }))
      .filter((p) => p.fragment || p.reason);
  } catch {
    return [];
  }
}

/** A row that must stand out red until fixed in 修改账单. */
function itemHasProblem(i: ItemRow): boolean {
  return i.needsAttention === 1 || i.unmatchedProduct === 1 || i.amountCents === null || i.amountMismatch === 1;
}

/**
 * How many problem rows/places a bill carries: flagged items plus
 * unformable fragments (stored problems, or the legacy generic count).
 * A failed / not-yet-recognized card counts as one problem card.
 */
function billProblemCount(b: BillRow, items: ItemRow[]): number {
  if (b.status === "void") return 0;
  const itemProblems = items.filter(itemHasProblem).length;
  const fragmentProblems = Math.max(parseProblems(b).length, b.uncertainCount);
  const total = itemProblems + fragmentProblems;
  if (total > 0) return total;
  return b.status === "failed" || b.status === "needs_text" ? 1 : 0;
}

/** Posted bills count in every total; legacy pending rows post too. */
function isPosted(b: BillRow): boolean {
  return b.status === "confirmed" || b.status === "pending";
}

function serializeBill(b: BillRow, items: ItemRow[], customer: CustomerRow | undefined) {
  const t = billTotals(items);
  return {
    id: b.id,
    customerId: b.customerId,
    customerName: customer?.name ?? "已删除联系人",
    customerKind: customer?.kind ?? "customer",
    customerDeleted: !customer || customer.deletedAt !== null,
    businessDate: b.businessDate,
    sourceMessageId: b.sourceMessageId,
    status: b.status,
    rawText: b.rawText,
    aiModel: b.aiModel,
    aiNote: normalizeProblemText(b.aiNote),
    aiError: b.aiError,
    sourceMessageIds: b.sourceMessageIds
      ? b.sourceMessageIds.split(",").map(Number).filter((n) => Number.isFinite(n) && n > 0)
      : b.sourceMessageId
        ? [b.sourceMessageId]
        : [],
    uncertainCount: b.uncertainCount,
    problems: parseProblems(b),
    isSample: b.isSample === 1,
    createdAt: b.createdAt.toISOString(),
    confirmedAt: b.confirmedAt?.toISOString() ?? null,
    updatedAt: b.updatedAt.toISOString(),
    items: items.map((i) => serializeItem(i)),
    ...t,
    attentionCount: billProblemCount(b, items),
  };
}

async function loadBills(ctx: Ctx, where: ReturnType<typeof and> | ReturnType<typeof eq>) {
  const db = ctx.db<typeof schema>();
  const bills = await db.select().from(schema.bills).where(where).orderBy(asc(schema.bills.createdAt), asc(schema.bills.id));
  if (bills.length === 0) return { bills, itemsByBill: new Map<number, ItemRow[]>() };
  const items = await db
    .select()
    .from(schema.billItems)
    .where(inArray(schema.billItems.billId, bills.map((b) => b.id)))
    .orderBy(asc(schema.billItems.sortOrder), asc(schema.billItems.id));
  const itemsByBill = new Map<number, ItemRow[]>();
  for (const i of items) {
    const list = itemsByBill.get(i.billId) ?? [];
    list.push(i);
    itemsByBill.set(i.billId, list);
  }
  return { bills, itemsByBill };
}

async function loadProducts(db: Db): Promise<ProductRow[]> {
  return db
    .select()
    .from(schema.products)
    .orderBy(asc(schema.products.sortOrder), asc(schema.products.id));
}

/** Ticked single-product ids stored on a package (JSON array text). */
function parseContainsIds(p: ProductRow): number[] {
  if (!p.containsProductIds) return [];
  try {
    const parsed = JSON.parse(p.containsProductIds) as unknown;
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((v): v is number => Number.isInteger(v) && v > 0))];
  } catch {
    return [];
  }
}

/**
 * The single products a package contains, resolved against the current
 * product list: deleted or no-longer-single products never appear.
 */
function containedProducts(p: ProductRow, all: ProductRow[]): ProductRow[] {
  if (p.kind !== "package") return [];
  const byId = new Map(all.map((x) => [x.id, x]));
  return parseContainsIds(p)
    .map((id) => byId.get(id))
    .filter((x): x is ProductRow => x !== undefined && x.kind === "single" && x.id !== p.id);
}

/**
 * Display text for a package's 包含： ticked product names joined with 、;
 * legacy hand-written text only when nothing was ever ticked.
 */
function packageContainsText(p: ProductRow, all: ProductRow[]): string {
  if (p.kind !== "package") return "";
  const names = containedProducts(p, all).map((x) => x.name);
  if (names.length > 0) return names.join("、");
  return parseContainsIds(p).length > 0 ? "" : p.contains.trim();
}

function serializeProduct(p: ProductRow, all: ProductRow[]) {
  const contained = containedProducts(p, all);
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    contains: packageContainsText(p, all),
    containsProductIds: contained.map((x) => x.id),
    containsNames: contained.map((x) => x.name),
  };
}

/**
 * Keep every package's stored 包含 consistent after a product change:
 * drop ids that no longer resolve to a single product (deleted, or turned
 * into a package) and refresh the mirrored name text. Legacy hand-written
 * text on packages with no ticked ids is left untouched. Historical bills
 * are never touched — they keep their own item names and amounts.
 */
async function syncPackageContains(db: Db): Promise<void> {
  const all = await loadProducts(db);
  for (const p of all) {
    if (p.kind !== "package") continue;
    const ids = parseContainsIds(p);
    if (ids.length === 0) continue;
    const contained = containedProducts(p, all);
    const nextIds = contained.map((x) => x.id);
    const nextContains = contained.map((x) => x.name).join("、");
    if (JSON.stringify(nextIds) !== JSON.stringify(ids) || nextContains !== p.contains) {
      await db
        .update(schema.products)
        .set({
          containsProductIds: JSON.stringify(nextIds),
          contains: nextContains,
          updatedAt: new Date(),
        })
        .where(eq(schema.products.id, p.id));
    }
  }
}

async function customerMap(db: Db): Promise<Map<number, CustomerRow>> {
  const rows = await db.select().from(schema.customers);
  return new Map(rows.map((c) => [c.id, c]));
}

/** Posted net (income - expense) across all dates, per customer. */
async function confirmedNetByCustomer(db: Db): Promise<Map<number, number>> {
  const bills = await db.select().from(schema.bills).where(inArray(schema.bills.status, ["confirmed", "pending"]));
  const result = new Map<number, number>();
  if (bills.length === 0) return result;
  const items = await db
    .select()
    .from(schema.billItems)
    .where(inArray(schema.billItems.billId, bills.map((b) => b.id)));
  const billCustomer = new Map(bills.map((b) => [b.id, b.customerId]));
  for (const i of items) {
    if (i.amountCents === null) continue;
    const cid = billCustomer.get(i.billId);
    if (cid === undefined) continue;
    const delta = i.direction === "income" ? roundYuanCents(i.amountCents) : -roundYuanCents(i.amountCents);
    result.set(cid, (result.get(cid) ?? 0) + delta);
  }
  return result;
}

async function settledByCustomer(db: Db): Promise<Map<number, number>> {
  const rows = await db.select().from(schema.settlements);
  const result = new Map<number, number>();
  for (const s of rows) result.set(s.customerId, (result.get(s.customerId) ?? 0) + roundYuanCents(s.amountCents));
  return result;
}

async function unsettledTotalCents(db: Db): Promise<number> {
  const net = await confirmedNetByCustomer(db);
  const settled = await settledByCustomer(db);
  let total = 0;
  for (const [cid, n] of net) total += n - (settled.get(cid) ?? 0);
  for (const [cid, s] of settled) if (!net.has(cid)) total -= s;
  return total;
}

async function logEdit(db: Db, billId: number, summary: string): Promise<void> {
  await db.insert(schema.billEdits).values({ billId, summary });
}

async function storeUpload(ctx: Ctx, prefix: string, upload: z.infer<typeof uploadField>): Promise<string> {
  const ext = upload.mimeType.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin";
  const key = `${prefix}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  await ctx.blobs.put(key, Buffer.from(upload.dataBase64, "base64"), { contentType: upload.mimeType });
  return key;
}

function kindLabel(kind: "customer" | "supplier"): string {
  return kind === "supplier" ? "供应商" : "客户";
}

async function requireCustomer(db: Db, id: number): Promise<CustomerRow> {
  const [row] = await db.select().from(schema.customers).where(eq(schema.customers.id, id));
  if (!row) throw new Error("联系人不存在，可能已被删除");
  return row;
}

// ---------------------------------------------------------------------------
// AI recognition engine — every recognition goes through the model chosen
// in 设置 → 大模型 (Muse built-in via ctx.inference, or the user's custom
// OpenAI-compatible model). There is deliberately NO rule/regex/keyword
// parsing fallback and no silent switch between models: if the call fails,
// the bill card shows the failure reason and a retry button instead of a
// fabricated result. Program code only does arithmetic (integer cents) on
// numbers the model extracted, and aggregates real database rows for
// query answers.
// ---------------------------------------------------------------------------

interface AiItem {
  project: string;
  productId: number | null;
  unmatchedProduct: boolean;
  category: string;
  quantityMilli: number | null;
  unitPriceCents: number | null;
  amountCents: number | null;
  direction: "expense" | "income";
  rawText: string;
  confidence: number;
  needsAttention: boolean;
  note: string;
  amountMismatch: boolean;
}

/**
 * A problem that is not a bill row: an unformable fragment (red ¥0
 * row), or content matching no configured product (kind=unmatched —
 * explained in red inside the card, not a detail row, not counted).
 */
type AiUncertainty = BillProblem;

interface AiResult {
  intent: "bill" | "query" | "chat";
  reply: string;
  queryScope: "current_customer" | "all_customers" | null;
  summary: string;
  items: AiItem[];
  uncertainties: AiUncertainty[];
}

interface AiImage {
  dataBase64: string;
  mimeType: "image/jpeg" | "image/png";
  fileName: string;
}

const aiOutputSchema = z.object({
  intent: z.enum(["bill", "query", "chat"]),
  reply: z.string().max(2000),
  queryScope: z.enum(["current_customer", "all_customers"]).nullable(),
  summary: z.string().max(500),
  items: z
    .array(
      z.object({
        project: z.string().min(1).max(80),
        // Exact product name chosen from the product list, or null when the
        // item is not in the list / not certainly matched (or no products
        // are configured). Optional so a custom model omitting it yields
        // red problem items, not a failure.
        productName: z.string().max(80).nullable().optional().default(null),
        category: z.string().min(1).max(40),
        quantity: z.number().positive().max(1_000_000).nullable(),
        unitPriceYuan: z.number().min(0).max(100_000_000).nullable(),
        amountYuan: z.number().min(0).max(100_000_000).nullable(),
        direction: z.enum(["expense", "income"]),
        rawText: z.string().max(500),
        confidence: z.number().min(0).max(100),
        needsAttention: z.boolean(),
        note: z.string().max(300),
        // Every item must declare its certainty and quote its verbatim
        // evidence. Uncertain lines still post directly, flagged as red
        // problem rows with the specific reason; omitting the judgement
        // counts as uncertain. Nothing is guessed to fill a gap: an
        // amount that cannot be read as one specific value stays null
        // and posts as ¥0 until the user fixes it.
        certainty: z.enum(["certain", "uncertain"]).optional().default("uncertain"),
        evidence: z.string().max(500).optional().default(""),
        uncertaintyReason: z.string().max(500).optional().default(""),
      }),
    )
    .max(200),
  // Places that could not even be formed into a row: explained inside
  // the one bill card for this message as red ¥0 problem rows.
  uncertainties: z
    .array(
      z.object({
        fragment: z.string().max(500).optional().default(""),
        reason: z.string().max(500).optional().default(""),
        needed: z.string().max(300).optional().default(""),
      }),
    )
    .max(100)
    .optional()
    .default([]),
});

function aiErrorMessage(e: unknown): string {
  if (InferenceSchemaError.is(e)) return "AI 返回的结果格式异常，请点「重试」再识别一次";
  const msg = e instanceof Error && e.message ? e.message : "未知错误";
  // Custom-model errors already say exactly what failed; don't wrap them.
  if (msg.startsWith("自定义模型")) return msg.slice(0, 400);
  return `AI 调用失败：${msg.slice(0, 300)}`;
}

/**
 * Custom OpenAI-compatible models have no structured-output guarantee, so
 * the reply shape is spelled out and validated with the same zod schema
 * the built-in model is constrained by.
 */
const CUSTOM_JSON_INSTRUCTION = `

输出格式（必须严格遵守）：只输出一个 JSON 对象，不要输出任何解释文字，不要用代码块包裹。字段如下：
{"intent":"bill|query|chat","reply":"字符串","queryScope":"current_customer|all_customers|null","summary":"字符串","items":[{"project":"字符串","productName":"字符串或null","category":"字符串","quantity":数字或null,"unitPriceYuan":数字或null,"amountYuan":整数或null,"direction":"expense|income","rawText":"字符串","confidence":0到100的数字,"needsAttention":true或false,"note":"字符串","certainty":"certain|uncertain","evidence":"原文片段","uncertaintyReason":"字符串"}],"uncertainties":[{"fragment":"原文片段","reason":"没识别清楚的具体原因","needed":"需要用户补充什么"}]}
queryScope 没有时填 null（不要加引号）；productName 不在产品列表或没有产品列表时填 null（不要加引号）；items 没有账目时填空数组 []；uncertainties 没有不确定内容时填空数组 []。能形成一行的账目都放进 items（包括识别不确定的行，certainty 填 uncertain 并写清 uncertaintyReason，已匹配产品的行会标红直接入账；对应不上产品的系统只在卡内红字说明未计入、不进明细）；每条必须填 certainty 和 evidence（依据的原文片段）；只有连项目和金额都形成不了一行的内容才写进 uncertainties 并写清具体原因。`;

function parseCustomRecognition(content: string): z.infer<typeof aiOutputSchema> {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("自定义模型返回的结果格式异常，请点「重试」再识别一次，或检查该模型能否按要求输出 JSON");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content.slice(start, end + 1));
  } catch {
    throw new Error("自定义模型返回的结果格式异常，请点「重试」再识别一次，或检查该模型能否按要求输出 JSON");
  }
  const result = aiOutputSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error("自定义模型返回的结果格式异常，请点「重试」再识别一次，或检查该模型能否按要求输出 JSON");
  }
  return result.data;
}

const AI_SYSTEM_PROMPT = `你是一个通用客户记账助手，负责理解用户发来的文字和/或图片，把其中的账目拆成结构化明细。你只做通用记账（收入/支出），不做任何投注、赔付类计算。

判断 intent：
- bill：内容包含账目（花了多少钱、收到多少钱、买了什么、清单、账单图片、聊天截图里的账目等），或者看起来是账目但识别不出来。把每一行账拆成一条 item，不要合并不同项目；识别不确定但能形成一行的照常放进 items 并标 uncertain（系统会把该行标红、直接入账，用户点修改改正）；只有连项目和金额都形成不了一行的内容才写进 uncertainties。全部识别不出来时 intent 仍用 bill、items 返回空数组、uncertainties 写清原因。
- query：用户在提问查询账目（如“今天这个客户有多少账”“哪些有问题还没改”“统计各分类金额”“全部客户总共多少”）。items 和 uncertainties 返回空数组，queryScope 判断是问当前客户（current_customer）还是全部客户（all_customers），reply 留空（系统会结合数据库真实数据另行回答）。
- chat：既不是账目也不是查询（如打招呼、闲聊、图片里没有任何账目迹象）。items 和 uncertainties 返回空数组，reply 用简短中文引导用户发送账目文字或图片。

严谨原则（最重要）：不猜测、不编造。已确定对应到产品的行，金额/数量/单价/方向不确定时照常放进 items，certainty 填 uncertain、uncertaintyReason 写清具体原因，系统把整行标红并直接入账，用户点修改改正；能读出的具体金额照常填 amountYuan 并计入总数，金额看不清/像多个可能值/没有报价时 amountYuan 填 null（暂按 ¥0 入账），绝对不要在几个可能值里猜一个。但账上只能出现设置好的产品：产品对应不唯一、对应不上或不在产品列表时 productName 填 null、project 保留原文说法，不要硬凑——这类内容系统不会放进账单明细、不会计入总数，只在卡片内红字说明未计入，等用户点修改选择已有产品。

识别规则：
- 理解口语和中文数字：一百=100，三百二=320，三百二十=320，四十五=45，两千=2000，一万五=15000，八块五=8.5元。金额单位默认是元；出现“万/千”要换算成元。
- 金额一律整数元，不带小数：amountYuan 输出整数。原文或图片里带小数的金额（如 46.5、八块五）四舍五入为整数（47、9）再输出；数量×单价的结果同样四舍五入为整数（如 3 箱每箱 46.5 元，总额 139.5 四舍五入为 140）。unitPriceYuan 原样填写原文单价（可以带小数，如 46.5），系统会取整显示；amountYuan 必须按数量×原始单价计算后四舍五入为整数，不要用取整后的单价反推总额。summary 和 reply 里提到金额也只用整数元，不要写小数位；所有金额一律写正数、不带正负号（如 ¥14、净额 ¥28），不要写 - 号或 + 号。
- direction：花钱、付款、支出为 expense；收到、收款、到账、退款、收入为 income。根据语义判断，不要只看单个词。
- category：只能从系统给出的分类清单中选一个最贴切的；实在不确定选“其他”（如果清单里有）。
- quantity / unitPriceYuan / amountYuan：原文或图片里明确出现才填，没有就填 null，不要猜。amountYuan 是这一条的总金额（元）。如果只有数量和单价、没有总金额，amountYuan 填 null，系统会用数量×单价复算。
- project：简洁的项目名，如“请客户吃饭”“打车”“尾款”“苹果”。不要把客户名、日期当项目。系统给出产品列表时，project 填聊天里的原始说法，productName 按下面产品规则填；没有产品列表时 productName 一律填 null。
- 产品规则（系统给出产品列表时必须遵守）：产品列表是唯一可选的产品集合，单个产品和套餐都算产品，套餐作为一条明细出现、不要拆成组成单品（除非聊天明确把组成单品分开报价，那时按分开的条目逐条识别）；套餐金额取聊天里的整套报价，不要按包含的单品拆分或估算。每条明细的 productName 只能从产品列表里选、必须用产品原名，不能自创产品名；聊天里的简称、别名、口语说法由你理解语义后对应到列表中的产品，但只能在能确定对应到唯一一个产品时才选；对应到多个候选、或说法含糊无法确定是哪个产品时，不要选：productName 填 null，certainty 填 uncertain，uncertaintyReason 列出候选，系统只在卡内红字说明未计入、不进明细，等用户点修改选择已有产品。聊天中明确写了产品列表里没有的东西（名称本身看得清、只是不在列表）时，不要硬凑到某个产品，也不要丢弃：该条照常返回，project 填原文名称，productName 填 null，needsAttention 设为 true，note 写清“「原文名称」不在产品列表”，系统只在卡内红字说明未计入、不进明细、不计入总数。产品没有预设价格，金额只能取聊天文字/图片中的报价；聊天明确没报价的明细 amountYuan 填 null（暂按 ¥0 入账并标红），绝对不要用任何预设或猜测价格补。
- certainty / evidence / uncertaintyReason：每条 item 必须给出确定性判断和依据。certainty 只有在产品（或项目）、金额、数量、单价、方向都确定时才填 certain：金额确定是指原文明确报价且只有一个可能值，或者明确没有报价（amountYuan=null 的缺金额条目，缺金额本身会标红）；数量、单价没写填 null 不算不确定，写了但看不清或含糊才算不确定。evidence 填这条账目依据的原文片段（文字照抄原文；图片抄录图中该行文字），不能为空。uncertaintyReason 在 certain 时填空字符串；uncertain 时具体写清哪部分不确定、为什么（如“图片右下角金额模糊，看不清是 25 还是 28”“产品说法对应到苹果和苹果汁两个候选，无法确定”）。已匹配产品但金额等不确定的行照常进 items 标红入账；对应不上产品的不进明细（productName 填 null 并说明原因）。不要因为不确定就丢弃。
- uncertainties：只放连项目和金额都形成不了一行的内容（如整段文字/图片完全看不清、只有零碎符号），每处一条：fragment 填原文片段（图片填抄录的片段并注明位置），reason 具体写清为什么形成不了一行，needed 写清用户点账单卡片「修改」后要补什么（如“请点修改选择产品并填写价格，或删除该条”），不要让用户重发消息。不要只写“识别失败”这类空话。能形成一行的内容一律进 items（不确定就标 uncertain），不要在 items 和 uncertainties 里重复同一处。
- rawText：这条账目对应的原始文字片段；图片识别时抄录图片中该行的文字。
- confidence：0-100，你对这条识别的把握。certain 的明细 confidence 应在 70 以上；把握低于 70 的 certainty 填 uncertain 并在 uncertaintyReason 说明原因；已匹配产品的行标红入账，对应不上产品的不进明细。needsAttention 用于需要用户改正的条目（识别不确定、缺金额、不在产品列表），note 写清具体原因；确定且完整的明细 needsAttention 填 false、note 填空字符串。
- 缺金额的账目（产品看得清、原文明确没报价）保留成一条 item（amountYuan=null，needsAttention=true，note 写“原文没有报价金额，缺金额”），暂按 ¥0 入账并标红，不要丢弃，也不要编造金额；金额写了却看不清、或像多个可能值的，同样保留成一条 item：amountYuan 填 null、certainty 填 uncertain、uncertaintyReason 写清看不清的原因和可能的读数，暂按 ¥0 标红入账，不要猜一个金额。
- 图片：仔细看图，聊天截图只提取账目相关内容，忽略无关对话；手写、账单照片、长截图、多张图片都要逐行提取。图片模糊、遮挡、截断导致某行看不清时，该行照常进 items 并标 uncertain、注明位置和原因（金额读不出具体值就填 null 暂按 ¥0），看得清的行正常进 items；只有整行完全形成不了才写进 uncertainties。图片里没有任何账目迹象时 intent 用 chat 并在 reply 说明；像账目但看不清时 intent 用 bill、uncertainties 说明。
- 时间词（如“昨天”）不改变记账日期归属，但在 summary 里提醒一句即可。
- summary：一句话说明本次识别结果；有问题时写清有几处标红说明待修改（已匹配的已直接入账，不在产品列表的未计入）。`;

async function recognizeWithAi(
  ctx: Ctx,
  opts: {
    model: ModelConfig;
    customerName: string;
    customerKind: "customer" | "supplier";
    date: string;
    categories: string[];
    products: ProductRow[];
    text: string;
    images: AiImage[];
  },
): Promise<AiResult> {
  // A package's 包含 in the model context is its ticked single-product
  // names (legacy hand-written text only for old packages). The package
  // still records as one item at the whole-set quoted price.
  const productLines = opts.products.map((p) => {
    const contains = packageContainsText(p, opts.products);
    return `- ${p.name}（${p.kind === "package" ? "套餐" : "单个产品"}${contains ? `，包含：${contains}` : ""}）`;
  });
  const prompt = [
    `${kindLabel(opts.customerKind)}名称：${opts.customerName}`,
    "所有金额一律写正数、不带正负号（如 ¥14、净额 ¥28）。",
    `当前记账日期：${opts.date}`,
    `系统现有分类清单（category 只能从中选）：${opts.categories.length > 0 ? opts.categories.join("、") : "其他"}`,
    opts.products.length > 0
      ? [
          "产品列表（productName 只能从中选原名，不能自创；套餐算一个产品、一条明细，不要拆开，金额取聊天整套报价；产品不设价格，金额只取聊天报价，没报价填 null）：",
          ...productLines,
          "账上只能出现产品列表里的单个产品或套餐。聊天里的简称、别名、口语说法请理解后对应到列表中的产品；只能确定对应到唯一产品时才选，对应到多个候选、说法含糊或名称不在列表的 productName 填 null 并说明原因——这类内容不进账单明细、不计入总数，只在卡内红字说明未计入。已匹配产品但金额/数量不确定的行照常进 items 标红入账并说明原因；金额读不出具体值填 null，不要猜。",
        ].join("\n")
      : "系统没有设置产品列表：productName 一律填 null，project 自由识别项目名。",
    opts.images.length > 0 ? `用户同时发送了 ${opts.images.length} 张图片，请结合图片内容识别。` : "",
    opts.text.trim() ? `用户发送的文字：\n${opts.text}` : "用户没有发送文字，只发送了图片，请看图识别。",
  ]
    .filter(Boolean)
    .join("\n");

  const out =
    opts.model.mode === "custom"
      ? parseCustomRecognition(
          await callCustomModel(opts.model, {
            system: AI_SYSTEM_PROMPT + CUSTOM_JSON_INSTRUCTION,
            prompt,
            images: opts.images,
            timeoutMs: 180_000,
          }),
        )
      : await ctx.inference.complete(prompt, {
          schema: aiOutputSchema,
          system: AI_SYSTEM_PROMPT,
          timeout_secs: 180,
          images: opts.images.map((img, i) => ({
            dataBase64: img.dataBase64,
            mimeType: img.mimeType,
            filename: img.fileName || `image-${i + 1}`,
            caption: `用户发送的第 ${i + 1} 张图片`,
          })),
        });

  const categorySet = new Set(opts.categories);
  const fallbackCategory = categorySet.has("其他") ? "其他" : (opts.categories[0] ?? "其他");
  // Product matching is the model's semantic job; program code only checks
  // the chosen name really is in the list. While a product list exists the
  // bill detail may only contain configured products: anything matching
  // no product (outside the list, ambiguous, or mis-recognized) never
  // becomes an item and never counts — it is only explained in red
  // inside the card until an existing product is chosen in 修改账单.
  // Empty list = free recognition exactly as before.
  const productByName = new Map(opts.products.map((p) => [p.name, p]));

  // Direct posting with problem marks: matched lines post immediately.
  // A matched line the model marked uncertain, gave low confidence,
  // quoted no evidence for, or whose total contradicts quantity x unit
  // price stays as a bill item flagged needsAttention (red row +
  // explanation) — its read amount counts in totals, and a line with
  // no readable amount posts as ¥0. Nothing is guessed to fill a gap.
  // Unmatched content and unformable fragments stay in uncertainties,
  // explained in red on the same card without entering the detail.
  const uncertainties: AiUncertainty[] = [];
  const pushUncertainty = (u: AiUncertainty) => {
    const fragment = u.fragment.trim();
    const reason = normalizeProblemText(u.reason.trim());
    const needed = normalizeProblemText(u.needed.trim());
    if (!fragment && !reason) return;
    const entry: AiUncertainty = {
      kind: u.kind,
      fragment,
      reason: reason || "这部分内容识别不确定，无法确认产品、金额或数量",
      needed: needed || "请点修改选择已有产品并填写价格，或删除该条",
      project: u.project,
      amountCents: u.amountCents,
      direction: u.direction,
      category: u.category,
      rawText: u.rawText,
      confidence: u.confidence,
      productId: u.productId,
    };
    if (!uncertainties.some((x) => x.fragment === entry.fragment && x.reason === entry.reason)) {
      uncertainties.push(entry);
    }
  };
  for (const u of out.uncertainties) {
    pushUncertainty({
      kind: "unformable",
      fragment: u.fragment,
      reason: u.reason,
      needed: u.needed,
      project: null,
      amountCents: null,
      direction: null,
      category: null,
      rawText: null,
      confidence: null,
      productId: null,
    });
  }

  const items: AiItem[] = [];
  for (const it of out.items) {
    const quantityMilli = it.quantity === null ? null : Math.round(it.quantity * 1000);
    // Whole yuan only: unit price and amount are rounded to integers, and
    // quantity x original unit price is rounded to an integer total.
    const unitPriceCents = it.unitPriceYuan === null ? null : Math.round(it.unitPriceYuan) * 100;
    const aiAmountCents = it.amountYuan === null ? null : Math.round(it.amountYuan) * 100;
    const computedCents =
      it.quantity !== null && it.unitPriceYuan !== null
        ? Math.round(it.quantity * it.unitPriceYuan) * 100
        : null;
    // If the AI rounded the unit price before multiplying, its total (from
    // the original unit price) can differ from quantity x rounded unit
    // price by up to 0.5 yuan per unit; trust the AI total in that range.
    const roundingToleranceCents = it.quantity !== null ? it.quantity * 50 : 0;
    const withinRounding =
      computedCents !== null &&
      aiAmountCents !== null &&
      Math.abs(computedCents - aiAmountCents) <= roundingToleranceCents;
    const amountMismatch =
      computedCents !== null && aiAmountCents !== null && computedCents !== aiAmountCents && !withinRounding;
    // The quoted total is what posts (flagged red when it contradicts
    // quantity x unit price); quantity x unit price only fills in when
    // no total was quoted.
    const amountCents = aiAmountCents ?? computedCents;
    const confidence = Math.max(0, Math.min(100, Math.round(it.confidence)));
    const matchedProduct =
      opts.products.length > 0 && it.productName ? productByName.get(it.productName.trim()) : undefined;
    const unmatchedProduct = opts.products.length > 0 && !matchedProduct;
    const project = matchedProduct ? matchedProduct.name : it.project.trim() || "未命名项目";
    const evidence = it.evidence.trim() || it.rawText.trim();

    const uncertainReasons: string[] = [];
    if (it.certainty !== "certain") {
      uncertainReasons.push(
        it.uncertaintyReason.trim() ||
          it.note.trim() ||
          `「${project}」识别不确定，无法确认产品、金额或数量`,
      );
    }
    if (!evidence) {
      uncertainReasons.push(`「${project}」没有可核对的原文依据，无法确认这条账目`);
    }
    if (confidence < 70 && it.certainty === "certain") {
      uncertainReasons.push(
        it.uncertaintyReason.trim() ||
          it.note.trim() ||
          `「${project}」识别把握不足，无法确认产品、金额或数量`,
      );
    }
    if (amountMismatch && computedCents !== null && aiAmountCents !== null) {
      uncertainReasons.push(
        `「${project}」金额对不上：原文总额 ${yuan(aiAmountCents)}，数量×单价复算 ${yuan(computedCents)}，无法确认哪个正确`,
      );
    }
    if (unmatchedProduct) {
      // Not a configured product: never a detail row, never counted.
      // Keep the original wording and quoted amount so 修改账单 can
      // prefill them once an existing product is chosen.
      const reasons = [...new Set(uncertainReasons.map((r) => normalizeProblemText(r)))];
      pushUncertainty({
        kind: "unmatched",
        fragment: project,
        reason:
          reasons.length > 0
            ? `${reasons.join("；")}，未计入；如需记账请点修改选择已有产品并填写价格`
            : `「${project}」不在产品列表，未计入；如需记账请先在产品设置添加，或点修改选择已有产品`,
        needed: "请点修改选择已有产品并填写价格，或删除该条",
        project,
        amountCents,
        direction: it.direction,
        category: categorySet.has(it.category) ? it.category : fallbackCategory,
        rawText: it.rawText.trim() || evidence || project,
        confidence,
        productId: null,
      });
      continue;
    }
    const notes: string[] = [...new Set(uncertainReasons.map((r) => normalizeProblemText(r)))];
    if (amountCents === null && uncertainReasons.length === 0) {
      notes.push(`「${project}」缺金额，暂按 ¥0 入账，点修改填写价格改正`);
    }
    if (notes.length === 0 && it.needsAttention && it.note.trim()) {
      notes.push(normalizeProblemText(it.note.trim()));
    }
    items.push({
      project,
      productId: matchedProduct?.id ?? null,
      unmatchedProduct: false,
      category: categorySet.has(it.category) ? it.category : fallbackCategory,
      quantityMilli,
      unitPriceCents,
      amountCents,
      direction: it.direction,
      rawText: it.rawText.trim() || evidence || project,
      confidence,
      needsAttention:
        uncertainReasons.length > 0 ||
        amountCents === null ||
        (it.needsAttention && notes.length > 0),
      note: notes.filter(Boolean).join("；"),
      amountMismatch,
    });
  }

  // A fragment the model repeated in uncertainties for a line that did
  // become a (red) item must not appear twice on the card.
  const problemItemTexts = new Set(
    items.filter((i) => i.needsAttention).flatMap((i) => [i.rawText, i.project]),
  );
  return {
    intent: out.intent,
    reply: normalizeProblemText(out.reply.trim()),
    queryScope: out.queryScope,
    summary: normalizeProblemText(out.summary.trim()),
    items,
    uncertainties: uncertainties.filter((u) => !u.fragment || !problemItemTexts.has(u.fragment)),
  };
}

/** Real database aggregates handed to the AI for query answers. */
async function buildQueryContext(
  ctx: Ctx,
  customer: CustomerRow,
  date: string,
  scope: "current_customer" | "all_customers",
): Promise<string> {
  const db = ctx.db<typeof schema>();
  const allCustomers = scope === "all_customers";
  const { bills, itemsByBill } = await loadBills(
    ctx,
    allCustomers
      ? eq(schema.bills.businessDate, date)
      : and(eq(schema.bills.businessDate, date), eq(schema.bills.customerId, customer.id)),
  );
  const customers = await customerMap(db);
  const scopeLabel = allCustomers ? "全部客户和供应商" : `${kindLabel(customer.kind)}「${customer.name}」`;
  const confirmed = bills.filter(isPosted);
  const problemBills = bills.filter((b) => billProblemCount(b, itemsByBill.get(b.id) ?? []) > 0);
  const failed = bills.filter((b) => b.status === "failed" || b.status === "needs_text");

  const sum = (list: BillRow[]) => {
    let expense = 0;
    let income = 0;
    let count = 0;
    let attention = 0;
    for (const b of list) {
      for (const i of itemsByBill.get(b.id) ?? []) {
        if (i.needsAttention === 1 || i.amountCents === null) attention += 1;
        if (i.amountCents === null) continue;
        count += 1;
        if (i.direction === "income") income += roundYuanCents(i.amountCents);
        else expense += roundYuanCents(i.amountCents);
      }
    }
    return { expense, income, net: income - expense, count, attention };
  };
  const c = sum(confirmed);
  const problemCount = problemBills.reduce(
    (n, b) => n + billProblemCount(b, itemsByBill.get(b.id) ?? []),
    0,
  );

  const byCat = new Map<string, { expense: number; income: number; count: number }>();
  for (const b of confirmed) {
    for (const i of itemsByBill.get(b.id) ?? []) {
      if (i.amountCents === null) continue;
      const cur = byCat.get(i.category) ?? { expense: 0, income: 0, count: 0 };
      cur.count += 1;
      if (i.direction === "income") cur.income += roundYuanCents(i.amountCents);
      else cur.expense += roundYuanCents(i.amountCents);
      byCat.set(i.category, cur);
    }
  }
  const catLines = [...byCat.entries()]
    .sort((a, b) => b[1].expense + b[1].income - (a[1].expense + a[1].income))
    .map(([cat, v]) => `分类 ${cat}：${v.count} 条，支出 ${yuan(v.expense)}，收入 ${yuan(v.income)}`);

  const problemLines = problemBills.map((b) => {
    const items = itemsByBill.get(b.id) ?? [];
    const t = billTotals(items);
    const who = allCustomers ? `${kindLabel(customers.get(b.customerId)?.kind ?? "customer")} ${customers.get(b.customerId)?.name ?? ""} · ` : "";
    const problemNames = items.filter(itemHasProblem).map((i) => i.project);
    const fragments = parseProblems(b).map((pr) => pr.fragment || "没识别清楚");
    const names = [...problemNames, ...fragments].join("、") || "识别失败";
    return `有问题账单（已直接入账，问题标红说明；不在产品列表的内容未计入）：${who}${items.length} 条，问题行 ${billProblemCount(b, items)} 处（${names}），支出 ${yuan(t.expenseCents)}，收入 ${yuan(t.incomeCents)}，净额 ${yuan(t.netCents)}`;
  });

  const unsettled = allCustomers
    ? await unsettledTotalCents(db)
    : ((await confirmedNetByCustomer(db)).get(customer.id) ?? 0) -
      ((await settledByCustomer(db)).get(customer.id) ?? 0);

  return [
    `记账日期：${date}`,
    `统计范围：${scopeLabel}`,
    `已入账账单 ${confirmed.length} 张，共 ${c.count} 条明细：支出 ${yuan(c.expense)}，收入 ${yuan(c.income)}，净额 ${yuan(c.net)}（已匹配产品的问题行按识别金额计入、无金额暂按 ¥0；不在产品列表的内容未计入）`,
    `有问题账单 ${problemBills.length} 张，共 ${problemCount} 处问题标红说明待修改`,
    `AI 识别失败/待识别账单 ${failed.length} 张`,
    `累计未结算金额（全部日期已入账净额减已结算）：${yuan(unsettled)}`,
    ...(catLines.length > 0 ? ["已入账账单分类统计：", ...catLines] : ["已入账账单分类统计：暂无"]),
    ...(problemLines.length > 0 ? problemLines : ["没有有问题的账单"]),
  ].join("\n");
}

function numbersIn(text: string): Set<string> {
  const result = new Set<string>();
  for (const m of text.matchAll(/-?\d[\d,]*(?:\.\d+)?/g)) {
    const n = Number(m[0].replace(/,/g, ""));
    if (Number.isFinite(n)) result.add(n.toFixed(2));
  }
  return result;
}

/** The selected model phrases the answer, but every number must come from the database context. */
async function answerQueryWithAi(
  ctx: Ctx,
  model: ModelConfig,
  question: string,
  contextText: string,
): Promise<string> {
  const allowed = numbersIn(contextText);
  const ask = async (extra: string): Promise<string> => {
    const prompt = [
      `用户在记账聊天里提问：「${question}」`,
      "下面是系统从数据库实时汇总的真实数据：",
      contextText,
      "请用简洁自然的中文回答用户的问题。只能使用上面数据中出现的数字，金额和条数必须原样抄写（用阿拉伯数字），绝对不要编造、估算或换算出新数字。金额一律整数元、正数不带正负号，不要写小数位（如写 ¥28，不要写 ¥28.00，不要写 -¥28 或 +¥28）。数据里没有的信息就如实说没有。不要提及你是 AI 或数据来源细节。",
      extra,
    ]
      .filter(Boolean)
      .join("\n");
    if (model.mode === "custom") {
      return callCustomModel(model, { prompt, timeoutMs: 120_000 });
    }
    return ctx.inference.complete(prompt, { schema: z.string().max(3000), timeout_secs: 120 });
  };

  let answer = integerizeAmountText((await ask("")).trim());
  const invented = [...numbersIn(answer)].filter((n) => !allowed.has(n));
  if (invented.length > 0) {
    answer = integerizeAmountText(
      (await ask("注意：上一次回答出现了数据中不存在的数字，这次务必逐字抄写数据中的金额和条数。")).trim(),
    );
    const stillInvented = [...numbersIn(answer)].filter((n) => !allowed.has(n));
    if (stillInvented.length > 0) {
      answer = `${answer}\n\n数据库汇总（准确数字）：\n${contextText}`;
    }
  }
  return answer || contextText;
}

interface RecognitionOutcome {
  kind: "bill" | "answer" | "failed";
  billId: number | null;
  answer: string | null;
  itemCount: number;
  attentionCount: number;
  /** Problems explained in red on the card without entering the detail. */
  uncertainCount: number;
  error: string | null;
}

function sentence(text: string): string {
  const t = text.trim();
  return /[。！？!?；;]$/.test(t) ? t : `${t}。`;
}

/**
 * Runs one AI recognition for a chat message (or a re-recognition) and
 * persists the result. One user message = one bill card, posted
 * directly （直接入账） as soon as recognition completes — no confirm
 * step. The detail may only contain configured products: a matched
 * line with an unclear/missing amount stays as a red row on a
 * light-red background (read amount counts, no amount posts as ¥0),
 * while content matching no product never enters the detail or totals
 * and is only explained in red inside the card until an existing
 * product is chosen in 修改. Never a separate message. When nothing
 * can be formed into a row the card still appears with no items,
 * 总数 ¥0 and the reason inside; 修改 can fill it in manually or
 * 作废 voids it. Only query/chat messages get a text answer instead
 * of a card; a re-recognition of an existing card always keeps that
 * same card. Model-call failures stay on the same card with the
 * reason and a retry. Never rule parsing.
 */
async function runRecognition(
  ctx: Ctx,
  args: {
    customer: CustomerRow;
    date: string;
    text: string;
    images: AiImage[];
    sourceMessageIds: number[];
    existingBillId?: number;
  },
): Promise<RecognitionOutcome> {
  const db = ctx.db<typeof schema>();
  // The model selected in 设置 → 大模型 handles this recognition; on
  // failure we report it, never silently switch to the other model.
  const model = await loadModelConfig(db);
  const rawText = args.text.trim() || (args.images.length > 0 ? `[图片] ${args.images.length} 张` : "");

  const persistFailed = async (error: string): Promise<RecognitionOutcome> => {
    let billId = args.existingBillId ?? null;
    if (billId !== null) {
      // Keep the card's existing items/problems: the failure and its
      // retry live on the same card, nothing already shown is lost.
      await db
        .update(schema.bills)
        .set({ status: "failed", aiModel: model.label, aiError: error, updatedAt: new Date() })
        .where(eq(schema.bills.id, billId));
    } else {
      const [bill] = await db
        .insert(schema.bills)
        .values({
          customerId: args.customer.id,
          businessDate: args.date,
          sourceMessageId: args.sourceMessageIds[0] ?? null,
          sourceMessageIds: args.sourceMessageIds.join(","),
          status: "failed",
          rawText,
          aiModel: model.label,
          aiError: error,
        })
        .returning();
      billId = bill?.id ?? null;
    }
    if (billId !== null) await logEdit(db, billId, `AI 识别失败：${error}`);
    return { kind: "failed", billId, answer: null, itemCount: 0, attentionCount: 0, uncertainCount: 0, error };
  };

  /** Create or update the one bill card for this message. */
  const persistBill = async (
    items: AiItem[],
    problems: BillProblem[],
    summary: string,
  ): Promise<RecognitionOutcome> => {
    let billId = args.existingBillId ?? null;
    if (billId !== null) {
      await db.delete(schema.billItems).where(eq(schema.billItems.billId, billId));
      await db
        .update(schema.bills)
        .set({
          status: "confirmed",
          rawText,
          aiModel: model.label,
          aiNote: summary,
          aiError: null,
          uncertainCount: problems.length,
          problems: JSON.stringify(problems),
          confirmedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(schema.bills.id, billId));
    } else {
      const [bill] = await db
        .insert(schema.bills)
        .values({
          customerId: args.customer.id,
          businessDate: args.date,
          sourceMessageId: args.sourceMessageIds[0] ?? null,
          sourceMessageIds: args.sourceMessageIds.join(","),
          status: "confirmed",
          rawText,
          aiModel: model.label,
          aiNote: summary,
          uncertainCount: problems.length,
          problems: JSON.stringify(problems),
          confirmedAt: new Date(),
        })
        .returning();
      if (!bill) return persistFailed("生成账单失败，请重试");
      billId = bill.id;
    }
    if (items.length > 0) {
      await db.insert(schema.billItems).values(
        items.map((p, i) => ({
          billId: billId as number,
          project: p.project,
          productId: p.productId,
          unmatchedProduct: p.unmatchedProduct ? 1 : 0,
          category: p.category,
          quantityMilli: p.quantityMilli,
          unitPriceCents: p.unitPriceCents,
          amountCents: p.amountCents,
          direction: p.direction,
          rawText: p.rawText,
          confidence: p.confidence,
          needsAttention: p.needsAttention ? 1 : 0,
          note: p.note,
          amountMismatch: p.amountMismatch ? 1 : 0,
          sortOrder: i,
        })),
      );
    }
    const problemItemCount = items.filter((p) => p.needsAttention).length;
    await logEdit(
      db,
      billId,
      `${args.existingBillId ? "AI 重新识别" : "AI 识别"}并直接入账（${model.label}），共 ${items.length} 条${
        problemItemCount + problems.length > 0
          ? `，其中 ${problemItemCount + problems.length} 处有问题已标红说明待修改`
          : ""
      }`,
    );
    return {
      kind: "bill",
      billId,
      answer: null,
      itemCount: items.length,
      attentionCount: problemItemCount + problems.length,
      uncertainCount: problems.length,
      error: null,
    };
  };

  let result: AiResult;
  try {
    const cats = await db.select().from(schema.categories).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id));
    result = await recognizeWithAi(ctx, {
      model,
      customerName: args.customer.name,
      customerKind: args.customer.kind,
      date: args.date,
      categories: cats.map((c) => c.name),
      // Shared by 客户 and 供应商； empty list = free recognition as before.
      products: await loadProducts(db),
      text: args.text,
      images: args.images,
    });
  } catch (e) {
    return persistFailed(aiErrorMessage(e));
  }

  // Certain items or uncertain places mean this was bookkeeping content,
  // even if the model labelled it chat. Queries stay queries. A retry of
  // an existing card always stays a card, whatever the model now says.
  const isBillContent =
    result.intent === "bill" ||
    args.existingBillId !== undefined ||
    (result.intent !== "query" && (result.items.length > 0 || result.uncertainties.length > 0));
  if (isBillContent) {
    const problems: BillProblem[] = result.uncertainties;
    if (result.items.length === 0 && problems.length === 0) {
      // Nothing could be formed into a row and no specific uncertainty:
      // the card itself carries the reason (no items, 总数 ¥0, 修改/作废）.
      problems.push({
        kind: "unformable",
        fragment: "",
        reason: sentence(
          result.summary || result.reply || "这条内容没识别清楚，没有看清明确的产品和金额",
        ).replace(/。$/, ""),
        needed: "请点修改选择已有产品并填写价格，或作废这张账单",
        project: null,
        amountCents: null,
        direction: null,
        category: null,
        rawText: null,
        confidence: null,
        productId: null,
      });
    }
    return persistBill(result.items, problems, result.summary);
  }

  // query / chat → text answer, no bill card (not a bookkeeping message).
  let answer: string;
  try {
    if (result.intent === "query") {
      const scope = result.queryScope ?? "current_customer";
      const contextText = await buildQueryContext(ctx, args.customer, args.date, scope);
      answer = await answerQueryWithAi(ctx, model, args.text, contextText);
    } else {
      answer = result.reply || result.summary || "把账目发给我就行，比如「请客户吃饭花了三百二」，也可以直接发账单图片，我会识别成账单卡片。";
    }
  } catch (e) {
    return persistFailed(aiErrorMessage(e));
  }
  await db.insert(schema.messages).values({
    customerId: args.customer.id,
    businessDate: args.date,
    role: "system",
    kind: "answer",
    content: answer,
  });
  return { kind: "answer", billId: null, answer, itemCount: 0, attentionCount: 0, uncertainCount: 0, error: null };
}

/**
 * Permanently deletes chat/bill records: messages (with their attachment
 * blobs), bills, bill items, bill edit history and settlements. With a
 * customerId only that customer's records go; with null, every customer's.
 * Customer rows (name/avatar/remark), categories and settings (including the
 * current bookkeeping date) are never touched. All row deletes run in one
 * batch (a single transaction) so a failure cannot leave a half-cleared
 * state; attachment blobs are removed afterwards, best-effort.
 */
async function deleteRecords(ctx: Ctx, customerId: number | null): Promise<void> {
  const db = ctx.db<typeof schema>();
  const bills =
    customerId === null
      ? await db.select({ id: schema.bills.id }).from(schema.bills)
      : await db
          .select({ id: schema.bills.id })
          .from(schema.bills)
          .where(eq(schema.bills.customerId, customerId));
  const msgs =
    customerId === null
      ? await db.select({ blobKey: schema.messages.blobKey }).from(schema.messages)
      : await db
          .select({ blobKey: schema.messages.blobKey })
          .from(schema.messages)
          .where(eq(schema.messages.customerId, customerId));

  const statements: BatchItem<"sqlite">[] = [];
  if (bills.length > 0) {
    const billIds = bills.map((b) => b.id);
    statements.push(db.delete(schema.billItems).where(inArray(schema.billItems.billId, billIds)));
    statements.push(db.delete(schema.billEdits).where(inArray(schema.billEdits.billId, billIds)));
  }
  if (customerId === null) {
    statements.push(db.delete(schema.bills));
    statements.push(db.delete(schema.messages));
    statements.push(db.delete(schema.settlements));
  } else {
    statements.push(db.delete(schema.bills).where(eq(schema.bills.customerId, customerId)));
    statements.push(db.delete(schema.messages).where(eq(schema.messages.customerId, customerId)));
    statements.push(db.delete(schema.settlements).where(eq(schema.settlements.customerId, customerId)));
  }
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);

  const blobKeys = [...new Set(msgs.map((m) => m.blobKey).filter((k): k is string => k !== null))];
  for (const key of blobKeys) {
    try {
      await ctx.blobs.delete(key);
    } catch {
      // Blob cleanup is best-effort; the rows are already gone.
    }
  }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

const stateCustomerSchema = customerSchema.extend({
  lastMessage: z.string(),
  lastMessageAt: z.string().nullable(),
  problemBillCount: z.number(),
  dayExpenseCents: z.number(),
  dayIncomeCents: z.number(),
  dayNetCents: z.number(),
  dayItemCount: z.number(),
});

export const Actions = {
  getState: defineAction({
    description: "Returns the global bookkeeping date, customer list with per-customer day summaries, categories, the shared product list （单个产品/套餐， no prices), day totals and the current 大模型 settings (API key masked).",
    request: z.object({ today: dateField }),
    response: z.object({
      currentDate: z.string(),
      customers: z.array(stateCustomerSchema),
      categories: z.array(categorySchema),
      products: z.array(productSchema),
      totals: z.object({
        customerCount: z.number(),
        customersWithBills: z.number(),
        itemCount: z.number(),
        expenseCents: z.number(),
        incomeCents: z.number(),
        netCents: z.number(),
        problemBillCount: z.number(),
        unsettledCents: z.number(),
      }),
      hasSample: z.boolean(),
      ai: modelSettingsSchema,
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const currentDate = await ensureSeed(ctx, args.today);
      const allCustomers = await db.select().from(schema.customers).orderBy(asc(schema.customers.createdAt));
      const active = allCustomers.filter((c) => c.deletedAt === null);
      const cats = await db.select().from(schema.categories).orderBy(asc(schema.categories.sortOrder), asc(schema.categories.id));
      const dayMessages = await db
        .select()
        .from(schema.messages)
        .where(eq(schema.messages.businessDate, currentDate))
        .orderBy(asc(schema.messages.createdAt), asc(schema.messages.id));
      const { bills, itemsByBill } = await loadBills(ctx, eq(schema.bills.businessDate, currentDate));

      const lastByCustomer = new Map<number, (typeof dayMessages)[number]>();
      for (const m of dayMessages) lastByCustomer.set(m.customerId, m);

      let expense = 0;
      let income = 0;
      let itemCount = 0;
      let problemBillCount = 0;
      const withBills = new Set<number>();
      const perCustomer = new Map<number, { expense: number; income: number; count: number; problem: number }>();
      for (const b of bills) {
        if (b.status === "void") continue;
        withBills.add(b.customerId);
        const cur = perCustomer.get(b.customerId) ?? { expense: 0, income: 0, count: 0, problem: 0 };
        const items = itemsByBill.get(b.id) ?? [];
        const t = billTotals(items);
        if (isPosted(b)) {
          expense += t.expenseCents;
          income += t.incomeCents;
          itemCount += items.filter((i) => i.amountCents !== null).length;
          cur.expense += t.expenseCents;
          cur.income += t.incomeCents;
          cur.count += items.length;
        }
        if (billProblemCount(b, items) > 0) {
          problemBillCount += 1;
          cur.problem += 1;
        }
        perCustomer.set(b.customerId, cur);
      }

      const customers = await Promise.all(
        active.map(async (c) => {
          const last = lastByCustomer.get(c.id);
          const per = perCustomer.get(c.id) ?? { expense: 0, income: 0, count: 0, problem: 0 };
          const summary = last
            ? last.recalledAt
              ? "你撤回了一条消息"
              : last.kind === "image"
              ? "[图片]"
              : last.kind === "file"
                ? `[文件] ${last.fileName ?? ""}`.trim()
                : (last.kind === "answer" ? integerizeAmountText(last.content) : last.content).split("\n")[0] ?? ""
            : "";
          return {
            ...(await serializeCustomer(ctx, c)),
            lastMessage: summary,
            lastMessageAt: last?.createdAt.toISOString() ?? null,
            problemBillCount: per.problem,
            dayExpenseCents: per.expense,
            dayIncomeCents: per.income,
            dayNetCents: per.income - per.expense,
            dayItemCount: per.count,
          };
        }),
      );
      // Most recent activity first, like a chat list.
      customers.sort((a, b) => (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? ""));
      const productRows = await loadProducts(db);

      return {
        currentDate,
        customers,
        categories: cats.map((c) => ({ id: c.id, name: c.name, isPreset: c.isPreset === 1 })),
        products: productRows.map((p) => serializeProduct(p, productRows)),
        totals: {
          customerCount: active.filter((c) => c.kind === "customer").length,
          customersWithBills: withBills.size,
          itemCount,
          expenseCents: expense,
          incomeCents: income,
          netCents: income - expense,
          problemBillCount,
          unsettledCents: await unsettledTotalCents(db),
        },
        hasSample: allCustomers.some((c) => c.isSample === 1),
        ai: publicModelSettings(await loadModelConfig(db)),
      };
    },
  }),

  setCurrentDate: defineAction({
    description: "Sets the single global bookkeeping date shared by every page; saved data is never deleted by switching.",
    request: z.object({ date: dateField }),
    response: z.object({ ok: z.literal(true), currentDate: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeed(ctx, args.date);
      await setSetting(db, "current_date", args.date);
      ctx.invalidateQueries();
      return { ok: true as const, currentDate: args.date };
    },
  }),

  createCustomer: defineAction({
    description: "Creates a contact in the 客户 list (kind=customer) or the independent 供应商 list (kind=supplier) with just a name and an avatar (uploaded image or colored initial).",
    request: z.object({
      kind: z.enum(["customer", "supplier"]).default("customer"),
      name: z.string().trim().min(1, "请填写名称").max(40),
      avatarColor: z.string().max(20).default("#07c160"),
      avatar: uploadField.optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const avatarBlobKey = args.avatar ? await storeUpload(ctx, "avatars", args.avatar) : null;
      const [row] = await db
        .insert(schema.customers)
        .values({ kind: args.kind, name: args.name, avatarColor: args.avatarColor, avatarBlobKey })
        .returning();
      if (!row) throw new Error("创建失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateCustomer: defineAction({
    description: "Edits a customer/supplier contact's name, remark and avatar (its list kind never changes).",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1, "请填写名称").max(40),
      remark: z.string().max(200).default(""),
      avatarColor: z.string().max(20).default("#07c160"),
      avatar: uploadField.optional(),
      removeAvatar: z.boolean().default(false),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const existing = await requireCustomer(db, args.id);
      let avatarBlobKey = existing.avatarBlobKey;
      if (args.avatar) avatarBlobKey = await storeUpload(ctx, "avatars", args.avatar);
      else if (args.removeAvatar) avatarBlobKey = null;
      await db
        .update(schema.customers)
        .set({ name: args.name, remark: args.remark, avatarColor: args.avatarColor, avatarBlobKey, updatedAt: new Date() })
        .where(eq(schema.customers.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteCustomer: defineAction({
    description: "Soft-deletes a customer/supplier contact: removed from its list, historical bills stay traceable in the ledger.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await requireCustomer(db, args.id);
      await db
        .update(schema.customers)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(eq(schema.customers.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getChat: defineAction({
    description: "Returns one customer's messages and bill cards for the selected bookkeeping date.",
    request: z.object({ customerId: z.number().int().positive(), date: dateField }),
    response: z.object({
      customer: customerSchema,
      messages: z.array(messageSchema),
      bills: z.array(billSchema),
      dayExpenseCents: z.number(),
      dayIncomeCents: z.number(),
      dayNetCents: z.number(),
      problemBillCount: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const customer = await requireCustomer(db, args.customerId);
      const msgs = await db
        .select()
        .from(schema.messages)
        .where(and(eq(schema.messages.customerId, args.customerId), eq(schema.messages.businessDate, args.date)))
        .orderBy(asc(schema.messages.createdAt), asc(schema.messages.id));
      const { bills, itemsByBill } = await loadBills(
        ctx,
        and(eq(schema.bills.customerId, args.customerId), eq(schema.bills.businessDate, args.date)),
      );
      let expense = 0;
      let income = 0;
      let problem = 0;
      for (const b of bills) {
        const items = itemsByBill.get(b.id) ?? [];
        const t = billTotals(items);
        if (isPosted(b)) {
          expense += t.expenseCents;
          income += t.incomeCents;
        }
        if (billProblemCount(b, items) > 0) problem += 1;
      }
      return {
        customer: await serializeCustomer(ctx, customer),
        messages: await Promise.all(
          msgs.map(async (m) => ({
            id: m.id,
            customerId: m.customerId,
            businessDate: m.businessDate,
            role: m.role,
            kind: m.kind,
            content: m.kind === "answer" ? integerizeAmountText(m.content) : m.content,
            blobUrl: m.recalledAt ? null : await blobUrl(ctx, m.blobKey),
            fileName: m.fileName,
            mimeType: m.mimeType,
            recalledAt: m.recalledAt?.toISOString() ?? null,
            createdAt: m.createdAt.toISOString(),
          })),
        ),
        bills: bills.map((b) => serializeBill(b, itemsByBill.get(b.id) ?? [], customer)),
        dayExpenseCents: expense,
        dayIncomeCents: income,
        dayNetCents: income - expense,
        problemBillCount: problem,
      };
    },
  }),

  sendMessage: defineAction({
    description:
      "Sends a chat message (text, images, or both) and always recognizes it with the model selected in 设置 → 大模型 (Muse built-in or custom OpenAI-compatible): one user message produces exactly one bill card that posts directly （直接入账， no confirm step). A matched line with an unclear/missing amount stays in the detail as a red row on a light-red background (read amount counts, no amount posts as ¥0), while content matching no configured product never enters the detail or totals and is only explained in red inside that same card, never a separate message. Even when nothing can be formed into a row the card appears with no items and 总数 ¥0. Only query/chat messages get a text answer instead of a card. Questions get an answer from real database aggregates, model-call failures produce a failed card with the reason and retry — never rule parsing, never a silent model switch. When a product list is configured （设置 → 产品设置）, each item's product is chosen only from that list （套餐 counts as one product, prices come from the chat quote); content matching no product is explained as 「不在产品列表，未计入」 until an existing product is chosen and priced in 修改. Voiding the card （作废） or recalling the message removes it from every total.",
    request: z.object({
      customerId: z.number().int().positive(),
      date: dateField,
      text: z.string().max(5000).default(""),
      images: z.array(uploadField).max(9).default([]),
    }),
    response: z.object({
      kind: z.enum(["bill", "answer", "failed"]),
      billId: z.number().nullable(),
      answer: z.string().nullable(),
      itemCount: z.number(),
      attentionCount: z.number(),
      uncertainCount: z.number(),
      error: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeed(ctx, args.date);
      const customer = await requireCustomer(db, args.customerId);
      if (customer.deletedAt) throw new Error(`该${kindLabel(customer.kind)}已删除，不能再发送消息`);
      const text = args.text.trim();
      if (!text && args.images.length === 0) throw new Error("请输入内容或选择图片");
      for (const image of args.images) {
        if (image.mimeType !== "image/jpeg" && image.mimeType !== "image/png") {
          throw new Error("图片格式不支持 AI 识别，请发送 JPG 或 PNG 图片");
        }
      }

      const sourceMessageIds: number[] = [];
      const aiImages: AiImage[] = [];
      for (const image of args.images) {
        const key = await storeUpload(ctx, `messages/${args.customerId}`, image);
        const [msg] = await db
          .insert(schema.messages)
          .values({
            customerId: args.customerId,
            businessDate: args.date,
            role: "user",
            kind: "image",
            content: "",
            blobKey: key,
            fileName: image.fileName || null,
            mimeType: image.mimeType,
          })
          .returning();
        if (!msg) throw new Error("图片发送失败，请重试");
        sourceMessageIds.push(msg.id);
        aiImages.push({
          dataBase64: image.dataBase64,
          mimeType: image.mimeType as "image/jpeg" | "image/png",
          fileName: image.fileName,
        });
      }
      if (text) {
        const [msg] = await db
          .insert(schema.messages)
          .values({ customerId: args.customerId, businessDate: args.date, role: "user", kind: "text", content: text })
          .returning();
        if (!msg) throw new Error("发送失败，请重试");
        sourceMessageIds.push(msg.id);
      }

      const outcome = await runRecognition(ctx, {
        customer,
        date: args.date,
        text,
        images: aiImages,
        sourceMessageIds,
      });
      ctx.invalidateQueries();
      return outcome;
    },
  }),

  sendFile: defineAction({
    description: "Sends a file as an attachment message in the customer chat.",
    request: z.object({
      customerId: z.number().int().positive(),
      date: dateField,
      file: uploadField,
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const customer = await requireCustomer(db, args.customerId);
      if (customer.deletedAt) throw new Error(`该${kindLabel(customer.kind)}已删除，不能再发送消息`);
      const key = await storeUpload(ctx, `messages/${args.customerId}`, args.file);
      await db.insert(schema.messages).values({
        customerId: args.customerId,
        businessDate: args.date,
        role: "user",
        kind: "file",
        content: "",
        blobKey: key,
        fileName: args.file.fileName || "附件",
        mimeType: args.file.mimeType,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  retryRecognition: defineAction({
    description:
      "Re-runs AI recognition for a bill card (retry after failure, legacy image card, or 重新识别) by calling the currently selected 大模型 again on the original text/images; the result updates that same card (problems explained inside it), never a new message.",
    request: z.object({
      billId: z.number().int().positive(),
      images: z.array(uploadField).max(9).default([]),
    }),
    response: z.object({
      kind: z.enum(["bill", "answer", "failed"]),
      billId: z.number().nullable(),
      answer: z.string().nullable(),
      itemCount: z.number(),
      attentionCount: z.number(),
      uncertainCount: z.number(),
      error: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [bill] = await db.select().from(schema.bills).where(eq(schema.bills.id, args.billId));
      if (!bill) throw new Error("账单不存在");
      if (bill.status === "confirmed" || bill.status === "pending")
        throw new Error("该账单已直接入账，有问题请点「修改」改正");
      if (bill.status === "void") throw new Error("该账单已作废，不能重新识别");
      const customer = await requireCustomer(db, bill.customerId);
      await ensureSeed(ctx, bill.businessDate);

      const sourceIds = bill.sourceMessageIds
        ? bill.sourceMessageIds.split(",").map(Number).filter((n) => Number.isFinite(n) && n > 0)
        : bill.sourceMessageId
          ? [bill.sourceMessageId]
          : [];
      const sourceMessages =
        sourceIds.length > 0
          ? await db.select().from(schema.messages).where(inArray(schema.messages.id, sourceIds))
          : [];
      const ordered = sourceIds
        .map((id) => sourceMessages.find((m) => m.id === id))
        .filter((m): m is (typeof sourceMessages)[number] => m !== undefined);
      let text = ordered
        .filter((m) => m.kind === "text")
        .map((m) => m.content)
        .join("\n")
        .trim();
      const imageMessages = ordered.filter((m) => m.kind === "image");

      const aiImages: AiImage[] = [];
      for (const image of args.images) {
        if (image.mimeType !== "image/jpeg" && image.mimeType !== "image/png") {
          throw new Error("图片格式不支持 AI 识别，请发送 JPG 或 PNG 图片");
        }
        aiImages.push({
          dataBase64: image.dataBase64,
          mimeType: image.mimeType as "image/jpeg" | "image/png",
          fileName: image.fileName,
        });
      }
      if (aiImages.length === 0 && imageMessages.length > 0) {
        // Best effort: read the stored image bytes back through its blob URL.
        for (const msg of imageMessages) {
          if (msg.mimeType !== "image/jpeg" && msg.mimeType !== "image/png") continue;
          const url = await blobUrl(ctx, msg.blobKey);
          if (!url || !/^https?:\/\//.test(url)) continue;
          try {
            const res = await fetch(url);
            if (!res.ok) continue;
            const buf = Buffer.from(await res.arrayBuffer());
            aiImages.push({
              dataBase64: buf.toString("base64"),
              mimeType: msg.mimeType as "image/jpeg" | "image/png",
              fileName: msg.fileName ?? "",
            });
          } catch {
            // fall through to the explicit error below
          }
        }
      }
      if (imageMessages.length > 0 && aiImages.length === 0) {
        throw new Error("无法读取原图片进行 AI 识别，请在聊天中重新发送这张图片");
      }
      if (!text && aiImages.length === 0) {
        text = bill.rawText.trim();
      }
      if (!text && aiImages.length === 0) {
        throw new Error("找不到这张账单的原始内容，无法重新识别");
      }

      const outcome = await runRecognition(ctx, {
        customer,
        date: bill.businessDate,
        text,
        images: aiImages,
        sourceMessageIds: sourceIds,
        existingBillId: bill.id,
      });
      ctx.invalidateQueries();
      return outcome;
    },
  }),

  saveModelSettings: defineAction({
    description:
      "Saves the 大模型 choice: Muse 内置模型 (default, no configuration) or a custom OpenAI-compatible model (Base URL, API Key, model name). The API key is stored only on the server and returned masked; an empty API key keeps the previously saved one. Recognition uses the selected model immediately after saving.",
    request: z.object({
      mode: z.enum(["builtin", "custom"]),
      baseUrl: z.string().max(500).default(""),
      apiKey: z.string().max(500).default(""),
      modelName: z.string().max(200).default(""),
    }),
    response: z.object({ ok: z.literal(true), ai: modelSettingsSchema }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.mode === "builtin") {
        // Keep any saved custom configuration so switching back is easy.
        await setSetting(db, "model_mode", "builtin");
      } else {
        const saved = await loadModelConfig(db);
        const baseUrl = normalizeBaseUrl(args.baseUrl);
        const modelName = args.modelName.trim();
        if (!modelName) throw new Error("请填写模型名称");
        const apiKey = args.apiKey.trim() || saved.apiKey;
        if (!apiKey) throw new Error("请填写 API Key");
        await setSetting(db, "model_base_url", baseUrl);
        await setSetting(db, "model_api_key", apiKey);
        await setSetting(db, "model_name", modelName);
        await setSetting(db, "model_mode", "custom");
      }
      ctx.invalidateQueries();
      return { ok: true as const, ai: publicModelSettings(await loadModelConfig(db)) };
    },
  }),

  testAiConnection: defineAction({
    description:
      "Really calls the selected model once （内置模型 or the custom OpenAI-compatible model with the given/saved Base URL, API Key and model name) and reports success with latency or the failure reason.",
    request: z.object({
      mode: z.enum(["builtin", "custom"]).optional(),
      baseUrl: z.string().max(500).default(""),
      apiKey: z.string().max(500).default(""),
      modelName: z.string().max(200).default(""),
    }),
    response: z.object({
      ok: z.literal(true),
      model: z.string(),
      message: z.string(),
      latencyMs: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const saved = await loadModelConfig(db);
      const mode = args.mode ?? saved.mode;
      const started = Date.now();
      try {
        if (mode === "custom") {
          const modelName = args.modelName.trim() || saved.modelName;
          if (!modelName) throw new Error("请填写模型名称");
          const config: ModelConfig = {
            mode: "custom",
            baseUrl: normalizeBaseUrl(args.baseUrl.trim() || saved.baseUrl),
            apiKey: args.apiKey.trim() || saved.apiKey,
            modelName,
            label: `自定义模型 · ${modelName}`,
          };
          if (!config.apiKey) throw new Error("请填写 API Key");
          const message = await callCustomModel(config, {
            prompt: "请用一句话简短回复，确认你已就绪，可以帮用户识别文字和图片账目。",
            timeoutMs: 60_000,
          });
          return {
            ok: true as const,
            model: config.label,
            message: message.trim().slice(0, 200),
            latencyMs: Date.now() - started,
          };
        }
        const out = await ctx.inference.complete("请用一句话简短回复，确认你已就绪，可以帮用户识别文字和图片账目。", {
          schema: z.object({ message: z.string().max(200) }),
          timeout_secs: 60,
        });
        return {
          ok: true as const,
          model: BUILTIN_MODEL_LABEL,
          message: out.message.trim(),
          latencyMs: Date.now() - started,
        };
      } catch (e) {
        throw new Error(aiErrorMessage(e));
      }
    },
  }),

  confirmBill: defineAction({
    description: "Legacy compatibility: posts a bill directly into the books even when it has red problem rows (recognition already posts immediately, so the UI has no confirm button). Failed/not-yet-recognized cards must be retried or filled in via 修改 first.",
    request: z.object({ billId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const [bill] = await db.select().from(schema.bills).where(eq(schema.bills.id, args.billId));
      if (!bill) throw new Error("账单不存在");
      if (bill.status === "confirmed") return { ok: true };
      if (bill.status === "void") throw new Error("该账单已作废");
      if (bill.status === "needs_text") throw new Error("这张账单还没识别，请先点「重试」识别，或点「修改」手动补齐");
      if (bill.status === "failed") throw new Error("识别失败，请先点「重试」重新识别，或点「修改」手动补齐");
      await db
        .update(schema.bills)
        .set({ status: "confirmed", confirmedAt: bill.confirmedAt ?? new Date(), updatedAt: new Date() })
        .where(eq(schema.bills.id, bill.id));
      await logEdit(db, bill.id, "直接入账（问题行保留标红）");
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  voidBill: defineAction({
    description: "Voids a bill card （作废）: it stays in chat greyed with 已作废， counts in no total/ledger/差值， is hidden from 总账单， and can no longer be edited or re-recognized.",
    request: z.object({ billId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const [bill] = await db.select().from(schema.bills).where(eq(schema.bills.id, args.billId));
      if (!bill) throw new Error("账单不存在");
      if (bill.status !== "void") {
        await db.update(schema.bills).set({ status: "void", updatedAt: new Date() }).where(eq(schema.bills.id, bill.id));
        await logEdit(db, bill.id, "作废账单");
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  recallMessage: defineAction({
    description: "Recalls （撤销） one of the user's own chat messages: the message shows 你撤回了一条消息 and its corresponding bill card (one message = one bill) is voided — greyed 已作废， counted nowhere, hidden from 总账单， no longer editable. Persists across refresh.",
    request: z.object({ messageId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true), voidedBillId: z.number().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [msg] = await db.select().from(schema.messages).where(eq(schema.messages.id, args.messageId));
      if (!msg) throw new Error("消息不存在");
      if (msg.role !== "user") throw new Error("只能撤销自己发的消息");
      if (!msg.recalledAt) {
        await db
          .update(schema.messages)
          .set({ recalledAt: new Date() })
          .where(eq(schema.messages.id, msg.id));
      }
      const bills = await db
        .select()
        .from(schema.bills)
        .where(eq(schema.bills.customerId, msg.customerId));
      const target = bills.find((b) => {
        const ids = b.sourceMessageIds
          ? b.sourceMessageIds.split(",").map(Number).filter((n) => Number.isFinite(n) && n > 0)
          : b.sourceMessageId
            ? [b.sourceMessageId]
            : [];
        return ids.includes(msg.id);
      });
      let voidedBillId: number | null = null;
      if (target && target.status !== "void") {
        await db
          .update(schema.bills)
          .set({ status: "void", updatedAt: new Date() })
          .where(eq(schema.bills.id, target.id));
        await logEdit(db, target.id, "消息已撤回，账单同步作废");
        voidedBillId = target.id;
      } else if (target) {
        voidedBillId = target.id;
      }
      ctx.invalidateQueries();
      return { ok: true as const, voidedBillId };
    },
  }),

  updateBill: defineAction({
    description: "Saves 修改账单 edits onto the same already-posted card: prices, a chosen existing product + price for unmatched/fragment problems (only then do they appear as detail rows), and deleted problem rows. While a product list exists a new row without a chosen product is rejected — the detail may only contain configured products. Matched rows fixed completely lose their red mark; matched rows left incomplete stay red; untouched problems stay in `problems`. A voided （已作废） bill cannot be edited.",
    request: z.object({
      billId: z.number().int().positive(),
      items: z
        .array(
          z.object({
            // Existing item id when editing a recognized item; null for a
            // row the user filled in （没识别清楚补齐 / 手动添加）.
            itemId: z.number().int().positive().nullable().optional().default(null),
            project: z.string().trim().min(1, "项目名称不能为空").max(60),
            productId: z.number().int().positive().nullable().optional().default(null),
            category: z.string().trim().min(1).max(30),
            quantity: z.number().positive().max(1_000_000).nullable(),
            unitPriceCents: z.number().int().min(0).max(100_000_000).nullable(),
            amountCents: z.number().int().min(0).max(100_000_000).nullable(),
            direction: z.enum(["expense", "income"]),
            rawText: z.string().max(500).default(""),
            // Non-empty when the row is still a problem after this save
            // (left incomplete); empty when fixed or never a problem.
            problemNote: z.string().max(500).optional().default(""),
          }),
        )
        .max(200),
      // Problems the user left untouched/incomplete in 修改账单； they
      // stay explained in red on the card without entering the detail.
      problems: z
        .array(
          z.object({
            kind: z.enum(["unmatched", "unformable"]).default("unformable"),
            fragment: z.string().max(500).default(""),
            reason: z.string().max(500).default(""),
            needed: z.string().max(300).default(""),
            project: z.string().max(60).nullable().optional().default(null),
            amountCents: z.number().int().min(0).max(100_000_000).nullable().optional().default(null),
            direction: z.enum(["expense", "income"]).nullable().optional().default(null),
            category: z.string().max(30).nullable().optional().default(null),
            rawText: z.string().max(500).nullable().optional().default(null),
            confidence: z.number().min(0).max(100).nullable().optional().default(null),
            productId: z.number().int().positive().nullable().optional().default(null),
          }),
        )
        .max(100)
        .optional()
        .default([]),
    }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      const [bill] = await db.select().from(schema.bills).where(eq(schema.bills.id, args.billId));
      if (!bill) throw new Error("账单不存在");
      if (bill.status === "void") throw new Error("该账单已作废，不能再修改");
      const remainingProblems: BillProblem[] = args.problems
        .map((pr) => ({
          kind: pr.kind,
          fragment: pr.fragment.trim(),
          reason: normalizeProblemText(pr.reason.trim()),
          needed: normalizeProblemText(pr.needed.trim()),
          project: pr.project?.trim() || null,
          amountCents: pr.amountCents === null ? null : roundYuanCents(pr.amountCents),
          direction: pr.direction,
          category: pr.category?.trim() || null,
          rawText: pr.rawText?.trim() || null,
          confidence: pr.confidence,
          productId: pr.productId,
        }))
        .filter((pr) => pr.fragment || pr.reason);
      if (args.items.length === 0 && remainingProblems.length === 0) {
        throw new Error("至少保留一条明细，或作废这张账单");
      }
      const oldItems = await db
        .select()
        .from(schema.billItems)
        .where(eq(schema.billItems.billId, bill.id))
        .orderBy(asc(schema.billItems.sortOrder), asc(schema.billItems.id));
      const oldTotals = billTotals(oldItems);
      const products = await loadProducts(db);
      const productById = new Map(products.map((p) => [p.id, p]));
      const newRows = args.items.map((i, idx) => {
        const rawAmountCents =
          i.amountCents ??
          (i.quantity !== null && i.unitPriceCents !== null ? Math.round(i.quantity * i.unitPriceCents) : null);
        const amountCents = rawAmountCents === null ? null : roundYuanCents(rawAmountCents);
        // The detail may only contain configured products while a
        // product list exists: a new/problem row appears only once an
        // existing product is chosen (the client keeps it in `problems`
        // until then). Existing matched/free items keep their link.
        const old = i.itemId !== null ? oldItems.find((o) => o.id === i.itemId) : undefined;
        const chosen = i.productId !== null ? productById.get(i.productId) : undefined;
        if (products.length > 0 && !chosen && (!old || old.unmatchedProduct === 1)) {
          throw new Error("账上只能出现已设置的产品，请先选择已有产品再保存");
        }
        let project = i.project;
        let productId: number | null = old?.productId ?? null;
        const unmatchedProduct = 0;
        if (chosen) {
          project = chosen.name;
          productId = chosen.id;
        } else if (old?.unmatchedProduct === 1) {
          productId = null;
        }
        const problemNote = normalizeProblemText(i.problemNote.trim());
        const stillProblem = amountCents === null || problemNote !== "";
        return {
          billId: bill.id,
          project,
          productId,
          unmatchedProduct,
          category: i.category,
          quantityMilli: i.quantity === null ? null : Math.round(i.quantity * 1000),
          unitPriceCents: i.unitPriceCents === null ? null : roundYuanCents(i.unitPriceCents),
          amountCents,
          direction: i.direction,
          rawText: i.rawText || project,
          confidence: stillProblem ? (old?.confidence ?? 0) : 100,
          needsAttention: stillProblem ? 1 : 0,
          note:
            problemNote ||
            (amountCents === null
              ? `「${project}」缺金额，暂按 ¥0 入账，点修改填写价格改正`
              : ""),
          amountMismatch: 0,
          sortOrder: idx,
        };
      });
      await db.delete(schema.billItems).where(eq(schema.billItems.billId, bill.id));
      if (newRows.length > 0) await db.insert(schema.billItems).values(newRows);
      const newTotals = billTotals(newRows.map((r, idx) => ({ ...r, id: idx })));
      // Editing posts the card (manual fill-in of a failed/empty card
      // included). Voided bills were rejected above.
      const status = "confirmed" as const;
      const remainingProblemRows =
        newRows.filter((r) => r.needsAttention === 1).length + remainingProblems.length;
      await db
        .update(schema.bills)
        .set({
          status,
          aiError: null,
          uncertainCount: remainingProblems.length,
          problems: remainingProblems.length > 0 ? JSON.stringify(remainingProblems) : "",
          confirmedAt: bill.confirmedAt ?? new Date(),
          updatedAt: new Date(),
        })
        .where(eq(schema.bills.id, bill.id));
      await logEdit(
        db,
        bill.id,
        `修改账单：${oldItems.length} 条净额 ${yuan(oldTotals.netCents)} → ${newRows.length} 条净额 ${yuan(newTotals.netCents)}${
          remainingProblemRows > 0 ? `，仍有 ${remainingProblemRows} 行有问题标红待修改` : "，问题已全部改正"
        }`,
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getBillDetail: defineAction({
    description: "Returns a bill with its source message content and modification history for the detail view.",
    request: z.object({ billId: z.number().int().positive() }),
    response: z.object({
      bill: billSchema,
      sourceContent: z.string().nullable(),
      sourceKind: z.string().nullable(),
      edits: z.array(z.object({ id: z.number(), summary: z.string(), createdAt: z.string() })),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [bill] = await db.select().from(schema.bills).where(eq(schema.bills.id, args.billId));
      if (!bill) throw new Error("账单不存在");
      const items = await db
        .select()
        .from(schema.billItems)
        .where(eq(schema.billItems.billId, bill.id))
        .orderBy(asc(schema.billItems.sortOrder), asc(schema.billItems.id));
      const customer = (await customerMap(db)).get(bill.customerId);
      let sourceContent: string | null = null;
      let sourceKind: string | null = null;
      if (bill.sourceMessageId) {
        const [msg] = await db.select().from(schema.messages).where(eq(schema.messages.id, bill.sourceMessageId));
        if (msg) {
          sourceKind = msg.kind;
          sourceContent = msg.kind === "text" ? msg.content : msg.fileName ?? `[${msg.kind === "image" ? "图片" : "文件"}消息]`;
        }
      }
      const edits = await db
        .select()
        .from(schema.billEdits)
        .where(eq(schema.billEdits.billId, bill.id))
        .orderBy(asc(schema.billEdits.createdAt), asc(schema.billEdits.id));
      return {
        bill: serializeBill(bill, items, customer),
        sourceContent,
        sourceKind,
        edits: edits.map((e) => ({ id: e.id, summary: integerizeAmountText(e.summary), createdAt: e.createdAt.toISOString() })),
      };
    },
  }),

  getLedger: defineAction({
    description: "Returns all bills for one business date (including deleted customers' history) for the grouped ledger page.",
    request: z.object({ date: dateField }),
    response: z.object({
      bills: z.array(billSchema),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { bills, itemsByBill } = await loadBills(ctx, eq(schema.bills.businessDate, args.date));
      const customers = await customerMap(db);
      return {
        bills: bills.map((b) => serializeBill(b, itemsByBill.get(b.id) ?? [], customers.get(b.customerId))),
      };
    },
  }),

  getStats: defineAction({
    description: "Returns one day's posted totals (problem rows included at their read amount, ¥0 when no amount) with per-customer and per-category breakdowns, plus how many bills carry red problem rows.",
    request: z.object({ date: dateField }),
    response: z.object({
      expenseCents: z.number(),
      incomeCents: z.number(),
      netCents: z.number(),
      problemBillCount: z.number(),
      byCategory: z.array(
        z.object({ category: z.string(), expenseCents: z.number(), incomeCents: z.number() }),
      ),
      byCustomer: z.array(
        z.object({
          customerId: z.number(),
          name: z.string(),
          kind: z.enum(["customer", "supplier"]),
          deleted: z.boolean(),
          expenseCents: z.number(),
          incomeCents: z.number(),
          netCents: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { bills, itemsByBill } = await loadBills(ctx, eq(schema.bills.businessDate, args.date));
      const customers = await customerMap(db);

      let expense = 0;
      let income = 0;
      let problemBillCount = 0;
      const byCat = new Map<string, { expenseCents: number; incomeCents: number }>();
      const byCust = new Map<number, { expenseCents: number; incomeCents: number }>();
      for (const b of bills) {
        const items = itemsByBill.get(b.id) ?? [];
        if (billProblemCount(b, items) > 0) problemBillCount += 1;
        if (!isPosted(b)) continue;
        const t = billTotals(items);
        expense += t.expenseCents;
        income += t.incomeCents;
        for (const i of items) {
          if (i.amountCents === null) continue;
          const cat = byCat.get(i.category) ?? { expenseCents: 0, incomeCents: 0 };
          if (i.direction === "income") cat.incomeCents += roundYuanCents(i.amountCents);
          else cat.expenseCents += roundYuanCents(i.amountCents);
          byCat.set(i.category, cat);
          const cust = byCust.get(b.customerId) ?? { expenseCents: 0, incomeCents: 0 };
          if (i.direction === "income") cust.incomeCents += roundYuanCents(i.amountCents);
          else cust.expenseCents += roundYuanCents(i.amountCents);
          byCust.set(b.customerId, cust);
        }
      }
      return {
        expenseCents: expense,
        incomeCents: income,
        netCents: income - expense,
        problemBillCount,
        byCategory: [...byCat.entries()]
          .map(([category, v]) => ({ category, ...v }))
          .sort((a, b) => b.expenseCents + b.incomeCents - (a.expenseCents + a.incomeCents)),
        byCustomer: [...byCust.entries()]
          .map(([customerId, v]) => ({
            customerId,
            name: customers.get(customerId)?.name ?? "已删除联系人",
            kind: customers.get(customerId)?.kind ?? "customer",
            deleted: !customers.get(customerId) || customers.get(customerId)?.deletedAt !== null,
            ...v,
            netCents: v.incomeCents - v.expenseCents,
          }))
          .sort((a, b) => Math.abs(b.netCents) - Math.abs(a.netCents)),
      };
    },
  }),

  getCustomerSummary: defineAction({
    description: "Returns one customer's day bills, all-time totals, category breakdown and settlement summary.",
    request: z.object({ customerId: z.number().int().positive(), date: dateField }),
    response: z.object({
      customer: customerSchema,
      dayBills: z.array(billSchema),
      allTimeExpenseCents: z.number(),
      allTimeIncomeCents: z.number(),
      allTimeNetCents: z.number(),
      allTimeItemCount: z.number(),
      byCategory: z.array(
        z.object({ category: z.string(), expenseCents: z.number(), incomeCents: z.number(), count: z.number() }),
      ),
      settlement: z.object({
        dueCents: z.number(),
        settledCents: z.number(),
        unsettledCents: z.number(),
      }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const customer = await requireCustomer(db, args.customerId);
      const { bills, itemsByBill } = await loadBills(ctx, eq(schema.bills.customerId, args.customerId));
      let expense = 0;
      let income = 0;
      let count = 0;
      const byCat = new Map<string, { expenseCents: number; incomeCents: number; count: number }>();
      for (const b of bills) {
        if (!isPosted(b)) continue;
        for (const i of itemsByBill.get(b.id) ?? []) {
          if (i.amountCents === null) continue;
          count += 1;
          if (i.direction === "income") income += roundYuanCents(i.amountCents);
          else expense += roundYuanCents(i.amountCents);
          const cat = byCat.get(i.category) ?? { expenseCents: 0, incomeCents: 0, count: 0 };
          cat.count += 1;
          if (i.direction === "income") cat.incomeCents += roundYuanCents(i.amountCents);
          else cat.expenseCents += roundYuanCents(i.amountCents);
          byCat.set(i.category, cat);
        }
      }
      const settled = (await settledByCustomer(db)).get(args.customerId) ?? 0;
      const due = income - expense;
      return {
        customer: await serializeCustomer(ctx, customer),
        dayBills: bills
          .filter((b) => b.businessDate === args.date)
          .map((b) => serializeBill(b, itemsByBill.get(b.id) ?? [], customer)),
        allTimeExpenseCents: expense,
        allTimeIncomeCents: income,
        allTimeNetCents: due,
        allTimeItemCount: count,
        byCategory: [...byCat.entries()]
          .map(([category, v]) => ({ category, ...v }))
          .sort((a, b) => b.expenseCents + b.incomeCents - (a.expenseCents + a.incomeCents)),
        settlement: { dueCents: due, settledCents: settled, unsettledCents: due - settled },
      };
    },
  }),

  listSettlements: defineAction({
    description: "Lists a customer's settlement records with due / settled / unsettled summary.",
    request: z.object({ customerId: z.number().int().positive() }),
    response: z.object({
      customerName: z.string(),
      dueCents: z.number(),
      settledCents: z.number(),
      unsettledCents: z.number(),
      records: z.array(settlementSchema),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const customer = await requireCustomer(db, args.customerId);
      const records = await db
        .select()
        .from(schema.settlements)
        .where(eq(schema.settlements.customerId, args.customerId))
        .orderBy(desc(schema.settlements.settleDate), desc(schema.settlements.id));
      const due = (await confirmedNetByCustomer(db)).get(args.customerId) ?? 0;
      const settled = records.reduce((s, r) => s + roundYuanCents(r.amountCents), 0);
      return {
        customerName: customer.name,
        dueCents: due,
        settledCents: settled,
        unsettledCents: due - settled,
        records: records.map((r) => ({
          id: r.id,
          customerId: r.customerId,
          amountCents: roundYuanCents(r.amountCents),
          settleDate: r.settleDate,
          remark: r.remark,
          isSample: r.isSample === 1,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  addSettlement: defineAction({
    description: "Registers a (possibly partial) settlement payment for a customer.",
    request: z.object({
      customerId: z.number().int().positive(),
      amountCents: z.number().int().positive("结算金额必须大于 0").max(100_000_000),
      settleDate: dateField,
      remark: z.string().max(200).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireCustomer(db, args.customerId);
      const amountCents = roundYuanCents(args.amountCents);
      if (amountCents <= 0) throw new Error("结算金额请填写整数元");
      const [row] = await db
        .insert(schema.settlements)
        .values({
          customerId: args.customerId,
          amountCents,
          settleDate: args.settleDate,
          remark: args.remark,
        })
        .returning();
      if (!row) throw new Error("登记结算失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteSettlement: defineAction({
    description: "Deletes one settlement record.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.settlements).where(eq(schema.settlements.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveCategory: defineAction({
    description: "Creates or edits a category name; the category list is given to the AI as reference for semantic classification.",
    request: z.object({
      id: z.number().int().positive().optional(),
      name: z.string().trim().min(1, "请填写分类名称").max(20),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const all = await db.select().from(schema.categories);
      if (all.some((c) => c.name === args.name && c.id !== args.id)) {
        throw new Error(`分类「${args.name}」已存在`);
      }
      if (args.id) {
        await db
          .update(schema.categories)
          .set({ name: args.name })
          .where(eq(schema.categories.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const [row] = await db
        .insert(schema.categories)
        .values({ name: args.name, keywords: "", sortOrder: all.length })
        .returning();
      if (!row) throw new Error("保存分类失败，请重试");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteCategory: defineAction({
    description: "Deletes a category; historical bills keep their category label.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.categories).where(eq(schema.categories.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveProduct: defineAction({
    description:
      "Creates or edits a product for AI recognition: name plus kind （单个产品 single / 套餐 package, a package is one product and one bill item). A package's 包含 is chosen by ticking existing single products (containsProductIds, at least one required; add a single product first if none exist) — it is never hand-written text. Products never carry a price — amounts come from the chat quote. Shared by 客户 and 供应商.",
    request: z.object({
      id: z.number().int().positive().optional(),
      name: z.string().trim().min(1, "请填写产品名称").max(60),
      kind: z.enum(["single", "package"]).default("single"),
      containsProductIds: z.array(z.number().int().positive()).max(500).default([]),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const all = await loadProducts(db);
      if (args.id && !all.some((p) => p.id === args.id)) {
        throw new Error("产品不存在，可能已被删除");
      }
      if (all.some((p) => p.name === args.name && p.id !== args.id)) {
        throw new Error(`产品「${args.name}」已存在`);
      }
      // A package's 包含 is ticked single products only: at least one,
      // each must exist, be a 单个产品， and not be the package itself.
      const tickedIds = args.kind === "package" ? [...new Set(args.containsProductIds)] : [];
      let contains = "";
      if (args.kind === "package") {
        const singles = all.filter((p) => p.kind === "single" && p.id !== args.id);
        if (singles.length === 0) {
          throw new Error("还没有单个产品，请先添加单个产品，再创建套餐");
        }
        if (tickedIds.length === 0) {
          throw new Error("套餐至少勾选 1 个单个产品");
        }
        const singleById = new Map(singles.map((p) => [p.id, p]));
        const ticked = tickedIds.map((id) => singleById.get(id));
        if (ticked.some((p) => p === undefined)) {
          throw new Error("勾选的产品不存在或不是单个产品，请重新勾选");
        }
        contains = ticked.map((p) => (p as ProductRow).name).join("、");
      }
      const containsProductIds = JSON.stringify(tickedIds);
      let savedId: number;
      if (args.id) {
        await db
          .update(schema.products)
          .set({ name: args.name, kind: args.kind, contains, containsProductIds, updatedAt: new Date() })
          .where(eq(schema.products.id, args.id));
        savedId = args.id;
      } else {
        const [row] = await db
          .insert(schema.products)
          .values({ name: args.name, kind: args.kind, contains, containsProductIds, sortOrder: all.length })
          .returning();
        if (!row) throw new Error("保存产品失败，请重试");
        savedId = row.id;
      }
      // Renaming a single product refreshes package 包含 names; turning a
      // single product into a package removes it from other packages.
      await syncPackageContains(db);
      ctx.invalidateQueries();
      return { id: savedId };
    },
  }),

  deleteProduct: defineAction({
    description:
      "Deletes a product from the recognition list and removes it from any package's ticked 包含 so no package shows a deleted product name; posted historical bills keep their item names and totals unchanged, and future recognition simply no longer picks it.",
    request: z.object({ id: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.products).where(eq(schema.products.id, args.id));
      await syncPackageContains(db);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  exportCsv: defineAction({
    description: "Exports bill items for one date or all dates as CSV text for download.",
    request: z.object({ scope: z.enum(["date", "all"]), date: dateField }),
    response: z.object({ filename: z.string(), csv: z.string(), rowCount: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { bills, itemsByBill } =
        args.scope === "date"
          ? await loadBills(ctx, eq(schema.bills.businessDate, args.date))
          : await loadBills(ctx, gte(schema.bills.businessDate, "0000-01-01"));
      const customers = await customerMap(db);
      const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
      const statusLabel: Record<BillRow["status"], string> = {
        pending: "已入账",
        confirmed: "已入账",
        void: "已作废",
        needs_text: "待识别",
        failed: "识别失败",
      };
      const lines = [
        ["业务日期", "类型", "名称", "项目", "分类", "方向", "数量", "单价(元)", "金额(元)", "状态", "是否有问题", "问题说明", "识别方式", "原始文字", "创建时间"].map(esc).join(","),
      ];
      let rowCount = 0;
      const sorted = [...bills].sort((a, b) => a.businessDate.localeCompare(b.businessDate) || a.id - b.id);
      for (const b of sorted) {
        for (const i of itemsByBill.get(b.id) ?? []) {
          rowCount += 1;
          lines.push(
            [
              b.businessDate,
              kindLabel(customers.get(b.customerId)?.kind ?? "customer"),
              customers.get(b.customerId)?.name ?? "已删除联系人",
              i.project,
              i.category,
              i.direction === "income" ? "收入" : "支出",
              i.quantityMilli === null ? "" : i.quantityMilli / 1000,
              i.unitPriceCents === null ? "" : Math.abs(roundYuanCents(i.unitPriceCents)) / 100,
              // Amounts are always positive whole yuan; the 方向 column
              // distinguishes 收入/支出.
              i.amountCents === null ? "" : Math.abs(roundYuanCents(i.amountCents)) / 100,
              statusLabel[b.status],
              itemHasProblem(i) ? "是" : "否",
              itemHasProblem(i) ? normalizeProblemText(i.note) : "",
              b.isSample === 1 ? "示例数据" : (b.aiModel ?? ""),
              i.rawText,
              b.createdAt.toISOString(),
            ]
              .map(esc)
              .join(","),
          );
        }
      }
      return {
        filename: args.scope === "date" ? `账单-${args.date}.csv` : "账单-全部.csv",
        csv: "﻿" + lines.join("\r\n"),
        rowCount,
      };
    },
  }),

  loadSample: defineAction({
    description:
      "Loads clearly-labeled sample customers and bills on the selected date, only when the user asks. Sample rows are fixed demo data, explicitly not AI-recognized.",
    request: z.object({ date: dateField }),
    response: z.object({ ok: z.literal(true), customerCount: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSeed(ctx, args.date);
      const existing = await db.select().from(schema.customers).where(eq(schema.customers.isSample, 1));
      if (existing.length > 0) throw new Error("示例客户已在列表中，无需重复载入");
      interface SampleItem {
        project: string;
        category: string;
        quantityMilli: number | null;
        unitPriceCents: number | null;
        amountCents: number;
        direction: "expense" | "income";
        rawText: string;
      }
      const item = (
        project: string,
        category: string,
        amountCents: number,
        direction: "expense" | "income",
        rawText: string,
        quantityMilli: number | null = null,
        unitPriceCents: number | null = null,
      ): SampleItem => ({ project, category, quantityMilli, unitPriceCents, amountCents, direction, rawText });
      const samples: Array<{
        name: string;
        color: string;
        remark: string;
        bills: Array<{ text: string; confirm: boolean; items: SampleItem[] }>;
      }> = [
        {
          name: "示例·阿明",
          color: "#07c160",
          remark: "示例客户，可删除",
          bills: [
            {
              text: "苹果 100\n牛奶 2件 15元/件",
              confirm: true,
              items: [
                item("苹果", "商品", 10000, "expense", "苹果 100"),
                item("牛奶", "商品", 3000, "expense", "牛奶 2件 15元/件", 2000, 1500),
              ],
            },
            { text: "运费：35", confirm: true, items: [item("运费", "运费", 3500, "expense", "运费：35")] },
          ],
        },
        {
          name: "示例·小红",
          color: "#fa9d3b",
          remark: "示例客户，可删除",
          bills: [
            {
              text: "收款 500\n餐饮 89",
              confirm: true,
              items: [
                item("收款", "收入", 50000, "income", "收款 500"),
                item("餐饮", "餐饮", 8900, "expense", "餐饮 89"),
              ],
            },
          ],
        },
        {
          name: "示例·办公用品店",
          color: "#576b95",
          remark: "示例客户，可删除",
          bills: [
            {
              text: "办公用品 3 x 20 = 60\n打印纸 45",
              confirm: true,
              items: [
                item("办公用品", "办公", 6000, "expense", "办公用品 3 x 20 = 60", 3000, 2000),
                item("打印纸", "办公", 4500, "expense", "打印纸 45"),
              ],
            },
          ],
        },
      ];
      for (const s of samples) {
        const [customer] = await db
          .insert(schema.customers)
          .values({ name: s.name, avatarColor: s.color, remark: s.remark, isSample: 1 })
          .returning();
        if (!customer) continue;
        for (const t of s.bills) {
          const [msg] = await db
            .insert(schema.messages)
            .values({ customerId: customer.id, businessDate: args.date, role: "user", kind: "text", content: t.text, isSample: 1 })
            .returning();
          const [bill] = await db
            .insert(schema.bills)
            .values({
              customerId: customer.id,
              businessDate: args.date,
              sourceMessageId: msg?.id ?? null,
              sourceMessageIds: msg ? String(msg.id) : "",
              status: "confirmed",
              rawText: t.text,
              aiModel: null,
              aiNote: "示例数据，未经 AI 识别",
              isSample: 1,
              confirmedAt: new Date(),
            })
            .returning();
          if (!bill) continue;
          await db.insert(schema.billItems).values(
            t.items.map((p, i) => ({
              billId: bill.id,
              project: p.project,
              category: p.category,
              quantityMilli: p.quantityMilli,
              unitPriceCents: p.unitPriceCents,
              amountCents: p.amountCents,
              direction: p.direction,
              rawText: p.rawText,
              confidence: 100,
              needsAttention: 0,
              note: "示例数据",
              amountMismatch: 0,
              sortOrder: i,
            })),
          );
          await logEdit(db, bill.id, "示例数据（非 AI 识别）：已直接入账");
        }
      }
      ctx.invalidateQueries();
      return { ok: true as const, customerCount: samples.length };
    },
  }),

  clearCustomerRecords: defineAction({
    description:
      "Permanently deletes one customer's chat messages, attachments, bills with items and edit history, and settlements across all dates; the customer, avatar and remark are kept.",
    request: z.object({ customerId: z.number().int().positive() }),
    response: okResponse,
    async handler(ctx, args): Promise<z.infer<typeof okResponse>> {
      const db = ctx.db<typeof schema>();
      await requireCustomer(db, args.customerId);
      await deleteRecords(ctx, args.customerId);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  clearAllRecords: defineAction({
    description:
      "Permanently deletes every customer's and supplier's chat messages, attachments, bills with items and edit history, and settlements across all dates; both contact lists, avatars, remarks, categories, the product list and current bookkeeping date are kept.",
    request: z.object({}),
    response: okResponse,
    async handler(ctx): Promise<z.infer<typeof okResponse>> {
      await deleteRecords(ctx, null);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
