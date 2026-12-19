import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
Camera,
ChevronLeft,
ChevronRight,
ImagePlus,
Pencil,
ReceiptText,
Trash2,
X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import {
AVATAR_COLORS,
STATUS_LABEL,
addDays,
blobUrlToUpload,
centsToInput,
errMsg,
fileToUpload,
fmtDateLabel,
fmtDateTime,
billProblemCount,
fmtYuan,
itemHasProblem,
kindLabel,
parseYuanInput,
productKindLabel,
roundToYuanCents,
todayLocal,
type Bill,
type Category,
type ContactKind,
type Product,
type StateCustomer,
type UploadPayload,
} from "./lib";

const FIELDS = actionFields<typeof Actions>();
export type Notify = (message: string) => void;

export function useInvalidateAll() {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries();
}

// ---------------------------------------------------------------------------
// Avatar / sheet / confirm / date switcher
// ---------------------------------------------------------------------------

export function Avatar({
  name,
  avatarUrl,
  color,
  size = 48,
}: {
  name: string;
  avatarUrl?: string | null;
  color?: string;
  size?: number;
}) {
  const initial = [...name.trim()][0] ?? "客";
  return (
    <div
      className="shrink-0 overflow-hidden rounded-[6px] flex items-center justify-center text-white font-medium select-none"
      style={{ width: size, height: size, background: color ?? "#07c160", fontSize: size * 0.42 }}
      aria-hidden="true"
    >
      {avatarUrl ? <img src={avatarUrl} alt="" className="h-full w-full object-cover" /> : initial}
    </div>
  );
}

export function SystemAvatar({ size = 40 }: { size?: number }) {
  return (
    <div
      className="shrink-0 rounded-[6px] bg-[#07c160] flex items-center justify-center text-white select-none"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <ReceiptText size={size * 0.55} strokeWidth={1.8} />
    </div>
  );
}

export function UserAvatar({ size = 40 }: { size?: number }) {
  return (
    <div
      className="shrink-0 rounded-[6px] bg-[#576b95] flex items-center justify-center text-white font-medium select-none"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden="true"
    >
      L
    </div>
  );
}

