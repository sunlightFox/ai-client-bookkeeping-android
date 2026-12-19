import type { ApiResponse } from "./api";
import type { api } from "./api";

export type StateData = ApiResponse<typeof api, "getState">;
export type StateCustomer = StateData["customers"][number];
export type Category = StateData["categories"][number];
/** A recognition product: 单个产品 or 套餐 (also one product). No price. */
export type Product = StateData["products"][number];
export function productKindLabel(kind: Product["kind"]): string {
  return kind === "package" ? "套餐" : "单个产品";
}
/**
 * A package's 包含 display text: ticked single-product names joined
 * with 、, or legacy hand-written text for packages saved before
 * ticking existed. Empty for single products and empty packages.
 */
export function packageContainsText(product: Product): string {
  if (product.kind !== "package") return "";
  if (product.containsNames.length > 0) return product.containsNames.join("、");
  return product.contains.trim();
}
export type ChatData = ApiResponse<typeof api, "getChat">;
export type Bill = ChatData["bills"][number];
export type BillItem = Bill["items"][number];
export type ChatMessage = ChatData["messages"][number];
/** Two independent contact lists: 客户 and 供应商. */
export type ContactKind = StateCustomer["kind"];
export function kindLabel(kind: ContactKind): string {
  return kind === "supplier" ? "供应商" : "客户";
}

/** All amounts are whole yuan: round cents to the nearest yuan (half up). */
export function roundToYuanCents(cents: number): number {
  return Math.sign(cents) * Math.round(Math.abs(cents) / 100) * 100;
}

/**
 * Display an amount as a positive whole-yuan value with no sign (¥14,
 * 净额 ¥28) — for every customer, item, net and total alike.
 */
export function fmtYuan(cents: number): string {
  const rounded = roundToYuanCents(cents);
  return `¥${(Math.abs(rounded) / 100).toLocaleString("zh-CN")}`;
}

export function todayLocal(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function fmtDateLabel(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${WEEKDAYS[d.getUTCDay()] ?? ""}`;
}

export function fmtDateShort(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
}

export function fmtTime(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function fmtListTime(iso: string): string {
  const d = new Date(iso);
  const today = todayLocal();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (day === today) return fmtTime(iso);
  if (day === addDays(today, -1)) return "昨天";
  if (d.getFullYear() === new Date().getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

export function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${fmtTime(iso)}`;
}

/** Parse a whole-yuan input string to integer cents; null when blank/invalid. */
export function parseYuanInput(value: string): number | null {
  const t = value.trim();
  if (!/^\d+$/.test(t)) return null;
  return Number(t) * 100;
}

export function centsToInput(cents: number | null): string {
  if (cents === null) return "";
  return String(Math.abs(roundToYuanCents(cents)) / 100);
}

export function errMsg(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "操作失败，请重试";
}

export interface UploadPayload {
  dataBase64: string;
  mimeType: string;
  fileName: string;
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.includes(",") ? result.slice(result.indexOf(",") + 1) : result);
    };
    reader.onerror = () => reject(new Error("文件读取失败"));
    reader.readAsDataURL(file);
  });
}

/**
 * Prepare an upload. Images are normalized to JPEG/PNG (the formats the
 * Muse multimodal AI accepts) and downscaled only when very large, so
 * screenshots and handwriting stay readable for AI recognition.
 */
export async function fileToUpload(file: File, maxDim = 2560): Promise<UploadPayload> {
  if (!file.type.startsWith("image/")) {
    return { dataBase64: await readAsBase64(file), mimeType: file.type || "application/octet-stream", fileName: file.name };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("图片读取失败"));
      el.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    if (scale >= 1 && file.size < 2_500_000 && (file.type === "image/jpeg" || file.type === "image/png")) {
      return { dataBase64: await readAsBase64(file), mimeType: file.type, fileName: file.name };
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) throw new Error("图片处理失败");
    ctx2d.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
    return {
      dataBase64: dataUrl.slice(dataUrl.indexOf(",") + 1),
      mimeType: "image/jpeg",
      fileName: file.name.replace(/\.[^.]+$/, "") + ".jpg",
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const AVATAR_COLORS = ["#07c160", "#fa9d3b", "#576b95", "#fa5151", "#10aeff", "#6467f0", "#ff8f1f", "#07a8a0"];

export const STATUS_LABEL: Record<Bill["status"], string> = {
  // Recognition posts directly; pending is legacy and already counts.
  pending: "已入账",
  confirmed: "已入账",
  void: "已作废",
  needs_text: "待识别",
  failed: "识别失败",
};

/** A detail row that stands out red until fixed in 修改账单. */
export function itemHasProblem(item: BillItem): boolean {
  return item.needsAttention || item.unmatchedProduct || item.amountCents === null || item.amountMismatch;
}

/** Red problems on a bill (flagged items + off-bill problem explanations). */
export function billProblemCount(bill: Bill): number {
  if (bill.status === "void") return 0;
  const total =
    bill.items.filter(itemHasProblem).length + Math.max(bill.problems.length, bill.uncertainCount);
  if (total > 0) return total;
  return bill.status === "failed" || bill.status === "needs_text" ? 1 : 0;
}

/** Re-read a stored chat image so it can be sent to the AI again on retry. */
export async function blobUrlToUpload(url: string, fileName: string): Promise<UploadPayload> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("原图片读取失败，请重新发送这张图片");
  const blob = await res.blob();
  const file = new File([blob], fileName || "image.jpg", { type: blob.type || "image/jpeg" });
  return fileToUpload(file);
}