export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="关闭" className="absolute inset-0 bg-black/45 fade-in" onClick={onClose} />
      <div className="sheet-up relative mt-auto flex max-h-[92dvh] w-full max-w-[430px] flex-col rounded-t-2xl bg-white pb-safe">
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <h2 className="text-[17px] font-semibold">{title}</h2>
          <button
            type="button"
            aria-label="关闭弹窗"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f5f5f5] text-[#666]"
          >
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto px-4 pb-5">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmText = "确定",
  danger = false,
  pending = false,
  onCancel,
  onConfirm,
}: {
  title: string;
  message: string;
  confirmText?: string;
  danger?: boolean;
  pending?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-8" role="alertdialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label="取消"
        disabled={pending}
        className="absolute inset-0 bg-black/45 fade-in"
        onClick={onCancel}
      />
      <div className="fade-in relative w-full max-w-[320px] overflow-hidden rounded-2xl bg-white text-center">
        <div className="px-5 pt-5 pb-4">
          <p className="text-[17px] font-semibold">{title}</p>
          <p className="mt-2 text-sm leading-relaxed text-[#666] whitespace-pre-line">{message}</p>
        </div>
        <div className="flex border-t border-[#e5e5e5]">
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="flex-1 py-3.5 text-[16px] text-[#191919] disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className={`flex-1 border-l border-[#e5e5e5] py-3.5 text-[16px] font-medium disabled:opacity-50 ${
              danger ? "text-[#fa5151]" : "text-[#07c160]"
            }`}
          >
            {pending ? "处理中…" : confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DateSwitcher({
  date,
  onChange,
  compact = false,
}: {
  date: string;
  onChange: (date: string) => void;
  compact?: boolean;
}) {
  const isToday = date === todayLocal();
  return (
    <div className={`flex items-center gap-1 ${compact ? "" : "rounded-xl bg-white px-2 py-1.5"}`}>
      <button
        type="button"
        aria-label="上一天"
        onClick={() => onChange(addDays(date, -1))}
        className="flex h-9 w-9 items-center justify-center rounded-full text-[#666] active:bg-[#f0f0f0]"
      >
        <ChevronLeft size={20} />
      </button>
      <label className="relative flex-1 text-center">
        <span className="block text-[15px] font-medium leading-tight">{fmtDateLabel(date)}</span>
        <span className="block text-[11px] text-[#999] leading-tight">{isToday ? "今天 · 当前记账日期" : "当前记账日期 · 点此选日期"}</span>
        <input
          type="date"
          aria-label="选择记账日期"
          value={date}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
      <button
        type="button"
        aria-label="下一天"
        onClick={() => onChange(addDays(date, 1))}
        className="flex h-9 w-9 items-center justify-center rounded-full text-[#666] active:bg-[#f0f0f0]"
      >
        <ChevronRight size={20} />
      </button>
      {!isToday && (
        <button
          type="button"
          onClick={() => onChange(todayLocal())}
          className="shrink-0 rounded-full bg-[#07c160]/10 px-2.5 py-1.5 text-[13px] font-medium text-[#07c160]"
        >
          回到今天
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bill card (in chat)
// ---------------------------------------------------------------------------

function displayProjectName(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 2 && trimmed.endsWith("费用") ? trimmed.slice(0, -2) : trimmed;
}

function compactNumber(value: number): string {
  return Number(value.toFixed(3)).toString();
}

function compactYuan(cents: number): string {
  return String(Math.abs(roundToYuanCents(cents)) / 100);
}

/**
 * Show the "quantity×unit price" label only when it agrees with the
 * whole-yuan amount, so a rounded unit price never contradicts the total.
 */
function qtyUnitLabel(item: Bill["items"][number]): string {
  if (item.quantity === null || item.unitPriceCents === null) return "";
  if (
    item.amountCents !== null &&
    Math.round(item.quantity * roundToYuanCents(item.unitPriceCents)) !==
      roundToYuanCents(item.amountCents)
  ) {
    return "";
  }
  return ` ${compactNumber(item.quantity)}×${compactYuan(item.unitPriceCents)}`;
}

/**
 * One user message = one bill card, posted directly （直接入账） with no
 * confirm step. The detail may only contain configured products: a
 * matched line with an unclear/missing amount stays as a red row on a
 * light-red background (read amount counts, no amount posts as ¥0),
 * while content matching no product never enters the detail or total
 * and is only explained in red below the total until an existing
 * product is chosen in 修改账单. No separate message ever exists.
 * 作废 (or recalling the message) greys the card with 已作废， removes
 * it from every total, and it can no longer be edited.
 */
function formatProblem(problem: Bill["problems"][number]): string {
  const head = problem.fragment ? `「${problem.fragment}」` : "";
  const reason = problem.reason.trim().replace(/[。；;]+$/, "");
  let line = head && reason.startsWith(head) ? reason : `${head}${reason}`;
  if (problem.kind !== "unmatched" && !line.includes("¥0")) line += "，暂按 ¥0 入账";
  const needed = problem.needed.trim().replace(/[。；;]+$/, "");
  if (needed && needed.includes("修改") && !line.includes(needed)) {
    line += `，${needed}`;
  } else if (!line.includes("修改")) {
    line += "，点修改补齐或删除该条";
  }
  return line;
}

/**
 * Labels for unformable fragments, shown as red ¥0 rows in the detail.
 * Unmatched content gets no detail row — only the red explanation.
 */
export function billProblemFragments(bill: Bill): string[] {
  if (bill.status === "void") return [];
  const labels = bill.problems
    .filter((problem) => problem.kind !== "unmatched")
    .map((problem) => problem.fragment.trim() || "没识别清楚");
  const generic = Math.max(0, bill.uncertainCount - bill.problems.length);
  for (let i = 0; i < generic; i++) labels.push("没识别清楚");
  return labels;
}

export function billProblemLines(bill: Bill): string[] {
  if (bill.status === "void") return [];
  const lines: string[] = [];
  if (bill.status === "failed") {
    lines.push(`识别失败${bill.aiError ? `：${bill.aiError.replace(/[。；;]+$/, "")}` : ""}，点重试或点修改手动补齐`);
  }
  if (bill.status === "needs_text") {
    lines.push("还没识别，点重试识别，或点修改手动补齐");
  }
  for (const item of bill.items) {
    if (!itemHasProblem(item)) continue;
    const note = item.note.trim().replace(/[。；;]+$/, "");
    if (note) {
      let line = note;
      if (item.amountCents === null && !line.includes("¥0")) line += "，暂按 ¥0 入账";
      if (!line.includes("修改")) line += "，点修改改正";
      lines.push(line);
    } else if (item.unmatchedProduct && item.amountCents === null) {
      lines.push(`「${item.project}」不在产品列表，未计入，点修改选择已有产品并填写价格`);
    } else if (item.unmatchedProduct) {
      lines.push(`「${item.project}」不在产品列表，未计入，点修改选择已有产品改正`);
    } else if (item.amountCents === null) {
      lines.push(`「${item.project}」缺金额，暂按 ¥0 入账，点修改填写价格改正`);
    } else {
      lines.push(`「${item.project}」识别不确定，点修改改正`);
    }
  }
  for (const problem of bill.problems) lines.push(formatProblem(problem));
  const generic = bill.uncertainCount - bill.problems.length;
  if (generic > 0) {
    lines.push(`另有 ${generic} 处没识别清楚，暂按 ¥0 入账，点修改补齐或删除该条`);
  }
  return lines;
}

export function BillCard({
  bill,
  notify,
  onEdit,
  onDetail,
  sourceImages = [],
}: {
  bill: Bill;
  notify: Notify;
  onEdit: (bill: Bill) => void;
  onDetail: (billId: number) => void;
  sourceImages?: Array<{ url: string; fileName: string }>;
}) {
  const invalidate = useInvalidateAll();
  const [confirmVoid, setConfirmVoid] = useState(false);

  const voidBill = useMutation({
    mutationFn: () => api.voidBill({ billId: bill.id }),
    onSuccess: () => {
      setConfirmVoid(false);
      notify("已作废");
      invalidate();
    },
    onError: (e) => notify(errMsg(e)),
  });
  const retry = useMutation({
    mutationFn: async () => {
      const images: UploadPayload[] = [];
      for (const img of sourceImages) images.push(await blobUrlToUpload(img.url, img.fileName));
      return api.retryRecognition({ billId: bill.id, images });
    },
    // The result updates this same card; failure reason + retry stay here.
    onSuccess: () => invalidate(),
    onError: () => invalidate(),
  });

  const problemLines = billProblemLines(bill);
  const problemFragments = billProblemFragments(bill);
  const canRetry = bill.status === "failed" || bill.status === "needs_text";
  const actionClass =
    "px-1 py-1 text-[12px] leading-none text-[#999] active:text-[#666] disabled:opacity-50";

  return (
    <div
      className={`w-[260px] max-w-full rounded-lg px-3.5 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.06)] ${
        bill.status === "void" ? "bg-[#f0f0f0] text-[#999]" : "bg-white"
      }`}
    >
      <button
        type="button"
        aria-label="查看账单详情"
        onClick={() => onDetail(bill.id)}
        className="block w-full text-left"
      >
        <span className="block space-y-1">
          {bill.items.map((item) => {
            const problem = bill.status !== "void" && itemHasProblem(item);
            return (
              <span
                key={item.id}
                className={`-mx-1.5 flex items-baseline justify-between gap-3 rounded px-1.5 text-[15px] leading-snug ${
                  problem
                    ? "bg-[#fff1f1] py-1 text-[#fa5151]"
                    : bill.status === "void"
                      ? "py-0.5 text-[#999]"
                      : "py-0.5 text-[#191919]"
                }`}
              >
                <span className="min-w-0 break-words">
                  {displayProjectName(item.project)}
                  {qtyUnitLabel(item)}
                </span>
                <span className="shrink-0 tabular-nums">
                  {item.amountCents === null ? "¥0" : fmtYuan(item.amountCents)}
                </span>
              </span>
            );
          })}
          {problemFragments.map((label, i) => (
            <span
              key={`problem-${i}`}
              className="-mx-1.5 flex items-baseline justify-between gap-3 rounded bg-[#fff1f1] px-1.5 py-1 text-[15px] leading-snug text-[#fa5151]"
            >
              <span className="min-w-0 break-words">{label}</span>
              <span className="shrink-0 tabular-nums">¥0</span>
            </span>
          ))}
        </span>
        <span
          className={`flex items-baseline justify-between gap-3 text-[14px] font-medium leading-snug ${
            bill.items.length + problemFragments.length > 0
              ? "mt-2.5 border-t border-[#e5e5e5] pt-2.5"
              : ""
          }`}
        >
          <span>
            总数
            {bill.status === "void" && (
              <span className="ml-2 rounded bg-[#e0e0e0] px-1.5 py-px text-[11px] font-normal text-[#888]">
                已作废
              </span>
            )}
          </span>
          <span className="tabular-nums">{fmtYuan(bill.expenseCents + bill.incomeCents)}</span>
        </span>
      </button>

      {retry.isPending ? (
        <p className="mt-2 text-[12px] leading-snug text-[#666]" role="status">
          识别中…
        </p>
      ) : (
        problemLines.map((line, i) => (
          <p key={i} className="mt-1.5 text-[12px] leading-snug text-[#fa5151]">
            {line}
          </p>
        ))
      )}

      {bill.status !== "void" && (
        <div className="mt-1.5 flex items-center justify-end gap-3">
          {bill.isSample && <span className="mr-auto text-[11px] text-[#bbb]">示例</span>}
          {canRetry && (
            <button
              type="button"
              disabled={retry.isPending}
              onClick={() => retry.mutate()}
              className={actionClass}
            >
              {retry.isPending ? "识别中…" : "重试"}
            </button>
          )}
          <button type="button" onClick={() => onEdit(bill)} className={actionClass}>
            修改
          </button>
          <button type="button" onClick={() => setConfirmVoid(true)} className={actionClass}>
            作废
          </button>
        </div>
      )}

      {confirmVoid && (
        <ConfirmDialog
          title="作废这张账单？"
          message="作废后卡片变灰显示已作废，不再计入总数、总账单和差值，也不能再修改。"
          confirmText="作废"
          danger
          pending={voidBill.isPending}
          onCancel={() => setConfirmVoid(false)}
          onConfirm={() => voidBill.mutate()}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bill edit / detail
// ---------------------------------------------------------------------------

const MAX_PRICE_CENTS = 100_000_000;

/** Parse a price typed in whole yuan (digits only) to integer cents. */
function parsePriceInput(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  return Number(value) * 100;
}

interface EditRow {
  key: string;
  /** Existing recognized item id; null for a fragment/manual row. */
  itemId: number | null;
  kind: "item" | "fragment" | "manual";
  /** True when the row starts as a red problem row. */
  isProblem: boolean;
  /** Stored fragment for an unformable problem row, kept if untouched. */
  fragmentProblem: Bill["problems"][number] | null;
  /** Fixed display name for recognized items; typed name when no products. */
  name: string;
  unmatched: boolean;
  productId: number | null;
  price: string;
  category: string;
  quantity: number | null;
  unitPriceCents: number | null;
  amountCents: number | null;
  direction: "expense" | "income";
  rawText: string;
  /** Red problem explanation shown above the row （没识别清楚 etc.). */
  problem: string;
  /** Problem/manual rows can be deleted; normal items stay price-only. */
  deletable: boolean;
  qtyLabel: string;
}

export function BillEditModal({
  bill,
  products,
  notify,
  onClose,
}: {
  bill: Bill;
  products: Product[];
  notify: Notify;
  onClose: () => void;
}) {
  const invalidate = useInvalidateAll();
  const [rows, setRows] = useState<EditRow[]>(() => {
    const itemRows: EditRow[] = bill.items.map((item) => ({
      key: `item-${item.id}`,
      itemId: item.id,
      kind: "item" as const,
      isProblem: itemHasProblem(item),
      fragmentProblem: null,
      name: item.project,
      unmatched: item.unmatchedProduct,
      productId: item.productId,
      price: item.amountCents === null ? "" : centsToInput(Math.abs(item.amountCents)),
      category: item.category,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      amountCents: item.amountCents,
      direction: item.direction,
      rawText: item.rawText,
      problem: !itemHasProblem(item)
        ? ""
        : item.note.trim()
          ? item.note.trim()
          : item.unmatchedProduct
            ? item.amountCents === null
              ? `「${item.project}」不在产品列表，未计入，请选择已有产品并填写价格`
              : `「${item.project}」不在产品列表，未计入，请选择已有产品改正`
            : item.amountCents === null
              ? `「${item.project}」缺金额，暂按 ¥0 入账，请填写价格改正`
              : `「${item.project}」识别不确定，请核对产品和价格后保存`,
      deletable: itemHasProblem(item),
      qtyLabel: qtyUnitLabel(item),
    }));
    // Each off-bill problem (unmatched / unformable) becomes a red row
    // to fill in （选已有产品+填价格） or delete; until completed it stays
    // off the detail and out of the total. The quoted price, when one
    // was read, is prefilled but only counts once a product is chosen.
    const problemRows: EditRow[] = bill.problems.map((problem, i) => ({
      key: `problem-${i}`,
      itemId: null,
      kind: "fragment" as const,
      isProblem: true,
      fragmentProblem: problem,
      name: (problem.project ?? problem.fragment).slice(0, 60),
      unmatched: problem.kind === "unmatched",
      productId: problem.productId,
      price: problem.amountCents === null ? "" : centsToInput(Math.abs(problem.amountCents)),
      category: problem.category ?? "其他",
      quantity: null,
      unitPriceCents: null,
      amountCents: problem.amountCents,
      direction: problem.direction ?? "expense",
      rawText: problem.rawText ?? problem.fragment,
      problem: formatProblem(problem),
      deletable: true,
      qtyLabel: "",
    }));
    // Legacy cards counted uncertain places without stored detail.
    const generic = Math.max(0, bill.uncertainCount - bill.problems.length);
    for (let i = 0; i < generic; i++) {
      problemRows.push({
        key: `problem-legacy-${i}`,
        itemId: null,
        kind: "fragment" as const,
        isProblem: true,
        fragmentProblem: {
          kind: "unformable" as const,
          fragment: "",
          reason: "有 1 条没识别清楚",
          needed: "请点修改选择已有产品并填写价格，或删除该条",
          project: null,
          amountCents: null,
          direction: null,
          category: null,
          rawText: null,
          confidence: null,
          productId: null,
        },
        name: "",
        unmatched: false,
        productId: null,
        price: "",
        category: "其他",
        quantity: null,
        unitPriceCents: null,
        amountCents: null,
        direction: "expense",
        rawText: "",
        problem: "有 1 条没识别清楚，暂按 ¥0 入账，请选择产品并填写价格，或删除该条",
        deletable: true,
        qtyLabel: "",
      });
    }
    return [...itemRows, ...problemRows];
  });
  const [error, setError] = useState("");
  const showAddRow =
    bill.problems.length > 0 ||
    bill.uncertainCount > 0 ||
    bill.items.length === 0 ||
    bill.status === "failed" ||
    bill.status === "needs_text";

  const updateRow = (key: string, patch: Partial<EditRow>) => {
    setError("");
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };
  const deleteRow = (key: string) => {
    setError("");
    setRows((prev) => prev.filter((row) => row.key !== key));
  };
  const addRow = () => {
    setError("");
    setRows((prev) => [
      ...prev,
      {
        key: `manual-${Date.now()}-${prev.length}`,
        itemId: null,
        kind: "manual" as const,
        isProblem: false,
        fragmentProblem: null,
        name: "",
        unmatched: false,
        productId: null,
        price: "",
        category: "其他",
        quantity: null,
        unitPriceCents: null,
        amountCents: null,
        direction: "expense",
        rawText: "",
        problem: "",
        deletable: true,
        qtyLabel: "",
      },
    ]);
  };

  // A problem row is fixed once it has an existing product (or a name
  // when no product list exists) and a price; only then does an
  // off-bill problem appear as a detail row. Rows left incomplete
  // stay red — saving is never blocked by them.
  const rowComplete = (row: EditRow): boolean => {
    const cents = parsePriceInput(row.price);
    if (cents === null || cents > MAX_PRICE_CENTS) return false;
    if (row.kind === "item" && !row.isProblem) return true;
    return products.length > 0 ? row.productId !== null : row.name.trim() !== "";
  };
  const rowStillProblem = (row: EditRow): boolean => row.isProblem && !rowComplete(row);
  const rowIssue = (row: EditRow): string => {
    const cents = parsePriceInput(row.price);
    if (row.price !== "" && cents === null) return "价格不正确";
    if (cents !== null && cents > MAX_PRICE_CENTS) return "价格过大";
    if (row.kind === "manual" && !rowComplete(row)) return "请补齐添加的行，或删除该条";
    if (row.kind === "item" && !row.isProblem && row.price === "") return "请填写价格";
    return "";
  };
  const firstIssue = rows.map(rowIssue).find((issue) => issue !== "") ?? "";
  const remainingProblems = rows.filter(rowStillProblem).length;
  const canSave = rows.length > 0 && firstIssue === "";
  const hint =
    error ||
    (rows.length === 0
      ? "请添加明细，或作废这张账单"
      : firstIssue ||
        (remainingProblems > 0
          ? `还有 ${remainingProblems} 处有问题，保存后仍标红说明（不在产品列表的未计入），可继续修改`
          : ""));
  // Off-bill problems only count once completed into a product row.
  const totalCents = rows.reduce(
    (sum, row) =>
      sum + (row.kind === "fragment" && !rowComplete(row) ? 0 : (parsePriceInput(row.price) ?? 0)),
    0,
  );

  const save = useMutation({
    mutationFn: () => {
      // An off-bill problem not yet completed (no existing product or
      // no price) stays in `problems` with the user's partial choices
      // preserved — it never becomes an unmatched detail row.
      const incompleteFragment = (row: EditRow): boolean =>
        row.kind === "fragment" && !rowComplete(row);
      return api.updateBill({
        billId: bill.id,
        problems: rows.filter(incompleteFragment).flatMap((row) => {
          const base = row.fragmentProblem;
          if (!base) return [];
          return [
            {
              ...base,
              project: row.name.trim().slice(0, 60) || base.project,
              amountCents: parsePriceInput(row.price),
              direction: row.direction,
              category: row.category,
              rawText: row.rawText || base.rawText,
              productId: row.productId,
            },
          ];
        }),
        items: rows
          .filter((row) => !incompleteFragment(row))
          .map((row) => {
            const amountCents = parsePriceInput(row.price);
            const priceChanged =
              amountCents === null ||
              row.amountCents === null ||
              amountCents !== Math.abs(roundToYuanCents(row.amountCents));
            const chosen = row.productId
              ? products.find((p) => p.id === row.productId)
              : undefined;
            return {
              itemId: row.itemId,
              project: (chosen ? chosen.name : row.name.trim() || row.rawText.trim() || "没识别清楚").slice(0, 60),
              productId: chosen ? chosen.id : null,
              category: row.category,
              // A changed total no longer matches the old quantity x unit price.
              quantity: priceChanged ? null : row.quantity,
              unitPriceCents: priceChanged ? null : row.unitPriceCents,
              amountCents,
              direction: row.direction,
              rawText: row.rawText,
              problemNote: rowStillProblem(row) ? row.problem : "",
            };
          }),
      });
    },
    onSuccess: () => {
      notify("已保存");
      invalidate();
      onClose();
    },
    onError: (e) => setError(errMsg(e)),
  });

  const submit = () => {
    if (!canSave || save.isPending) return;
    setError("");
    save.mutate();
  };

  const productSelect = (row: EditRow, label: string) => (
    <select
      aria-label={label}
      value={row.productId ?? ""}
      onChange={(e) =>
        updateRow(row.key, { productId: e.target.value ? Number(e.target.value) : null })
      }
      className={`min-w-0 flex-1 rounded-md px-2 py-2 text-[14px] outline-none ${
        row.isProblem ? "bg-white" : "bg-[#f5f5f5]"
      } ${row.productId ? "text-[#191919]" : "text-[#fa5151]"}`}
    >
      <option value="">请选择产品</option>
      {(["single", "package"] as const).map((kind) => {
        const group = products.filter((p) => p.kind === kind);
        if (group.length === 0) return null;
        return (
          <optgroup key={kind} label={productKindLabel(kind)}>
            {group.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        );
      })}
    </select>
  );

  const priceInput = (row: EditRow, label: string) => {
    const cents = parsePriceInput(row.price);
    const invalid = row.price === "" || cents === null || cents > MAX_PRICE_CENTS;
    return (
      <span className="flex shrink-0 items-center gap-1 tabular-nums">
        <span aria-hidden="true">¥</span>
        <input
          aria-label={label}
          aria-invalid={invalid}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          enterKeyHint="done"
          value={row.price}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const value = e.target.value;
            if (value !== "" && (value.length > 12 || !/^\d+$/.test(value))) return;
            updateRow(row.key, { price: value });
          }}
          onBlur={() => {
            const valueCents = parsePriceInput(row.price);
            if (valueCents !== null && valueCents <= MAX_PRICE_CENTS) {
              updateRow(row.key, { price: centsToInput(valueCents) });
            }
          }}
          className={`w-24 rounded-md px-2 py-1.5 text-right text-[15px] tabular-nums outline-none ${
            row.isProblem ? "bg-white text-[#fa5151]" : "bg-[#f5f5f5] focus:bg-[#eeeeee]"
          } ${invalid ? "ring-1 ring-[#fa5151]/60" : ""}`}
        />
      </span>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="修改账单"
    >
      <div className="absolute inset-0 bg-black/45 fade-in" aria-hidden="true" />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="sheet-up relative flex max-h-[92dvh] w-full max-w-[430px] flex-col rounded-t-2xl bg-white pb-safe sm:mx-4 sm:rounded-2xl"
      >
        <div className="flex min-h-0 flex-1 flex-col px-4 pb-4 pt-4">
          <div className="min-h-0 overflow-y-auto">
            <div className="space-y-3">
              {rows.map((row, idx) => {
                const chosen = row.productId
                  ? products.find((p) => p.id === row.productId)
                  : undefined;
                const displayName = chosen ? chosen.name : row.name;
                const deleteButton = row.deletable ? (
                  <button
                    type="button"
                    aria-label={`删除第${idx + 1}条`}
                    onClick={() => deleteRow(row.key)}
                    className="shrink-0 px-1 py-1 text-[12px] leading-none text-[#fa5151] active:text-[#d93a3a]"
                  >
                    删除该条
                  </button>
                ) : null;
                const nameInput = (
                  <input
                    aria-label={`第${idx + 1}条项目名称`}
                    type="text"
                    maxLength={60}
                    value={row.name}
                    placeholder="项目名称"
                    onChange={(e) => updateRow(row.key, { name: e.target.value })}
                    className={`min-w-0 flex-1 rounded-md px-2 py-2 text-[14px] outline-none placeholder:text-[#bbb] ${
                      row.isProblem ? "bg-white text-[#fa5151]" : "bg-[#f5f5f5]"
                    }`}
                  />
                );
                return (
                  <div
                    key={row.key}
                    className={
                      row.isProblem
                        ? "-mx-2 rounded-lg bg-[#fff1f1] px-2 py-2 text-[#fa5151]"
                        : "-mx-2 px-2 py-0.5"
                    }
                  >
                    {row.problem && (
                      <p className="mb-1 text-[12px] leading-snug text-[#fa5151]">{row.problem}</p>
                    )}
                    {row.kind === "item" ? (
                      <>
                        <div className="flex items-center justify-between gap-3 text-[15px] leading-snug">
                          {row.isProblem && products.length === 0 ? (
                            nameInput
                          ) : (
                            <span className="min-w-0 break-words">
                              {displayProjectName(displayName)}
                              {row.qtyLabel}
                              {chosen && row.unmatched && chosen.name !== row.name && (
                                <span className="ml-1.5 text-[12px] text-[#bbb]">原文：{row.name}</span>
                              )}
                            </span>
                          )}
                          {priceInput(row, `第${idx + 1}条 ${displayName} 的价格`)}
                        </div>
                        {row.isProblem && (
                          <div className="mt-1 flex items-center gap-2">
                            {products.length > 0 ? (
                              productSelect(row, `为${row.name}选择产品`)
                            ) : (
                              <span className="flex-1" />
                            )}
                            {deleteButton}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="flex items-center gap-2">
                        {products.length > 0
                          ? productSelect(row, `第${idx + 1}条选择产品`)
                          : nameInput}
                        {priceInput(row, `第${idx + 1}条价格`)}
                        {deleteButton}
                      </div>
                    )}
                  </div>
                );
              })}
              {rows.length === 0 && <p className="text-[14px] text-[#999]">暂无明细</p>}
            </div>
            {showAddRow && (
              <button
                type="button"
                onClick={addRow}
                className="mt-3 px-1 py-1 text-[13px] leading-none text-[#07c160] active:text-[#06ad56]"
              >
                ＋ 添加一条
              </button>
            )}
            <div className="mt-2.5 border-t border-[#e5e5e5] pt-2.5 text-[14px] leading-snug">
              <p className="flex items-baseline justify-between gap-3 font-medium">
                <span>总数</span>
                <span className="tabular-nums">{fmtYuan(totalCents)}</span>
              </p>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <p role="status" className="min-w-0 flex-1 text-[13px] leading-snug text-[#fa5151]">
              {hint}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 rounded-lg bg-[#f5f5f5] px-5 py-2.5 text-[15px] text-[#191919] active:bg-[#eeeeee]"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!canSave || save.isPending}
              className="shrink-0 rounded-lg bg-[#07c160] px-5 py-2.5 text-[15px] font-medium text-white active:bg-[#06ad56] disabled:opacity-40"
            >
              {save.isPending ? "保存中…" : "保存"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function BillDetailModal({ billId, onClose }: { billId: number; onClose: () => void }) {
  const detail = useQuery({ queryKey: ["billDetail", billId], queryFn: () => api.getBillDetail({ billId }) });
  const bill = detail.data?.bill;
  return (
    <Sheet title="账单详情 · 计算过程" onClose={onClose}>
      {detail.isPending && <p className="py-8 text-center text-sm text-[#999]">加载中…</p>}
      {detail.error && <p className="py-8 text-center text-sm text-[#fa5151]">{errMsg(detail.error)}</p>}
      {bill && detail.data && (
        <div className="space-y-4 text-[14px]">
          <div className="rounded-xl bg-[#f5f5f5] p-3">
            <p className="flex justify-between py-0.5"><span className="text-[#999]">{kindLabel(bill.customerKind)}</span><span className="font-medium">{bill.customerName}{bill.customerDeleted ? "（已删除）" : ""}</span></p>
            <p className="flex justify-between py-0.5"><span className="text-[#999]">业务日期</span><span>{bill.businessDate}</span></p>
            <p className="flex justify-between py-0.5"><span className="text-[#999]">状态</span><span className={bill.status === "void" ? "font-medium text-[#999]" : ""}>{STATUS_LABEL[bill.status]}</span></p>
            <p className="flex justify-between gap-2 py-0.5"><span className="shrink-0 text-[#999]">识别方式</span><span className="text-right">{bill.isSample ? "示例数据（非 AI 识别）" : bill.aiModel ? `AI 识别 · ${bill.aiModel}` : "AI 识别"}</span></p>
            {bill.aiNote && <p className="py-0.5 text-[#666]">AI 说明：{bill.aiNote}</p>}
            {bill.aiError && <p className="py-0.5 text-[#fa5151]">AI 失败原因：{bill.aiError}</p>}
            {billProblemLines(bill)
              .filter((line) => !line.startsWith("识别失败") && !line.startsWith("还没识别"))
              .map((line, i) => (
                <p key={i} className="py-0.5 text-[#fa5151]">{line}</p>
              ))}
            <p className="flex justify-between py-0.5"><span className="text-[#999]">创建时间</span><span>{fmtDateTime(bill.createdAt)}</span></p>
            <p className="flex justify-between py-0.5"><span className="text-[#999]">入账时间</span><span>{bill.confirmedAt ? fmtDateTime(bill.confirmedAt) : "未入账"}</span></p>
            <p className="flex justify-between py-0.5 font-semibold"><span>总数</span><span>{fmtYuan(bill.expenseCents + bill.incomeCents)}</span></p>
          </div>

          <div>
            <h3 className="mb-1.5 font-semibold">原始文字</h3>
            <p className="whitespace-pre-wrap rounded-xl bg-[#f5f5f5] p-3 text-[#333]">
              {bill.rawText || detail.data.sourceContent || "（图片消息，由 AI 看图识别）"}
            </p>
            {detail.data.sourceContent && bill.rawText && detail.data.sourceContent !== bill.rawText && (
              <p className="mt-1.5 whitespace-pre-wrap rounded-xl bg-[#f5f5f5] p-3 text-[#666]">
                来源消息：{detail.data.sourceContent}
              </p>
            )}
          </div>

          <div>
            <h3 className="mb-1.5 font-semibold">明细与公式</h3>
            <ul className="divide-y divide-[#f0f0f0]">
              {bill.items.map((item) => (
                <li
                  key={item.id}
                  className={
                    bill.status === "void"
                      ? "py-2 text-[#999]"
                      : itemHasProblem(item)
                        ? "-mx-2 rounded-lg bg-[#fff1f1] px-2 py-2 text-[#fa5151]"
                        : "py-2"
                  }
                >
                  <p className="flex justify-between gap-2">
                    <span>
                      {item.project}
                      <span className="ml-1.5 rounded bg-[#f5f5f5] px-1 py-px text-[11px] text-[#999]">{item.category}</span>
                      <span className="ml-1 text-[12px] text-[#999]">{item.direction === "income" ? "收入" : "支出"}</span>
                    </span>
                    <span
                      className={`font-medium ${
                        bill.status === "void"
                          ? "text-[#999]"
                          : itemHasProblem(item)
                            ? "text-[#fa5151]"
                            : item.direction === "income"
                              ? "text-[#07c160]"
                              : ""
                      }`}
                    >
                      {item.amountCents === null ? "¥0" : fmtYuan(item.amountCents)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#999]">
                    {item.quantity !== null &&
                    item.unitPriceCents !== null &&
                    item.amountCents !== null &&
                    Math.round(item.quantity * roundToYuanCents(item.unitPriceCents)) ===
                      roundToYuanCents(item.amountCents)
                      ? `公式：${item.quantity} × ${fmtYuan(item.unitPriceCents)} = ${fmtYuan(item.amountCents)}`
                      : `原始：${item.rawText}`}
                    {" · "}置信度 {item.confidence}%
                  </p>
                  {item.note && item.note !== "示例数据" && (
                    <p className={`mt-0.5 text-[12px] ${item.needsAttention ? "text-[#fa5151]" : "text-[#d97c06]"}`}>{item.note}</p>
                  )}
                </li>
              ))}
              {bill.items.length === 0 && (
                <li className="py-2 text-[#999]">
                  {bill.status === "void"
                    ? "暂无明细，这张账单已作废，不计入任何总数。"
                    : "暂无明细，可在聊天卡片上点「修改」选择已有产品补齐，或作废这张账单。"}
                </li>
              )}
            </ul>
            <p className="mt-1 text-[13px] font-medium">
              总数 {fmtYuan(bill.expenseCents + bill.incomeCents)}
            </p>
          </div>

          <div>
            <h3 className="mb-1.5 font-semibold">修改记录</h3>
            {detail.data.edits.length === 0 ? (
              <p className="text-[#999]">暂无记录</p>
            ) : (
              <ul className="space-y-1.5">
                {detail.data.edits.map((e) => (
                  <li key={e.id} className="flex gap-2 text-[13px]">
                    <span className="shrink-0 text-[#999]">{fmtDateTime(e.createdAt)}</span>
                    <span>{e.summary}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Settlement
// ---------------------------------------------------------------------------

export function SettlementSheet({
  customerId,
  defaultDate,
  notify,
  onClose,
}: {
  customerId: number;
  defaultDate: string;
  notify: Notify;
  onClose: () => void;
}) {
  const invalidate = useInvalidateAll();
  const data = useQuery({
    queryKey: ["settlements", customerId],
    queryFn: () => api.listSettlements({ customerId }),
  });
  const [amount, setAmount] = useState("");
  const [settleDate, setSettleDate] = useState(defaultDate);
  const [remark, setRemark] = useState("");
  const [error, setError] = useState("");
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const add = useMutation({
    mutationFn: (amountCents: number) => api.addSettlement({ customerId, amountCents, settleDate, remark: remark.trim() }),
    onSuccess: () => {
      setAmount("");
      setRemark("");
      notify("结算已登记");
      invalidate();
    },
    onError: (e) => setError(errMsg(e)),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteSettlement({ id }),
    onSuccess: () => {
      setDeleteId(null);
      notify("结算记录已删除");
      invalidate();
    },
    onError: (e) => notify(errMsg(e)),
  });

  const inputCls = "w-full rounded-lg bg-[#f5f5f5] px-3 py-2.5 text-[15px] outline-none placeholder:text-[#bbb]";
  return (
    <Sheet title={`结算 · ${data.data?.customerName ?? ""}`} onClose={onClose}>
      {data.isPending && <p className="py-6 text-center text-sm text-[#999]">加载中…</p>}
      {data.error && <p className="py-6 text-center text-sm text-[#fa5151]">{errMsg(data.error)}</p>}
      {data.data && (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              { label: "应结（已入账净额累计）", value: data.data.dueCents },
              { label: "已结算", value: data.data.settledCents },
              { label: "未结算", value: data.data.unsettledCents },
            ].map((m) => (
              <div key={m.label} className="rounded-xl bg-[#f5f5f5] px-1 py-3">
                <p className={`text-[16px] font-semibold ${m.label === "未结算" && m.value !== 0 ? "text-[#d97c06]" : ""}`}>
                  {fmtYuan(m.value)}
                </p>
                <p className="mt-0.5 text-[11px] leading-tight text-[#999]">{m.label}</p>
              </div>
            ))}
          </div>

          <h3 className="mt-5 mb-2 font-semibold">登记结算</h3>
          <div className="space-y-2">
            <label className="block">
              <span className="mb-1 block text-[12px] text-[#999]">结算金额（元）</span>
              <input
                aria-label="结算金额"
                value={amount}
                onChange={(e) => {
                  const value = e.target.value;
                  if (value === "" || /^\d+$/.test(value)) {
                    setAmount(value);
                    setError("");
                  }
                }}
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="支持部分结算，如 200"
                className={inputCls}
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[12px] text-[#999]">结算日期</span>
                <input
                  aria-label="结算日期"
                  type="date"
                  value={settleDate}
                  onChange={(e) => setSettleDate(e.target.value)}
                  className={inputCls}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[12px] text-[#999]">备注</span>
                <input
                  {...FIELDS.addSettlement.remark}
                  aria-label="结算备注"
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  placeholder="如 微信转账"
                  className={inputCls}
                />
              </label>
            </div>
            {error && <p className="text-[13px] text-[#fa5151]">{error}</p>}
            <button
              type="button"
              disabled={add.isPending}
              onClick={() => {
                const cents = parseYuanInput(amount);
                if (cents === null || cents <= 0) {
                  setError("请填写大于 0 的结算金额（整数）");
                  return;
                }
                if (!settleDate) {
                  setError("请选择结算日期");
                  return;
                }
                setError("");
                add.mutate(cents);
              }}
              className="w-full rounded-xl bg-[#07c160] py-3 text-[16px] font-medium text-white disabled:opacity-50"
            >
              {add.isPending ? "登记中…" : "登记结算"}
            </button>
          </div>

          <h3 className="mt-5 mb-1 font-semibold">历史结算记录</h3>
          {data.data.records.length === 0 ? (
            <p className="py-3 text-sm text-[#999]">暂无结算记录</p>
          ) : (
            <ul className="divide-y divide-[#f0f0f0]">
              {data.data.records.map((r) => (
                <li key={r.id} className="flex items-center gap-2 py-2.5">
                  <div className="flex-1">
                    <p className="font-medium">{fmtYuan(r.amountCents)}{r.isSample ? "（示例）" : ""}</p>
                    <p className="text-[12px] text-[#999]">
                      {r.settleDate}
                      {r.remark ? ` · ${r.remark}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="删除这条结算记录"
                    onClick={() => setDeleteId(r.id)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#fff1f1] text-[#fa5151]"
                  >
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {deleteId !== null && (
        <ConfirmDialog
          title="删除结算记录？"
          message="删除后未结算金额将重新计算。"
          confirmText="删除"
          danger
          pending={remove.isPending}
          onCancel={() => setDeleteId(null)}
          onConfirm={() => remove.mutate(deleteId)}
        />
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Customer form (create: avatar + name only; edit adds remark)
// ---------------------------------------------------------------------------

export function CustomerFormSheet({
  customer,
  kind,
  notify,
  onClose,
  onCreated,
}: {
  customer: Pick<StateCustomer, "id" | "name" | "remark" | "avatarColor" | "avatarUrl"> | null;
  kind: ContactKind;
  notify: Notify;
  onClose: () => void;
  onCreated?: (id: number) => void;
}) {
  const label = kindLabel(kind);
  const invalidate = useInvalidateAll();
  const [name, setName] = useState(customer?.name ?? "");
  const [remark, setRemark] = useState(customer?.remark ?? "");
  const [color, setColor] = useState(customer?.avatarColor ?? AVATAR_COLORS[0] ?? "#07c160");
  const [avatar, setAvatar] = useState<UploadPayload | null>(null);
  const [preview, setPreview] = useState<string | null>(customer?.avatarUrl ?? null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (preview?.startsWith("blob:")) URL.revokeObjectURL(preview);
  }, [preview]);

  const pickFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const upload = await fileToUpload(file, 512);
      setAvatar(upload);
      setRemoveAvatar(false);
      setPreview(URL.createObjectURL(file));
    } catch (e) {
      setError(errMsg(e));
    }
  };

  const save = useMutation({
    mutationFn: async () => {
      if (customer) {
        await api.updateCustomer({
          id: customer.id,
          name: name.trim(),
          remark: remark.trim(),
          avatarColor: color,
          avatar: avatar ?? undefined,
          removeAvatar,
        });
        return customer.id;
      }
      const r = await api.createCustomer({ kind, name: name.trim(), avatarColor: color, avatar: avatar ?? undefined });
      return r.id;
    },
    onSuccess: (id) => {
      notify(customer ? `${label}资料已保存` : `${label}已创建`);
      invalidate();
      onClose();
      if (!customer) onCreated?.(id);
    },
    onError: (e) => setError(errMsg(e)),
  });

  const inputCls = "w-full rounded-lg bg-[#f5f5f5] px-3 py-2.5 text-[16px] outline-none placeholder:text-[#bbb]";
  return (
    <Sheet title={customer ? `编辑${label}` : `创建${label}`} onClose={onClose}>
      <div className="flex flex-col items-center pt-1">
        <Avatar name={name || label} avatarUrl={preview} color={color} size={72} />
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1 rounded-full bg-[#f5f5f5] px-3 py-1.5 text-[13px] text-[#333]"
          >
            <ImagePlus size={15} /> 上传头像
          </button>
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            className="flex items-center gap-1 rounded-full bg-[#f5f5f5] px-3 py-1.5 text-[13px] text-[#333]"
          >
            <Camera size={15} /> 拍照
          </button>
          {preview && (
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                setAvatar(null);
                setRemoveAvatar(true);
              }}
              className="rounded-full bg-[#f5f5f5] px-3 py-1.5 text-[13px] text-[#fa5151]"
            >
              移除头像
            </button>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          aria-label="选择头像图片"
          className="hidden"
          onChange={(e) => void pickFile(e.target.files?.[0])}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="拍照作为头像"
          className="hidden"
          onChange={(e) => void pickFile(e.target.files?.[0])}
        />
        {!preview && (
          <div className="mt-3 flex items-center gap-2" role="group" aria-label="选择头像颜色">
            {AVATAR_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`头像颜色 ${c}`}
                onClick={() => setColor(c)}
                className={`h-8 w-8 rounded-full ${color === c ? "ring-2 ring-offset-2 ring-[#07c160]" : ""}`}
                style={{ background: c }}
              />
            ))}
          </div>
        )}
        <p className="mt-2 text-[12px] text-[#999]">不上传时使用彩色首字头像</p>
      </div>

      <label className="mt-5 block">
        <span className="mb-1 block text-[13px] text-[#666]">{label}名称（必填）</span>
        <input
          {...FIELDS.createCustomer.name}
          aria-label={`${label}名称`}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError("");
          }}
          placeholder={kind === "supplier" ? "如 XX 批发部、老王供货" : "如 阿明、XX 便利店"}
          className={inputCls}
        />
      </label>
      {customer && (
        <label className="mt-3 block">
          <span className="mb-1 block text-[13px] text-[#666]">备注</span>
          <input
            {...FIELDS.updateCustomer.remark}
            aria-label={`${label}备注`}
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            placeholder="如 每周结一次"
            className={inputCls}
          />
        </label>
      )}
      {error && <p className="mt-2 text-[13px] text-[#fa5151]">{error}</p>}
      <button
        type="button"
        disabled={save.isPending}
        onClick={() => {
          if (!name.trim()) {
            setError(`请填写${label}名称`);
            return;
          }
          save.mutate();
        }}
        className="mt-5 w-full rounded-xl bg-[#07c160] py-3 text-[16px] font-medium text-white disabled:opacity-50"
      >
        {save.isPending ? "保存中…" : customer ? "保存" : `创建${label}`}
      </button>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Category manager
// ---------------------------------------------------------------------------

export function CategoryManager({ categories, notify }: { categories: Category[]; notify: Notify }) {
  const invalidate = useInvalidateAll();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);

  const save = useMutation({
    mutationFn: () => api.saveCategory({ id: editingId ?? undefined, name: name.trim() }),
    onSuccess: () => {
      notify(editingId ? "分类已保存，AI 下次识别会参考新清单" : "分类已添加，AI 识别时会参考");
      setEditingId(null);
      setName("");
      invalidate();
    },
    onError: (e) => setError(errMsg(e)),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteCategory({ id }),
    onSuccess: () => {
      setDeleteTarget(null);
      notify("分类已删除，历史账单不变");
      invalidate();
    },
    onError: (e) => notify(errMsg(e)),
  });

  const inputCls = "w-full rounded-lg bg-[#f5f5f5] px-3 py-2.5 text-[15px] outline-none placeholder:text-[#bbb]";
  return (
    <div>
      <p className="text-[13px] leading-relaxed text-[#999]">
        分类清单会作为参考提供给 AI，由 AI 理解语义后判断每条账目属于哪个分类，不靠关键词匹配。修改后只影响新识别，历史账单不变。
      </p>
      <ul className="mt-3 divide-y divide-[#f0f0f0] rounded-xl bg-white px-3">
        {categories.map((c) => (
          <li key={c.id} className="flex items-center gap-2 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {c.name}
                {c.isPreset && <span className="ml-1.5 text-[11px] text-[#bbb]">预置</span>}
              </p>
            </div>
            <button
              type="button"
              aria-label={`编辑分类${c.name}`}
              onClick={() => {
                setEditingId(c.id);
                setName(c.name);
                setError("");
              }}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#f5f5f5] text-[#666]"
            >
              <Pencil size={15} />
            </button>
            <button
              type="button"
              aria-label={`删除分类${c.name}`}
              onClick={() => setDeleteTarget(c)}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#fff1f1] text-[#fa5151]"
            >
              <Trash2 size={15} />
            </button>
          </li>
        ))}
        {categories.length === 0 && <li className="py-4 text-sm text-[#999]">暂无分类，AI 识别将全部归入「其他」。</li>}
      </ul>

      <h3 className="mt-5 mb-2 font-semibold">{editingId ? "编辑分类" : "新增分类"}</h3>
      <div className="space-y-2">
        <input
          {...FIELDS.saveCategory.name}
          aria-label="分类名称"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="分类名称，如 房租"
          className={inputCls}
        />
        {error && <p className="text-[13px] text-[#fa5151]">{error}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={save.isPending}
            onClick={() => {
              if (!name.trim()) {
                setError("请填写分类名称");
                return;
              }
              setError("");
              save.mutate();
            }}
            className="flex-1 rounded-xl bg-[#07c160] py-2.5 text-[15px] font-medium text-white disabled:opacity-50"
          >
            {save.isPending ? "保存中…" : editingId ? "保存分类" : "添加分类"}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setName("");
              }}
              className="rounded-xl bg-[#f5f5f5] px-4 py-2.5 text-[15px] text-[#666]"
            >
              取消编辑
            </button>
          )}
        </div>
      </div>

      {deleteTarget && (
        <ConfirmDialog
          title={`删除分类「${deleteTarget.name}」？`}
          message="历史账单的分类标签保持不变；之后 AI 识别不再参考该分类。"
          confirmText="删除"
          danger
          pending={remove.isPending}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => remove.mutate(deleteTarget.id)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Contact summary sheet （账单 / 统计 / 信息，客户与供应商共用）
// ---------------------------------------------------------------------------

export function CustomerSummarySheet({
  customerId,
  date,
  mode,
  onClose,
  onDetail,
  onEditCustomer,
  onDeleteCustomer,
  onSettlement,
}: {
  customerId: number;
  date: string;
  mode: "bills" | "stats" | "info";
  onClose: () => void;
  onDetail: (billId: number) => void;
  onEditCustomer: () => void;
  onDeleteCustomer: () => void;
  onSettlement: () => void;
}) {
  const data = useQuery({
    queryKey: ["customerSummary", customerId, date],
    queryFn: () => api.getCustomerSummary({ customerId, date }),
  });
  const label = kindLabel(data.data?.customer.kind ?? "customer");
  const title = mode === "bills" ? `${label}账单` : mode === "stats" ? `${label}统计` : `${label}信息`;
  const maxCat = Math.max(1, ...(data.data?.byCategory.map((c) => c.expenseCents + c.incomeCents) ?? [1]));

  return (
    <Sheet title={`${title} · ${data.data?.customer.name ?? ""}`} onClose={onClose}>
      {data.isPending && <p className="py-6 text-center text-sm text-[#999]">加载中…</p>}
      {data.error && <p className="py-6 text-center text-sm text-[#fa5151]">{errMsg(data.error)}</p>}
      {data.data && mode === "bills" && (
        <div>
          <p className="text-[13px] text-[#999]">{fmtDateLabel(date)} 的账单（切换记账日期后同步变化）</p>
          {data.data.dayBills.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#999]">当日暂无账单，去聊天发送如「苹果 100」即可记账。</p>
          ) : (
            <ul className="mt-2 divide-y divide-[#f0f0f0]">
              {data.data.dayBills.map((b) => (
                <li key={b.id}>
                  <button type="button" onClick={() => onDetail(b.id)} className="w-full py-2.5 text-left" aria-label={`查看账单详情 ${b.items[0]?.project ?? ""}`}>
                    <p className="flex justify-between gap-2">
                      <span className="min-w-0 truncate">
                        {b.status === "needs_text" ? "图片待 AI 识别" : b.status === "failed" ? "AI 识别失败" : b.items.map((i) => i.project).join("、") || "账单"}
                      </span>
                      <span className="shrink-0 font-medium">{fmtYuan(b.netCents)}</span>
                    </p>
                    <p className="mt-0.5 text-[12px] text-[#999]">
                      {STATUS_LABEL[b.status]} · {b.items.length} 条 · 支出 {fmtYuan(b.expenseCents)} · 收入 {fmtYuan(b.incomeCents)}
                      {billProblemCount(b) > 0 && (
                        <span className="text-[#fa5151]"> · {billProblemCount(b)} 处有问题标红</span>
                      )}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {data.data && mode === "stats" && (
        <div>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              { label: "累计支出", value: fmtYuan(data.data.allTimeExpenseCents) },
              { label: "累计收入", value: fmtYuan(data.data.allTimeIncomeCents) },
              { label: "累计净额", value: fmtYuan(data.data.allTimeNetCents) },
            ].map((m) => (
              <div key={m.label} className="rounded-xl bg-[#f5f5f5] px-1 py-3">
                <p className="text-[15px] font-semibold">{m.value}</p>
                <p className="mt-0.5 text-[11px] text-[#999]">{m.label}</p>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[13px] text-[#999]">
            已入账共 {data.data.allTimeItemCount} 条 · 未结算 {fmtYuan(data.data.settlement.unsettledCents)}
          </p>
          <h3 className="mt-4 mb-2 font-semibold">分类分布（累计已入账）</h3>
          {data.data.byCategory.length === 0 ? (
            <p className="text-sm text-[#999]">暂无已入账账单</p>
          ) : (
            <ul className="space-y-2.5">
              {data.data.byCategory.map((c) => (
                <li key={c.category}>
                  <p className="flex justify-between text-[13px]">
                    <span>{c.category} <span className="text-[#999]">{c.count} 条</span></span>
                    <span>支出 {fmtYuan(c.expenseCents)} · 收入 {fmtYuan(c.incomeCents)}</span>
                  </p>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#f0f0f0]">
                    <div
                      className="h-full rounded-full bg-[#07c160]"
                      style={{ width: `${Math.max(3, ((c.expenseCents + c.incomeCents) / maxCat) * 100)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={onSettlement}
            className="mt-5 w-full rounded-xl bg-[#07c160] py-3 text-[16px] font-medium text-white"
          >
            登记结算
          </button>
        </div>
      )}
      {data.data && mode === "info" && (
        <div>
          <div className="flex items-center gap-3">
            <Avatar name={data.data.customer.name} avatarUrl={data.data.customer.avatarUrl} color={data.data.customer.avatarColor} size={56} />
            <div>
              <p className="text-[17px] font-semibold">{data.data.customer.name}</p>
              <p className="text-[13px] text-[#999]">{data.data.customer.remark || "暂无备注"}</p>
            </div>
          </div>
          <div className="mt-4 space-y-1 rounded-xl bg-[#f5f5f5] p-3 text-[14px]">
            <p className="flex justify-between"><span className="text-[#999]">创建时间</span><span>{fmtDateTime(data.data.customer.createdAt)}</span></p>
            <p className="flex justify-between"><span className="text-[#999]">累计净额（已入账）</span><span>{fmtYuan(data.data.allTimeNetCents)}</span></p>
            <p className="flex justify-between"><span className="text-[#999]">未结算</span><span>{fmtYuan(data.data.settlement.unsettledCents)}</span></p>
          </div>
          <button type="button" onClick={onEditCustomer} className="mt-4 w-full rounded-xl bg-[#f5f5f5] py-3 text-[15px]">
            编辑名称 / 头像 / 备注
          </button>
          <button type="button" onClick={onSettlement} className="mt-2 w-full rounded-xl bg-[#f5f5f5] py-3 text-[15px]">
            登记结算
          </button>
          <button type="button" onClick={onDeleteCustomer} className="mt-2 w-full rounded-xl bg-[#fff1f1] py-3 text-[15px] text-[#fa5151]">
            删除{label}
          </button>
          <p className="mt-2 text-center text-[12px] text-[#999]">删除后{label}不再出现在列表，历史账单保留并可在总账单中追溯。</p>
        </div>
      )}
    </Sheet>
  );
}
