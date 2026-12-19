import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
Camera,
Check,
ChevronDown,
ChevronLeft,
ChevronUp,
FileUp,
ImagePlus,
Keyboard,
Loader2,
MessagesSquare,
Mic,
MoreHorizontal,
Package,
Pencil,
Plus,
ReceiptText,
Search,
Settings,
Smile,
Store,
Sparkles,
Trash2,
Wallet,
X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import {
Avatar,
BillCard,
billProblemFragments,
BillDetailModal,
BillEditModal,
ConfirmDialog,
CustomerFormSheet,
CustomerSummarySheet,
DateSwitcher,
SettlementSheet,
Sheet,
SystemAvatar,
UserAvatar,
useInvalidateAll,
type Notify,
} from "./components";
import {
STATUS_LABEL, errMsg,
fileToUpload,
fmtDateLabel,
fmtDateShort,
fmtListTime,
fmtTime,
billProblemCount,
fmtYuan,
itemHasProblem,
kindLabel,
packageContainsText,
productKindLabel,
todayLocal,
type Bill,
type ContactKind,
type Product,
type StateCustomer,
type StateData
} from "./lib";

const FIELDS = actionFields<typeof Actions>();

type Tab = "customers" | "suppliers" | "ledger" | "settings";
type SummaryMode = "bills" | "stats" | "info";

interface Handlers {
  openChat: (customerId: number) => void;
  createCustomer: (kind: ContactKind) => void;
  editCustomer: (customer: StateCustomer) => void;
  editCustomerById: (customerId: number) => void;
  deleteCustomer: (customer: { id: number; name: string; kind: ContactKind }) => void;
  editBill: (bill: Bill) => void;
  billDetail: (billId: number) => void;
  settlement: (customerId: number) => void;
  summary: (customerId: number, mode: SummaryMode) => void;
  requestDateChange: (date: string) => void;
  loadSample: () => void;
  goCustomers: () => void;
}

export function App() {
  const invalidate = useInvalidateAll();
  const queryClient = useQueryClient();
  const today = useMemo(() => todayLocal(), []);
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({ today }) });

  const [tab, setTab] = useState<Tab>("customers");
  const [chatId, setChatId] = useState<number | null>(null);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | undefined>(undefined);
  const notify: Notify = (message) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  };

  const [customerForm, setCustomerForm] = useState<{ customer: StateCustomer | null; kind: ContactKind } | null>(null);
  const [settlementId, setSettlementId] = useState<number | null>(null);
  const [billEdit, setBillEdit] = useState<Bill | null>(null);
  const [billDetailId, setBillDetailId] = useState<number | null>(null);
  const [summarySheet, setSummarySheet] = useState<{ customerId: number; mode: SummaryMode } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string; kind: ContactKind } | null>(null);

  const data = state.data;
  const currentDate = data?.currentDate ?? today;

  const setDate = useMutation({
    mutationFn: (date: string) => api.setCurrentDate({ date }),
    onSuccess: (_r, date) => {
      notify(`记账日期已切换到 ${fmtDateLabel(date)}`);
      invalidate();
    },
    onError: (e) => notify(errMsg(e)),
  });

  const deleteCustomerMut = useMutation({
    mutationFn: (id: number) => api.deleteCustomer({ id }),
    onSuccess: () => {
      setDeleteTarget(null);
      setSummarySheet(null);
      setChatId(null);
      notify("已删除，历史账单保留在总账单中");
      invalidate();
    },
    onError: (e) => notify(errMsg(e)),
  });

  const loadSampleMut = useMutation({
    mutationFn: () => api.loadSample({ date: currentDate }),
    onSuccess: () => {
      notify("示例数据已载入，可在「设置」中清空");
      setTab("customers");
      invalidate();
    },
    onError: (e) => notify(errMsg(e)),
  });

  const handlers: Handlers = {
    openChat: (id) => setChatId(id),
    createCustomer: (kind) => setCustomerForm({ customer: null, kind }),
    editCustomer: (customer) => setCustomerForm({ customer, kind: customer.kind }),
    editCustomerById: (id) => {
      const customer = data?.customers.find((c) => c.id === id);
      if (customer) setCustomerForm({ customer, kind: customer.kind });
      else notify("该联系人不在列表中，可能已删除");
    },
    deleteCustomer: (customer) => setDeleteTarget(customer),
    editBill: (bill) => setBillEdit(bill),
    billDetail: (billId) => setBillDetailId(billId),
    settlement: (id) => setSettlementId(id),
    summary: (customerId, mode) => setSummarySheet({ customerId, mode }),
    requestDateChange: (date) => {
      if (date === currentDate) return;
      setDate.mutate(date);
    },
    loadSample: () => loadSampleMut.mutate(),
    goCustomers: () => {
      setChatId(null);
      setTab("customers");
    },
  };

  return (
    <div className="mx-auto flex h-dvh w-full max-w-[430px] flex-col bg-white shadow-[0_0_24px_rgba(0,0,0,0.08)] sm:border-x sm:border-[#ddd]">
      {state.isPending ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[#999]">
          <ReceiptText size={40} className="text-[#07c160]" />
          <p className="text-sm">加载中…</p>
        </div>
      ) : state.error || !data ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
          <p className="text-[15px] text-[#fa5151]">{state.error ? errMsg(state.error) : "加载失败"}</p>
          <button
            type="button"
            onClick={() => void queryClient.invalidateQueries()}
            className="rounded-full bg-[#07c160] px-5 py-2 text-white"
          >
            重新加载
          </button>
        </div>
      ) : chatId !== null ? (
        <ChatView
          key={`${chatId}-${currentDate}`}
          customerId={chatId}
          date={currentDate}
          notify={notify}
          handlers={handlers}
          onBack={() => setChatId(null)}
        />
      ) : (
        <>
          <div className="flex min-h-0 flex-1 flex-col">
            {tab === "customers" && <CustomersView kind="customer" state={data} notify={notify} handlers={handlers} />}
            {tab === "suppliers" && <CustomersView kind="supplier" state={data} notify={notify} handlers={handlers} />}
            {tab === "ledger" && <LedgerView state={data} notify={notify} handlers={handlers} />}
            {tab === "settings" && <SettingsView state={data} notify={notify} handlers={handlers} />}
          </div>
          <BottomNav tab={tab} setTab={setTab} problemCount={data.totals.problemBillCount} />
        </>
      )}

      {customerForm && (
        <CustomerFormSheet
          customer={customerForm.customer}
          kind={customerForm.kind}
          notify={notify}
          onClose={() => setCustomerForm(null)}
          onCreated={(id) => setChatId(id)}
        />
      )}
      {settlementId !== null && (
        <SettlementSheet
          customerId={settlementId}
          defaultDate={currentDate}
          notify={notify}
          onClose={() => setSettlementId(null)}
        />
      )}
      {billEdit && data && (
        <BillEditModal
          key={billEdit.id}
          bill={billEdit}
          products={data.products}
          notify={notify}
          onClose={() => setBillEdit(null)}
        />
      )}
      {billDetailId !== null && <BillDetailModal billId={billDetailId} onClose={() => setBillDetailId(null)} />}
      {summarySheet && (
        <CustomerSummarySheet
          customerId={summarySheet.customerId}
          date={currentDate}
          mode={summarySheet.mode}
          onClose={() => setSummarySheet(null)}
          onDetail={(billId) => setBillDetailId(billId)}
          onEditCustomer={() => {
            const id = summarySheet.customerId;
            setSummarySheet(null);
            handlers.editCustomerById(id);
          }}
          onDeleteCustomer={() => {
            const customer = data?.customers.find((c) => c.id === summarySheet.customerId);
            setDeleteTarget({ id: summarySheet.customerId, name: customer?.name ?? "该联系人", kind: customer?.kind ?? "customer" });
          }}
          onSettlement={() => {
            const id = summarySheet.customerId;
            setSummarySheet(null);
            setSettlementId(id);
          }}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          title={`删除${kindLabel(deleteTarget.kind)}「${deleteTarget.name}」？`}
          message={`删除后该${kindLabel(deleteTarget.kind)}不再出现在${kindLabel(deleteTarget.kind)}列表，也不能再发送消息；历史账单和结算记录会保留，并可在总账单中按日期追溯。`}
          confirmText="删除"
          danger
          pending={deleteCustomerMut.isPending}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => deleteCustomerMut.mutate(deleteTarget.id)}
        />
      )}

      {toast && (
        <div
          role="status"
          className="toast-in fixed bottom-24 left-1/2 z-[70] max-w-[86vw] -translate-x-1/2 rounded-lg bg-black/75 px-4 py-2.5 text-center text-[14px] text-white"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

function BottomNav({ tab, setTab, problemCount }: { tab: Tab; setTab: (t: Tab) => void; problemCount: number }) {
  const items: Array<{ key: Tab; label: string; icon: typeof MessagesSquare; badge?: number }> = [
    { key: "customers", label: "客户", icon: MessagesSquare },
    { key: "suppliers", label: "供应商", icon: Store },
    { key: "ledger", label: "总账单", icon: ReceiptText, badge: problemCount },
    { key: "settings", label: "设置", icon: Settings },
  ];
  return (
    <nav aria-label="底部导航" className="border-t border-[#e5e5e5] bg-[#f7f7f7] pb-safe">
      <div className="grid grid-cols-4">
        {items.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              onClick={() => setTab(item.key)}
              className={`relative flex flex-col items-center gap-0.5 py-2 ${active ? "text-[#07c160]" : "text-[#666]"}`}
            >
              <span className="relative">
                <Icon size={24} strokeWidth={active ? 2.2 : 1.8} />
                {item.badge ? (
                  <span className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#fa5151] px-1 text-[10px] font-medium text-white">
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                ) : null}
              </span>
              <span className="text-[11px] leading-none">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function PageHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="bg-[#f5f5f5] pt-safe">
      <div className="flex h-[52px] flex-col items-center justify-center">
        <h1 className="text-[17px] font-semibold leading-tight">{title}</h1>
        {subtitle && <p className="text-[11px] leading-tight text-[#999]">{subtitle}</p>}
      </div>
    </header>
  );
}

// ---------------------------------------------------------------------------
// Contact list （微信聊天列表）— 客户 and 供应商 share this view, data isolated by kind
// ---------------------------------------------------------------------------

function CustomersView({
  kind,
  state,
  handlers,
}: {
  kind: ContactKind;
  state: StateData;
  notify: Notify;
  handlers: Handlers;
}) {
  const label = kindLabel(kind);
  const [searchOpen, setSearchOpen] = useState(false);
  const [keyword, setKeyword] = useState("");
  const all = state.customers.filter((c) => c.kind === kind);
  const customers = all.filter(
    (c) => !keyword.trim() || c.name.includes(keyword.trim()) || c.remark.includes(keyword.trim()),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      <header className="bg-[#f5f5f5] pt-safe">
        <div className="relative flex h-[56px] items-center justify-center">
          <div className="text-center">
            <h1 className="text-[17px] font-semibold leading-tight">{label}</h1>
            <label className="relative block cursor-pointer text-[11px] leading-tight text-[#999]">
              {fmtDateLabel(state.currentDate)}
              {state.currentDate === todayLocal() ? " · 今天" : ""}
              <input
                type="date"
                aria-label="选择记账日期"
                value={state.currentDate}
                onChange={(e) => e.target.value && handlers.requestDateChange(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
          <div className="absolute right-2 flex items-center">
            <button
              type="button"
              aria-label={`搜索${label}`}
              onClick={() => setSearchOpen((v) => !v)}
              className="flex h-10 w-10 items-center justify-center text-[#191919]"
            >
              <Search size={21} strokeWidth={1.8} />
            </button>
            <button
              type="button"
              aria-label={`创建${label}`}
              onClick={() => handlers.createCustomer(kind)}
              className="flex h-10 w-10 items-center justify-center text-[#191919]"
            >
              <Plus size={24} strokeWidth={1.8} />
            </button>
          </div>
        </div>
        {searchOpen && (
          <div className="px-3 pb-2.5">
            <div className="flex items-center gap-2 rounded-lg bg-white px-3">
              <Search size={16} className="shrink-0 text-[#bbb]" />
              <input
                aria-label={`搜索${label}名称`}
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={`搜索${label}名称或备注`}
                autoFocus
                className="w-full bg-transparent py-2 text-[15px] outline-none placeholder:text-[#bbb]"
              />
              {keyword && (
                <button type="button" aria-label="清空搜索" onClick={() => setKeyword("")} className="text-[#bbb]">
                  <X size={16} />
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {all.length === 0 ? (
          <div className="flex flex-col items-center px-8 pt-24 text-center">
            <MessagesSquare size={56} strokeWidth={1.2} className="text-[#d9d9d9]" />
            <p className="mt-4 text-[16px] font-medium">还没有{label}</p>
            <p className="mt-1.5 text-sm leading-relaxed text-[#999]">
              点右上角「+」创建{label}，只需填名称和头像；
              <br />
              然后在聊天里发送「苹果 100」就能自动记账。
            </p>
            <button
              type="button"
              onClick={() => handlers.createCustomer(kind)}
              className="mt-5 flex items-center gap-1 rounded-full bg-[#07c160] px-5 py-2.5 text-[15px] font-medium text-white"
            >
              <Plus size={17} /> 创建第一个{label}
            </button>
            {kind === "customer" && (
              <button type="button" onClick={handlers.loadSample} className="mt-3 text-[14px] text-[#576b95]">
                载入示例数据看看
              </button>
            )}
          </div>
        ) : customers.length === 0 ? (
          <p className="px-8 pt-20 text-center text-sm text-[#999]">没有找到「{keyword}」相关的{label}</p>
        ) : (
          <ul className="divide-y divide-[#f0f0f0]">
            {customers.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => handlers.openChat(c.id)}
                  aria-label={`打开与${c.name}的聊天`}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-[#f5f5f5]"
                >
                  <span className="relative shrink-0">
                    <Avatar name={c.name} avatarUrl={c.avatarUrl} color={c.avatarColor} size={48} />
                    {c.problemBillCount > 0 && (
                      <span className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#fa5151] px-1 text-[11px] font-medium text-white">
                        {c.problemBillCount > 99 ? "99+" : c.problemBillCount}
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[16px] font-medium">
                        {c.name}
                        {c.isSample && <span className="ml-1.5 text-[11px] font-normal text-[#bbb]">示例</span>}
                      </span>
                      <span className="shrink-0 text-[12px] text-[#bbb]">
                        {c.lastMessageAt ? fmtListTime(c.lastMessageAt) : ""}
                      </span>
                    </span>
                    <span className="mt-0.5 flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13px] text-[#999]">{c.lastMessage}</span>
                      {c.dayItemCount > 0 || c.problemBillCount > 0 ? (
                        <span className="shrink-0 text-[12px]">
                          {c.dayItemCount > 0 && (
                            <span className="text-[#07c160]">
                              当日总数 {fmtYuan(c.dayExpenseCents + c.dayIncomeCents)}
                            </span>
                          )}
                          {c.problemBillCount > 0 && (
                            <span className="text-[#fa5151]">
                              {c.dayItemCount > 0 ? " · " : ""}
                              {c.problemBillCount} 张有问题
                            </span>
                          )}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Customer chat （微信一对一聊天）
// ---------------------------------------------------------------------------

const EMOJIS = ["😀", "😁", "😂", "🙂", "😊", "😍", "🤔", "👍", "👌", "🙏", "💪", "🎉", "❤️", "🌹", "☕", "🍎", "💰", "🧾", "✅", "❌", "⏰", "📦", "🚚", "🤝"];

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

function ChatView({
  customerId,
  date,
  notify,
  handlers,
  onBack,
}: {
  customerId: number;
  date: string;
  notify: Notify;
  handlers: Handlers;
  onBack: () => void;
}) {
  const invalidate = useInvalidateAll();
  const chat = useQuery({
    queryKey: ["chat", customerId, date],
    queryFn: () => api.getChat({ customerId, date }),
  });
  const [draft, setDraft] = useState("");
  const [pendingSend, setPendingSend] = useState<{ text: string; imageUrls: string[] } | null>(null);
  const pendingUrlsRef = useRef<string[]>([]);
  const [panel, setPanel] = useState<"none" | "emoji" | "plus">("none");
  const [menuOpen, setMenuOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [recallTarget, setRecallTarget] = useState<number | null>(null);
  const longPressRef = useRef<number | null>(null);
  const suppressClickRef = useRef(0);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const entries = useMemo(() => {
    if (!chat.data) return [];
    const list = [
      ...chat.data.messages.map((m) => ({ type: "message" as const, at: m.createdAt, id: m.id, message: m, bill: null as Bill | null })),
      ...chat.data.bills.map((b) => ({ type: "bill" as const, at: b.createdAt, id: b.id, message: null, bill: b as Bill | null })),
    ];
    // Same-timestamp order: user message, then its one bill card (or a
    // text answer for query/chat messages).
    const rank = (e: (typeof list)[number]) =>
      e.type === "bill" ? 1 : e.message?.role === "system" ? 2 : 0;
    list.sort((a, b) => a.at.localeCompare(b.at) || rank(a) - rank(b) || a.id - b.id);
    return list;
  }, [chat.data]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length, chat.data?.bills.length, pendingSend]);

  const sendMut = useMutation({
    mutationFn: async (v: { text: string; files: File[] }) => {
      const images = [];
      for (const file of v.files.slice(0, 9)) images.push(await fileToUpload(file));
      return api.sendMessage({ customerId, date, text: v.text, images });
    },
    onSuccess: () => {
      setDraft("");
      setPanel("none");
      // One message = one card: problems/failure/retry are all inside it.
      invalidate();
    },
    onError: (e) => notify(errMsg(e)),
    onSettled: () => {
      for (const url of pendingUrlsRef.current) URL.revokeObjectURL(url);
      pendingUrlsRef.current = [];
      setPendingSend(null);
    },
  });

  const sendFile = useMutation({
    mutationFn: async (file: File) => api.sendFile({ customerId, date, file: await fileToUpload(file) }),
    onSuccess: () => {
      setPanel("none");
      notify("文件已发送");
      invalidate();
    },
    onError: (e) => notify(errMsg(e)),
  });

  const clearMut = useMutation({
    mutationFn: () => api.clearCustomerRecords({ customerId }),
    onSuccess: () => {
      setClearOpen(false);
      setDraft("");
      setPanel("none");
      setLightbox(null);
      notify("已清空");
      invalidate();
    },
    onError: (e) => notify(errMsg(e)),
  });

  const recallMut = useMutation({
    mutationFn: (messageId: number) => api.recallMessage({ messageId }),
    onSuccess: (res) => {
      setRecallTarget(null);
      notify(res.voidedBillId ? "已撤回，账单已作废" : "已撤回");
      invalidate();
    },
    onError: (e) => notify(errMsg(e)),
  });

  // Long-press （移动端） / right-click （桌面） on your own message offers 撤销.
  const startLongPress = (messageId: number) => {
    cancelLongPress();
    longPressRef.current = window.setTimeout(() => {
      suppressClickRef.current = Date.now();
      setRecallTarget(messageId);
    }, 500);
  };
  const cancelLongPress = () => {
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  };
  const recallHandlers = (messageId: number) => ({
    onPointerDown: () => startLongPress(messageId),
    onPointerUp: cancelLongPress,
    onPointerLeave: cancelLongPress,
    onPointerCancel: cancelLongPress,
    onPointerMove: cancelLongPress,
    onContextMenu: (e: { preventDefault: () => void }) => {
      e.preventDefault();
      cancelLongPress();
      setRecallTarget(messageId);
    },
  });
  const clickSuppressed = () => Date.now() - suppressClickRef.current < 600;

  const busy = sendMut.isPending || sendFile.isPending;

  const submitDraft = () => {
    const text = draft.trim();
    if (!text || busy) return;
    setPendingSend({ text, imageUrls: [] });
    sendMut.mutate({ text, files: [] });
  };

  const toggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      notify("当前浏览器不支持语音识别，请用键盘输入");
      textareaRef.current?.focus();
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = "zh-CN";
      rec.interimResults = true;
      rec.onresult = (event) => {
        let transcript = "";
        for (let i = 0; i < event.results.length; i++) {
          transcript += event.results[i]?.[0]?.transcript ?? "";
        }
        if (transcript) setDraft(transcript);
      };
      rec.onend = () => setListening(false);
      rec.onerror = () => {
        setListening(false);
        notify("语音识别失败，请用键盘输入");
      };
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
      notify("正在聆听，说完后点键盘图标停止");
    } catch {
      notify("语音识别不可用，请用键盘输入");
      textareaRef.current?.focus();
    }
  };

  const onPickImages = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (files.length === 0) return;
    if (files.some((f) => !f.type.startsWith("image/"))) {
      notify("请选择图片文件");
      return;
    }
    if (busy) return;
    // Any draft text goes along as the caption: text + images are recognized together by AI.
    const caption = draft.trim();
    const urls = files.slice(0, 9).map((f) => URL.createObjectURL(f));
    pendingUrlsRef.current = urls;
    setPendingSend({ text: caption, imageUrls: urls });
    sendMut.mutate({ text: caption, files });
  };
  const onPickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      notify("文件不能超过 8MB");
      return;
    }
    sendFile.mutate(file);
  };

  const customer = chat.data?.customer;
  const label = kindLabel(customer?.kind ?? "customer");
  const menuItems: Array<{ label: string; danger?: boolean; action: () => void }> = [
    { label: "账单", action: () => handlers.summary(customerId, "bills") },
    { label: `编辑${label}`, action: () => handlers.editCustomerById(customerId) },
    { label: "清空记录", danger: true, action: () => setClearOpen(true) },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#ededed]">
      <header className="relative z-20 border-b border-[#dcdcdc] bg-[#ededed] pt-safe">
        <div className="relative flex h-[56px] items-center justify-center px-12">
          <button
            type="button"
            aria-label={`返回${label}列表`}
            onClick={onBack}
            className="absolute left-1 flex h-10 w-10 items-center justify-center text-[#191919]"
          >
            <ChevronLeft size={26} />
          </button>
          <div className="min-w-0 text-center">
            <h1 className="truncate text-[17px] font-semibold leading-tight">{customer?.name ?? label}</h1>
            <p className="text-[11px] leading-tight text-[#999]">
              {fmtDateShort(date)} · 当日总数 {fmtYuan((chat.data?.dayExpenseCents ?? 0) + (chat.data?.dayIncomeCents ?? 0))}
              {(chat.data?.problemBillCount ?? 0) > 0 ? (
                <span className="text-[#fa5151]"> · {chat.data?.problemBillCount} 张有问题</span>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            aria-label="更多操作"
            onClick={() => setMenuOpen((v) => !v)}
            className="absolute right-1 flex h-10 w-10 items-center justify-center text-[#191919]"
          >
            <MoreHorizontal size={24} />
          </button>
          {menuOpen && (
            <>
              <button type="button" aria-label="关闭菜单" className="fixed inset-0 z-10 cursor-default" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-3 top-[52px] z-20 w-44 overflow-hidden rounded-xl bg-white py-1 shadow-lg fade-in">
                {menuItems.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      item.action();
                    }}
                    className={`block w-full px-4 py-2.5 text-left text-[15px] active:bg-[#f5f5f5] ${
                      item.danger ? "border-t border-[#f0f0f0] text-[#fa5151]" : ""
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        {date !== todayLocal() && (
          <div className="flex items-center justify-center gap-2 bg-[#fff7e6] px-3 py-1.5 text-[12px] text-[#d97c06]">
            <span>当前记账日期为 {fmtDateLabel(date)}，新消息归属该日期</span>
            <button type="button" onClick={() => handlers.requestDateChange(todayLocal())} className="font-medium text-[#07c160]">
              回到今天
            </button>
          </div>
        )}
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {chat.isPending && <p className="pt-16 text-center text-sm text-[#999]">加载中…</p>}
        {chat.error && (
          <div className="pt-16 text-center">
            <p className="text-sm text-[#fa5151]">{errMsg(chat.error)}</p>
            <button type="button" onClick={() => void chat.refetch()} className="mt-3 rounded-full bg-[#07c160] px-4 py-1.5 text-sm text-white">
              重新加载
            </button>
          </div>
        )}
        {chat.data &&
          entries.map((entry, idx) => {
            const prev = entries[idx - 1];
            const showTime =
              idx === 0 || (prev && new Date(entry.at).getTime() - new Date(prev.at).getTime() > 10 * 60 * 1000);
            return (
              <div key={`${entry.type}-${entry.id}`}>
                {showTime && (
                  <p className="my-3 text-center">
                    <span className="rounded bg-black/10 px-2 py-0.5 text-[12px] text-white">
                      {idx === 0 ? `${fmtDateShort(date)} ${fmtTime(entry.at)}` : fmtTime(entry.at)}
                    </span>
                  </p>
                )}
                {entry.type === "bill" && entry.bill ? (
                  <div className="mb-3 flex gap-2">
                    <SystemAvatar />
                    <BillCard
                      bill={entry.bill}
                      notify={notify}
                      onEdit={handlers.editBill}
                      onDetail={handlers.billDetail}
                      sourceImages={(chat.data?.messages ?? [])
                        .filter((m) => m.kind === "image" && m.blobUrl && entry.bill?.sourceMessageIds.includes(m.id))
                        .map((m) => ({ url: m.blobUrl as string, fileName: m.fileName ?? "image.jpg" }))}
                    />
                  </div>
                ) : entry.message?.recalledAt ? (
                  <p className="mb-3 text-center">
                    <span className="rounded bg-black/10 px-2 py-0.5 text-[12px] text-white">
                      你撤回了一条消息
                    </span>
                  </p>
                ) : entry.message?.role === "system" ? (
                  <div className="mb-3 flex gap-2">
                    <SystemAvatar />
                    <div className="max-w-[78%] whitespace-pre-wrap rounded-lg bg-white px-3 py-2.5 text-[15px] leading-relaxed shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                      {entry.message.content}
                    </div>
                  </div>
                ) : entry.message?.kind === "image" ? (
                  <div className="mb-3 flex justify-end gap-2" {...recallHandlers(entry.message.id)}>
                    <button
                      type="button"
                      aria-label="放大查看图片"
                      onClick={() => {
                        if (clickSuppressed()) return;
                        if (entry.message?.blobUrl) setLightbox(entry.message.blobUrl);
                      }}
                      className="max-w-[62%] overflow-hidden rounded-lg"
                    >
                      {entry.message.blobUrl ? (
                        <img src={entry.message.blobUrl} alt={entry.message.fileName ?? "聊天图片"} className="max-h-64 w-full object-cover" />
                      ) : (
                        <span className="block bg-white px-3 py-2 text-sm text-[#999]">[图片]</span>
                      )}
                    </button>
                    <UserAvatar />
                  </div>
                ) : entry.message?.kind === "file" ? (
                  <div className="mb-3 flex justify-end gap-2" {...recallHandlers(entry.message.id)}>
                    <a
                      href={entry.message.blobUrl ?? undefined}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => {
                        if (clickSuppressed()) e.preventDefault();
                      }}
                      aria-label={`打开文件 ${entry.message.fileName ?? ""}`}
                      className="flex max-w-[72%] items-center gap-2.5 rounded-lg bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    >
                      <FileUp size={28} className="shrink-0 text-[#fa9d3b]" />
                      <span className="min-w-0">
                        <span className="block truncate text-[14px]">{entry.message.fileName ?? "附件"}</span>
                        <span className="block text-[12px] text-[#999]">点击打开 / 下载</span>
                      </span>
                    </a>
                    <UserAvatar />
                  </div>
                ) : entry.message ? (
                  <div className="mb-3 flex justify-end gap-2" {...recallHandlers(entry.message.id)}>
                    <div className="max-w-[72%] select-none whitespace-pre-wrap break-words rounded-lg bg-[#95ec69] px-3 py-2.5 text-[16px] leading-relaxed shadow-[0_1px_2px_rgba(0,0,0,0.06)] [-webkit-touch-callout:none]">
                      {entry.message.content}
                    </div>
                    <UserAvatar />
                  </div>
                ) : null}
              </div>
            );
          })}
        {pendingSend && (
          <div>
            {pendingSend.imageUrls.map((url) => (
              <div key={url} className="mb-3 flex justify-end gap-2">
                <img src={url} alt="正在发送的图片" className="max-h-64 max-w-[62%] rounded-lg object-cover" />
                <UserAvatar />
              </div>
            ))}
            {pendingSend.text && (
              <div className="mb-3 flex justify-end gap-2">
                <div className="max-w-[72%] whitespace-pre-wrap break-words rounded-lg bg-[#95ec69] px-3 py-2.5 text-[16px] leading-relaxed shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                  {pendingSend.text}
                </div>
                <UserAvatar />
              </div>
            )}
            <div className="mb-3 flex gap-2" role="status" aria-label="识别中">
              <SystemAvatar />
              <div className="flex w-[260px] max-w-full items-center gap-2 rounded-lg bg-white px-3.5 py-3 text-[14px] text-[#666] shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                <Loader2 size={16} className="animate-spin text-[#07c160]" />
                识别中…
              </div>
            </div>
          </div>
        )}
        {sendFile.isPending && <p className="pb-1 text-center text-[12px] text-[#999]">文件发送中…</p>}
      </div>

      <div className="border-t border-[#dcdcdc] bg-[#f7f7f7] pb-safe">
        <div className="flex items-end gap-1.5 px-2 py-2">
          <button
            type="button"
            aria-label={listening ? "停止语音输入" : "语音输入"}
            onClick={toggleVoice}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${
              listening ? "border-[#07c160] text-[#07c160]" : "border-[#ccc] text-[#333]"
            }`}
          >
            {listening ? <Keyboard size={20} /> : <Mic size={20} />}
          </button>
          <textarea
            {...FIELDS.sendMessage.text}
            ref={textareaRef}
            aria-label="输入账目或问题"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={() => setPanel("none")}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submitDraft();
              }
            }}
            rows={Math.min(4, Math.max(1, draft.split("\n").length))}
            placeholder={listening ? "正在聆听…" : "发账目给 AI，如 请客户吃饭花了三百二"}
            className="max-h-28 min-h-10 flex-1 resize-none rounded-md bg-white px-3 py-2 text-[16px] leading-snug outline-none placeholder:text-[#bbb]"
          />
          <button
            type="button"
            aria-label="表情"
            onClick={() => setPanel(panel === "emoji" ? "none" : "emoji")}
            className="flex h-10 w-10 shrink-0 items-center justify-center text-[#333]"
          >
            <Smile size={26} strokeWidth={1.6} />
          </button>
          {draft.trim() ? (
            <button
              type="button"
              aria-label="发送"
              disabled={busy}
              onClick={submitDraft}
              className="h-10 shrink-0 rounded-md bg-[#07c160] px-4 text-[15px] font-medium text-white disabled:opacity-50"
            >
              {sendMut.isPending ? "识别中" : "发送"}
            </button>
          ) : (
            <button
              type="button"
              aria-label="更多功能"
              onClick={() => setPanel(panel === "plus" ? "none" : "plus")}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#ccc] text-[#333]"
            >
              <Plus size={22} />
            </button>
          )}
        </div>

        {panel === "emoji" && (
          <div className="grid grid-cols-8 gap-1 px-3 pb-3 fade-in" role="group" aria-label="表情面板">
            {EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={`插入表情 ${emoji}`}
                onClick={() => setDraft((d) => d + emoji)}
                className="flex h-10 items-center justify-center rounded-lg text-[22px] active:bg-[#e5e5e5]"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
        {panel === "plus" && (
          <div className="grid grid-cols-4 gap-2 px-4 pb-4 pt-1 fade-in">
            {[
              { label: "相册", icon: ImagePlus, action: () => albumRef.current?.click() },
              { label: "拍照", icon: Camera, action: () => cameraRef.current?.click() },
              { label: "文件", icon: FileUp, action: () => fileRef.current?.click() },
            ].map((item) => (
              <button key={item.label} type="button" onClick={item.action} aria-label={item.label} className="flex flex-col items-center gap-1.5">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-[#666]">
                  <item.icon size={26} strokeWidth={1.6} />
                </span>
                <span className="text-[12px] text-[#666]">{item.label}</span>
              </button>
            ))}
          </div>
        )}
        <input ref={albumRef} type="file" accept="image/*" multiple aria-label="从相册选择图片" className="hidden" onChange={onPickImages} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" aria-label="拍照发送" className="hidden" onChange={onPickImages} />
        <input ref={fileRef} type="file" aria-label="选择文件发送" className="hidden" onChange={onPickFile} />
      </div>

      {clearOpen && (
        <ConfirmDialog
          title={`清空与「${customer?.name ?? `该${label}`}」的全部聊天和账单记录？`}
          message={`所有日期的记录都会删除，${label}本身保留。此操作不可恢复。`}
          confirmText="清空"
          danger
          pending={clearMut.isPending}
          onCancel={() => setClearOpen(false)}
          onConfirm={() => clearMut.mutate()}
        />
      )}

      {recallTarget !== null && (
        <div className="fixed inset-0 z-[60] fade-in" role="dialog" aria-label="消息操作">
          <button
            type="button"
            aria-label="取消撤销"
            className="absolute inset-0 bg-black/40"
            onClick={() => setRecallTarget(null)}
          />
          <div className="sheet-up absolute inset-x-0 bottom-0 bg-[#f5f5f5] pb-safe">
            <p className="px-4 pb-1 pt-3 text-center text-[13px] text-[#999]">
              撤销后这条消息显示为「你撤回了一条消息」，对应账单同步作废、不计入总数
            </p>
            <button
              type="button"
              disabled={recallMut.isPending}
              onClick={() => recallMut.mutate(recallTarget)}
              className="block w-full bg-white py-3.5 text-center text-[16px] text-[#fa5151] active:bg-[#f5f5f5] disabled:opacity-50"
            >
              {recallMut.isPending ? "撤销中…" : "撤销"}
            </button>
            <button
              type="button"
              onClick={() => setRecallTarget(null)}
              className="mt-2 block w-full bg-white py-3.5 text-center text-[16px] active:bg-[#f5f5f5]"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {lightbox && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/90 fade-in" role="dialog" aria-label="图片预览">
          <button type="button" aria-label="关闭图片预览" className="absolute inset-0" onClick={() => setLightbox(null)} />
          <img src={lightbox} alt="放大的聊天图片" className="relative max-h-[92dvh] max-w-[96vw] object-contain" />
          <button
            type="button"
            aria-label="关闭"
            onClick={() => setLightbox(null)}
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white"
          >
            <X size={20} />
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ledger （总账单，只看当前记账日期当天）
// ---------------------------------------------------------------------------

// 客户 and 供应商 are listed in two separate sections, each ending with
// its own 客户总数 / 供应商总数; the fixed bottom bar shows only the 差值
// (客户总数 − 供应商总数, displayed as a positive whole-yuan amount).

function LedgerView({ state, handlers }: { state: StateData; notify: Notify; handlers: Handlers }) {
  const date = state.currentDate;
  const [keyword, setKeyword] = useState("");
  const [problemOnly, setProblemOnly] = useState(false);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  // Package detail rows opened to show their 包含 note, keyed by
  // `${billId}-${itemId}`. Display only: the amount stays one whole-set
  // line and no total changes.
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set());

  // Switching the global date clears temporary search/filter state only.
  useEffect(() => {
    setKeyword("");
    setProblemOnly(false);
    setExpanded(new Set());
    setExpandedItems(new Set());
  }, [date]);

  // A detail row is expandable only when its product is a 套餐 with
  // ticked 包含 products in 产品设置 (or legacy hand-written 包含 text).
  // Match by the product recorded at recognition; fall back to an exact
  // name match for items recorded before products existed (never for
  // items flagged 不在产品列表）. Single products and packages with no
  // 包含 get no arrow. The expanded line lists product names only —
  // no amounts; the row price stays the whole-set price.
  const packageContainsOf = (item: Bill["items"][number]): string => {
    const byId = item.productId !== null ? state.products.find((p) => p.id === item.productId) : undefined;
    const product =
      byId ?? (item.unmatchedProduct ? undefined : state.products.find((p) => p.name === item.project));
    return product ? packageContainsText(product) : "";
  };

  const toggleExpandedItem = (key: string) =>
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const ledger = useQuery({
    queryKey: ["ledger", date],
    queryFn: () => api.getLedger({ date }),
  });

  const bills = (ledger.data?.bills ?? []).filter((b) => b.status !== "void");
  // Posted amounts split by contact kind: recognition posts directly,
  // so matched problem rows count at their read amount (¥0 when none)
  // in both totals and the 差值; content matching no product is not a
  // detail row and never counts, and voided bills are hidden entirely.
  const postedTotalOf = (kind: ContactKind) =>
    bills
      .filter(
        (b) =>
          (b.status === "confirmed" || b.status === "pending") && b.customerKind === kind,
      )
      .reduce((sum, b) => sum + b.expenseCents + b.incomeCents, 0);
  const customerTotalCents = postedTotalOf("customer");
  const supplierTotalCents = postedTotalOf("supplier");
  const diffCents = customerTotalCents - supplierTotalCents;
  const diffLabel = diffCents > 0 ? "客户多" : diffCents < 0 ? "供应商多" : "";
  const problemCount = bills.filter((b) => billProblemCount(b) > 0).length;

  const kw = keyword.trim();
  const entries = bills
    .filter((b) => !problemOnly || billProblemCount(b) > 0)
    .map((bill) => {
      const nameMatch = kw !== "" && bill.customerName.includes(kw);
      const items =
        kw === "" || nameMatch
          ? bill.items
          : bill.items.filter((i) => i.project.includes(kw) || i.category.includes(kw) || i.rawText.includes(kw));
      const fragments =
        kw === "" || nameMatch
          ? billProblemFragments(bill)
          : billProblemFragments(bill).filter((label) => label.includes(kw));
      const problemMatch =
        kw !== "" &&
        bill.problems.some(
          (pr) =>
            pr.fragment.includes(kw) ||
            (pr.project ?? "").includes(kw) ||
            pr.reason.includes(kw),
        );
      return { bill, items, fragments, nameMatch, problemMatch };
    })
    .filter(
      ({ items, fragments, nameMatch, problemMatch }) =>
        items.length + fragments.length > 0 || kw === "" || nameMatch || problemMatch,
    );

  const groups = useMemo(() => {
    const map = new Map<number, typeof entries>();
    for (const entry of entries) {
      const list = map.get(entry.bill.customerId) ?? [];
      list.push(entry);
      map.set(entry.bill.customerId, list);
    }
    return [...map.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ledger.data, keyword, problemOnly]);

  const customerGroups = groups.filter(([, groupEntries]) => groupEntries[0]?.bill.customerKind !== "supplier");
  const supplierGroups = groups.filter(([, groupEntries]) => groupEntries[0]?.bill.customerKind === "supplier");

  // Full-day subtotal per customer (posted bills, problem amounts
  // included), regardless of search.
  const subtotalOf = (customerId: number) =>
    bills
      .filter(
        (b) =>
          b.customerId === customerId &&
          (b.status === "confirmed" || b.status === "pending"),
      )
      .reduce((s, b) => s + b.expenseCents + b.incomeCents, 0);
  const problemOf = (customerId: number) =>
    bills.filter((b) => b.customerId === customerId && billProblemCount(b) > 0).length;

  const toggleExpanded = (customerId: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(customerId)) next.delete(customerId);
      else next.add(customerId);
      return next;
    });

  const toggleProblemOnly = () => {
    if (problemOnly) {
      setProblemOnly(false);
      setExpanded(new Set());
    } else {
      setProblemOnly(true);
      setExpanded(new Set(bills.filter((b) => billProblemCount(b) > 0).map((b) => b.customerId)));
    }
  };

  const onKeywordChange = (value: string) => {
    setKeyword(value);
    const k = value.trim();
    if (k === "") {
      setExpanded(new Set());
      return;
    }
    setExpanded(
      new Set(
        bills
          .filter(
            (b) =>
              b.customerName.includes(k) ||
              b.items.some((i) => i.project.includes(k) || i.category.includes(k) || i.rawText.includes(k)) ||
              billProblemFragments(b).some((label) => label.includes(k)) ||
              b.problems.some(
                (pr) =>
                  pr.fragment.includes(k) ||
                  (pr.project ?? "").includes(k) ||
                  pr.reason.includes(k),
              ),
          )
          .map((b) => b.customerId),
      ),
    );
  };

  // One contact's group card: avatar + name (tap name to open its chat),
  // its posted subtotal, and expandable item detail (problem rows red).
  const renderGroup = ([customerId, groupEntries]: (typeof groups)[number]) => {
    const first = groupEntries[0]?.bill;
    if (!first) return null;
    const net = subtotalOf(customerId);
    const problem = problemOf(customerId);
    const isOpen = expanded.has(customerId);
    const stateCustomer = state.customers.find((c) => c.id === customerId);
    return (
      <section key={customerId} className="overflow-hidden rounded-xl bg-white">
        <div className="flex items-center gap-2.5 px-3 py-3">
          <Avatar
            name={first.customerName}
            avatarUrl={stateCustomer?.avatarUrl}
            color={stateCustomer?.avatarColor ?? "#999999"}
            size={38}
          />
          <button
            type="button"
            aria-label={first.customerDeleted ? `${first.customerName}已删除` : `进入${first.customerName}的聊天`}
            onClick={() => {
              if (!first.customerDeleted) handlers.openChat(customerId);
            }}
            className="min-w-0 flex-1 text-left"
          >
            <span className="block truncate text-[15px] font-medium">
              {first.customerName}
              {first.customerDeleted && <span className="ml-1.5 text-[11px] font-normal text-[#bbb]">已删除</span>}
            </span>
            {problem > 0 && <span className="block text-[12px] text-[#fa5151]">{problem} 张有问题</span>}
          </button>
          <button
            type="button"
            aria-label={isOpen ? `收起${first.customerName}的明细` : `展开${first.customerName}的明细`}
            aria-expanded={isOpen}
            onClick={() => toggleExpanded(customerId)}
            className="flex shrink-0 items-center gap-1 py-1 pl-2"
          >
            <span className={`text-[15px] font-semibold ${net === 0 ? "text-[#bbb]" : ""}`}>
              {fmtYuan(net)}
            </span>
            {isOpen ? <ChevronUp size={18} className="text-[#bbb]" /> : <ChevronDown size={18} className="text-[#bbb]" />}
          </button>
        </div>
        {isOpen && (
          <>
            <ul className="divide-y divide-[#f5f5f5] border-t border-[#f5f5f5]">
              {groupEntries.flatMap(({ bill, items, fragments }) => {
                const rows = items.map((item) => {
                  const contains = packageContainsOf(item);
                  const itemKey = `${bill.id}-${item.id}`;
                  const itemOpen = contains !== "" && expandedItems.has(itemKey);
                  const problem = itemHasProblem(item);
                  return (
                    <li key={itemKey} className={problem ? "bg-[#fff1f1]" : ""}>
                      <button
                        type="button"
                        onClick={() =>
                          contains !== "" ? toggleExpandedItem(itemKey) : handlers.billDetail(bill.id)
                        }
                        aria-label={
                          contains !== ""
                            ? itemOpen
                              ? `收起${item.project}包含内容`
                              : `展开${item.project}包含内容`
                            : `查看${item.project}详情`
                        }
                        aria-expanded={contains !== "" ? itemOpen : undefined}
                        className={`flex w-full items-baseline justify-between gap-2 px-3 py-2.5 text-left ${
                          problem ? "text-[#fa5151] active:bg-[#ffe3e3]" : "active:bg-[#f5f5f5]"
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="text-[14px]">{item.project}</span>
                          <span
                            className={`ml-1.5 text-[11px] ${problem ? "text-[#fa5151]/70" : "text-[#bbb]"}`}
                          >
                            {item.category}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-0.5">
                          <span
                            className={`text-[14px] font-medium ${
                              problem
                                ? "text-[#fa5151]"
                                : item.direction === "income"
                                  ? "text-[#07c160]"
                                  : ""
                            }`}
                          >
                            {item.amountCents === null ? "¥0" : fmtYuan(item.amountCents)}
                          </span>
                          {contains !== "" &&
                            (itemOpen ? (
                              <ChevronUp size={16} className={problem ? "text-[#fa5151]/70" : "text-[#bbb]"} />
                            ) : (
                              <ChevronDown size={16} className={problem ? "text-[#fa5151]/70" : "text-[#bbb]"} />
                            ))}
                        </span>
                      </button>
                      {itemOpen && (
                        <p
                          className={`whitespace-pre-wrap break-words px-3 pb-2.5 text-[12px] leading-relaxed ${
                            problem ? "text-[#fa5151]/80" : "text-[#999]"
                          }`}
                        >
                          包含：{contains}
                        </p>
                      )}
                    </li>
                  );
                });
                for (const [i, label] of fragments.entries()) {
                  rows.push(
                    <li key={`${bill.id}-problem-${i}`} className="bg-[#fff1f1]">
                      <button
                        type="button"
                        onClick={() => handlers.billDetail(bill.id)}
                        aria-label={`查看${label}详情`}
                        className="flex w-full items-baseline justify-between gap-2 px-3 py-2.5 text-left text-[#fa5151] active:bg-[#ffe3e3]"
                      >
                        <span className="min-w-0 break-words text-[14px]">{label}</span>
                        <span className="shrink-0 text-[14px] font-medium">¥0</span>
                      </button>
                    </li>,
                  );
                }
                if (rows.length === 0) {
                  const failed = bill.status === "failed" || bill.status === "needs_text";
                  const unmatchedOnly = bill.problems.some((pr) => pr.kind === "unmatched");
                  rows.push(
                    <li key={`bill-${bill.id}`} className={failed || unmatchedOnly ? "bg-[#fff1f1]" : ""}>
                      <button
                        type="button"
                        onClick={() => handlers.billDetail(bill.id)}
                        aria-label="查看账单详情"
                        className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-[14px] ${
                          failed || unmatchedOnly
                            ? "text-[#fa5151] active:bg-[#ffe3e3]"
                            : "active:bg-[#f5f5f5]"
                        }`}
                      >
                        <span className={failed || unmatchedOnly ? "" : "text-[#666]"}>
                          {bill.status === "failed"
                            ? "识别失败（去聊天重试或修改补齐）"
                            : bill.status === "needs_text"
                              ? "还没识别（去聊天重试或修改补齐）"
                              : unmatchedOnly
                                ? "有内容不在产品列表，未计入（去聊天点修改选择已有产品）"
                                : "无明细账单"}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] ${
                            failed || unmatchedOnly
                              ? "bg-white text-[#fa5151]"
                              : "bg-[#f5f5f5] text-[#999]"
                          }`}
                        >
                          {STATUS_LABEL[bill.status]}
                        </span>
                      </button>
                    </li>,
                  );
                }
                return rows;
              })}
            </ul>
            <div className="flex justify-end border-t border-[#f5f5f5] px-3 py-1.5">
              <button
                type="button"
                aria-label={`为${first.customerName}登记结算`}
                onClick={() => handlers.settlement(customerId)}
                className="flex items-center gap-1 px-1 py-1 text-[13px] font-medium text-[#07c160]"
              >
                <Wallet size={14} /> 登记结算
              </button>
            </div>
          </>
        )}
      </section>
    );
  };

  // One half of the ledger （客户 on top, 供应商 below), ending with that
  // side's total — ¥0 with a short empty state when it has no bills today.
  const renderSection = (kind: ContactKind, sectionGroups: typeof groups, totalCents: number) => (
    <section aria-label={kindLabel(kind)} className="mt-4">
      <h2 className="px-1 text-[16px] font-semibold">{kindLabel(kind)}</h2>
      <div className="mt-2 space-y-2.5">
        {sectionGroups.map((group) => renderGroup(group))}
        {sectionGroups.length === 0 && (
          <p className="rounded-xl bg-white px-4 py-5 text-center text-[13px] text-[#999]">
            {kw !== "" || problemOnly ? `没有找到匹配的${kindLabel(kind)}账单` : `这一天暂无${kindLabel(kind)}账单`}
          </p>
        )}
        <div className="flex items-baseline justify-between rounded-xl bg-white px-4 py-3">
          <span className="text-[14px] font-medium">{kindLabel(kind)}总数</span>
          <span className="text-[16px] font-semibold">{fmtYuan(totalCents)}</span>
        </div>
      </div>
    </section>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#f5f5f5]">
      <PageHeader title="总账单" subtitle={fmtDateLabel(date)} />
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <DateSwitcher date={date} onChange={handlers.requestDateChange} />
        {problemCount > 0 && (
          <button
            type="button"
            onClick={toggleProblemOnly}
            aria-pressed={problemOnly}
            className="mt-2 block w-full text-center text-[12px] text-[#fa5151]"
          >
            {problemOnly
              ? `正在只看 ${problemCount} 张有问题账单（问题标红说明，不在产品列表的未计入）· 点击显示全部`
              : `有 ${problemCount} 张账单有问题标红说明（不在产品列表的未计入）· 点击只看`}
          </button>
        )}

        <div className="mt-3 flex items-center gap-2 rounded-lg bg-white px-3">
          <Search size={15} className="shrink-0 text-[#bbb]" />
          <input
            aria-label="搜索当天账单"
            value={keyword}
            onChange={(e) => onKeywordChange(e.target.value)}
            placeholder="搜索客户、供应商或项目"
            className="w-full bg-transparent py-2 text-[14px] outline-none placeholder:text-[#bbb]"
          />
          {keyword && (
            <button type="button" aria-label="清空搜索" onClick={() => onKeywordChange("")} className="text-[#bbb]">
              <X size={15} />
            </button>
          )}
        </div>

        {ledger.isPending && <p className="py-10 text-center text-sm text-[#999]">加载中…</p>}
        {ledger.error && <p className="py-10 text-center text-sm text-[#fa5151]">{errMsg(ledger.error)}</p>}
        {ledger.data && (
          <div className="pb-2">
            {renderSection("customer", customerGroups, customerTotalCents)}
            {renderSection("supplier", supplierGroups, supplierTotalCents)}
          </div>
        )}
      </div>

      <div className="border-t border-[#e5e5e5] bg-white px-4 py-3">
        <p className="flex items-baseline justify-between">
          <span className="text-[15px] font-medium">
            差值
            {diffLabel && <span className="ml-2 text-[12px] font-normal text-[#999]">{diffLabel}</span>}
          </span>
          {/* fmtYuan always renders a positive whole-yuan amount, so a
              negative 差值 shows its absolute value with 供应商多 beside it. */}
          <span className="text-[18px] font-semibold">{fmtYuan(diffCents)}</span>
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings （设置）
// ---------------------------------------------------------------------------

function SettingsView({ state, notify, handlers }: { state: StateData; notify: Notify; handlers: Handlers }) {
  const invalidate = useInvalidateAll();
  const [subview, setSubview] = useState<"main" | "model" | "products">("main");
  const [clearAllOpen, setClearAllOpen] = useState(false);

  const clearMut = useMutation({
    mutationFn: () => api.clearAllRecords({}),
    onSuccess: () => {
      setClearAllOpen(false);
      notify("已清空");
      invalidate();
    },
    onError: (e) => notify(errMsg(e)),
  });

  if (subview !== "main") {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-[#f5f5f5]">
        <header className="bg-[#f5f5f5] pt-safe">
          <div className="relative flex h-[52px] items-center justify-center">
            <button
              type="button"
              aria-label="返回设置"
              onClick={() => setSubview("main")}
              className="absolute left-1 flex h-10 w-10 items-center justify-center"
            >
              <ChevronLeft size={26} />
            </button>
            <h1 className="text-[17px] font-semibold">{subview === "products" ? "产品设置" : "大模型"}</h1>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          {subview === "products" ? (
            <ProductSettings products={state.products} notify={notify} />
          ) : (
            <ModelSettings state={state} notify={notify} />
          )}
        </div>
      </div>
    );
  }

  const menuRow = "flex w-full items-center gap-3 px-4 py-3.5 text-left text-[15px] active:bg-[#f5f5f5]";
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#f5f5f5]">
      <PageHeader title="设置" />
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <div className="divide-y divide-[#f0f0f0] rounded-xl bg-white">
          <button type="button" onClick={() => setSubview("model")} className={menuRow} aria-label="大模型设置">
            <Sparkles size={20} className="text-[#07c160]" />
            <span className="flex-1">大模型</span>
            <span className="max-w-[45%] truncate text-[13px] text-[#bbb]">
              {state.ai.mode === "custom" ? state.ai.modelName || "自定义模型" : "Muse 内置模型"}
            </span>
            <ChevronLeft size={16} className="rotate-180 text-[#ccc]" />
          </button>
          <button type="button" onClick={() => setSubview("products")} className={menuRow} aria-label="产品设置">
            <Package size={20} className="text-[#07c160]" />
            <span className="flex-1">产品设置</span>
            <span className="text-[13px] text-[#bbb]">
              {state.products.length > 0 ? `${state.products.length} 个产品` : "未设置"}
            </span>
            <ChevronLeft size={16} className="rotate-180 text-[#ccc]" />
          </button>
        </div>

        <div className="mt-3 rounded-xl bg-white px-3 py-2">
          <p className="px-1 pt-1 text-[13px] text-[#999]">当前记账日期（全系统共用）</p>
          <DateSwitcher date={state.currentDate} onChange={handlers.requestDateChange} compact />
          {state.totals.problemBillCount > 0 && (
            <p className="px-1 pb-1 text-[12px] text-[#fa5151]">
              当日有 {state.totals.problemBillCount} 张账单有问题标红说明（不在产品列表的未计入），可回聊天点修改改正。
            </p>
          )}
        </div>

        <div className="mt-3 divide-y divide-[#f0f0f0] rounded-xl bg-white">
          <button type="button" onClick={handlers.loadSample} className={menuRow} aria-label="载入示例数据">
            <Sparkles size={20} className="text-[#fa9d3b]" />
            <span className="flex-1">载入示例数据</span>
            <span className="text-[13px] text-[#bbb]">{state.hasSample ? "已载入" : "体验用"}</span>
          </button>
          <button
            type="button"
            onClick={() => setClearAllOpen(true)}
            className={`${menuRow} text-[#fa5151]`}
            aria-label="清空全部记录"
          >
            <Trash2 size={20} />
            <span className="flex-1">清空全部记录</span>
          </button>
        </div>

        <div className="h-2" />
      </div>

      {clearAllOpen && (
        <ConfirmDialog
          title="清空全部客户和供应商的聊天和账单记录？"
          message="所有客户和供应商、所有日期的记录都会删除，两边名单、分类和产品设置保留。此操作不可恢复。"
          confirmText="全部清空"
          danger
          pending={clearMut.isPending}
          onCancel={() => setClearAllOpen(false)}
          onConfirm={() => clearMut.mutate()}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 产品设置 — 单个产品 and 套餐 (a package is one product, one bill item).
// Products have no price: recognition picks only from this list and takes
// amounts from the chat quote. Shared by 客户 and 供应商.
// ---------------------------------------------------------------------------

function ProductSettings({ products, notify }: { products: Product[]; notify: Notify }) {
  const invalidate = useInvalidateAll();
  const [keyword, setKeyword] = useState("");
  const [form, setForm] = useState<{ product: Product | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteProduct({ id }),
    onSuccess: () => {
      setDeleteTarget(null);
      notify("产品已删除，历史账单不变");
      invalidate();
    },
    onError: (e) => notify(errMsg(e)),
  });

  const kw = keyword.trim();
  const visible = products.filter(
    (p) => !kw || p.name.includes(kw) || packageContainsText(p).includes(kw),
  );

  const renderGroup = (kind: Product["kind"]) => {
    const group = visible.filter((p) => p.kind === kind);
    if (group.length === 0) return null;
    return (
      <section key={kind} aria-label={productKindLabel(kind)} className="mt-3">
        <h2 className="px-1 text-[13px] text-[#999]">
          {productKindLabel(kind)}（{group.length}）
        </h2>
        <ul className="mt-1.5 divide-y divide-[#f0f0f0] rounded-xl bg-white px-3">
          {group.map((p) => (
            <li key={p.id} className="flex items-center gap-2 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-medium">
                  {p.name}
                  <span
                    className={`ml-1.5 rounded px-1 py-px text-[11px] font-normal ${
                      p.kind === "package" ? "bg-[#fa9d3b]/15 text-[#d97c06]" : "bg-[#07c160]/10 text-[#07c160]"
                    }`}
                  >
                    {productKindLabel(p.kind)}
                  </span>
                </p>
                {p.kind === "package" && packageContainsText(p) && (
                  <p className="mt-0.5 truncate text-[12px] text-[#999]">
                    包含：{packageContainsText(p)}
                    {p.containsNames.length > 0 && `（共 ${p.containsNames.length} 个）`}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label={`编辑产品${p.name}`}
                onClick={() => setForm({ product: p })}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f5f5f5] text-[#666]"
              >
                <Pencil size={15} />
              </button>
              <button
                type="button"
                aria-label={`删除产品${p.name}`}
                onClick={() => setDeleteTarget(p)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#fff1f1] text-[#fa5151]"
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  };

  return (
    <div>
      <p className="px-1 text-[13px] leading-relaxed text-[#999]">
        识别时只从这里选产品（套餐也算一个产品，一条明细，包含从单个产品里勾选），价格从聊天报价里取，这里不设价格。客户和供应商共用同一份列表；列表为空时自由识别项目名。
      </p>

      <div className="mt-3 flex items-center gap-2 rounded-lg bg-white px-3">
        <Search size={15} className="shrink-0 text-[#bbb]" />
        <input
          aria-label="搜索产品"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="搜索产品名称"
          className="w-full bg-transparent py-2.5 text-[14px] outline-none placeholder:text-[#bbb]"
        />
        {keyword && (
          <button type="button" aria-label="清空搜索" onClick={() => setKeyword("")} className="text-[#bbb]">
            <X size={15} />
          </button>
        )}
      </div>

      {products.length === 0 ? (
        <div className="mt-3 rounded-xl bg-white px-4 py-8 text-center">
          <Package size={44} strokeWidth={1.2} className="mx-auto text-[#d9d9d9]" />
          <p className="mt-3 text-[15px] font-medium">还没有产品</p>
          <p className="mt-1 text-[13px] text-[#999]">添加单个产品或套餐后，识别只从列表里选。</p>
        </div>
      ) : visible.length === 0 ? (
        <p className="mt-3 rounded-xl bg-white px-4 py-6 text-center text-[13px] text-[#999]">
          没有找到「{keyword}」相关的产品
        </p>
      ) : (
        <>
          {renderGroup("single")}
          {renderGroup("package")}
        </>
      )}

      <button
        type="button"
        aria-label="新增产品"
        onClick={() => setForm({ product: null })}
        className="mt-4 flex w-full items-center justify-center gap-1 rounded-xl bg-[#07c160] py-3 text-[16px] font-medium text-white"
      >
        <Plus size={18} /> 新增产品
      </button>

      {form && (
        <ProductFormSheet
          key={form.product?.id ?? "new"}
          product={form.product}
          products={products}
          notify={notify}
          onClose={() => setForm(null)}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          title={`删除产品「${deleteTarget.name}」？`}
          message={
            deleteTarget.kind === "single" &&
            products.some((p) => p.kind === "package" && p.containsProductIds.includes(deleteTarget.id))
              ? `删除后识别不再选这个产品，它也会从 ${products.filter((p) => p.kind === "package" && p.containsProductIds.includes(deleteTarget.id)).length} 个套餐的包含中移除；已入账的历史账单不受影响。`
              : "删除后识别不再选这个产品；已入账的历史账单不受影响。"
          }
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

function ProductFormSheet({
  product,
  products,
  notify,
  onClose,
}: {
  product: Product | null;
  products: Product[];
  notify: Notify;
  onClose: () => void;
}) {
  const invalidate = useInvalidateAll();
  const [name, setName] = useState(product?.name ?? "");
  const [kind, setKind] = useState<Product["kind"]>(product?.kind ?? "single");
  // A package's 包含 is ticked from existing single products, never typed.
  const [selectedIds, setSelectedIds] = useState<number[]>(product?.containsProductIds ?? []);
  const [singleKeyword, setSingleKeyword] = useState("");
  const [error, setError] = useState("");

  const singles = products.filter((p) => p.kind === "single" && p.id !== product?.id);
  const singleKw = singleKeyword.trim();
  const visibleSingles = singles.filter((p) => !singleKw || p.name.includes(singleKw));
  const selectedNames = singles.filter((p) => selectedIds.includes(p.id)).map((p) => p.name);
  // Legacy package saved with hand-written 包含 text and nothing ticked:
  // shown for reference; saving now requires ticking single products.
  const legacyContains =
    product?.kind === "package" && product.containsNames.length === 0 ? product.contains.trim() : "";
  const usedInPackages =
    product?.kind === "single"
      ? products.filter((p) => p.kind === "package" && p.containsProductIds.includes(product.id)).length
      : 0;

  const toggleSelected = (id: number) => {
    setError("");
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const save = useMutation({
    mutationFn: () =>
      api.saveProduct({
        id: product?.id,
        name: name.trim(),
        kind,
        containsProductIds: kind === "package" ? selectedIds : [],
      }),
    onSuccess: () => {
      notify(product ? "产品已保存" : "产品已添加");
      invalidate();
      onClose();
    },
    onError: (e) => setError(errMsg(e)),
  });

  const inputCls =
    "w-full rounded-lg bg-[#f5f5f5] px-3 py-2.5 text-[16px] outline-none placeholder:text-[#bbb]";
  return (
    <Sheet title={product ? "编辑产品" : "新增产品"} onClose={onClose}>
      <label className="block">
        <span className="mb-1 block text-[13px] text-[#666]">产品名称（必填）</span>
        <input
          {...FIELDS.saveProduct.name}
          aria-label="产品名称"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError("");
          }}
          placeholder="如 苹果、豪华套餐"
          className={inputCls}
        />
      </label>

      <p className="mb-1 mt-4 text-[13px] text-[#666]">类型</p>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="产品类型">
        {(["single", "package"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-label={productKindLabel(k)}
            aria-pressed={kind === k}
            onClick={() => setKind(k)}
            className={`rounded-lg py-2.5 text-[15px] ${
              kind === k ? "bg-[#07c160] font-medium text-white" : "bg-[#f5f5f5] text-[#666]"
            }`}
          >
            {productKindLabel(k)}
          </button>
        ))}
      </div>

      {kind === "package" && (
        <div className="mt-4">
          <p className="mb-1 text-[13px] text-[#666]">包含（从单个产品里勾选，至少 1 个）</p>
          {legacyContains && (
            <p className="mb-2 rounded-lg bg-[#fff7e6] px-3 py-2 text-[12px] leading-relaxed text-[#d97c06]">
              原包含（旧文字）：{legacyContains}。保存时请改从下面勾选单个产品。
            </p>
          )}
          {usedInPackages > 0 && (
            <p className="mb-2 text-[12px] text-[#999]">
              保存后它会从 {usedInPackages} 个套餐的包含中移除。
            </p>
          )}
          {singles.length === 0 ? (
            <p className="rounded-lg bg-[#f5f5f5] px-3 py-3 text-center text-[13px] text-[#999]">
              还没有单个产品，请先添加单个产品，再创建套餐。
            </p>
          ) : (
            <>
              <div className="flex items-center gap-2 rounded-lg bg-[#f5f5f5] px-3">
                <Search size={15} className="shrink-0 text-[#bbb]" />
                <input
                  aria-label="搜索单个产品"
                  value={singleKeyword}
                  onChange={(e) => setSingleKeyword(e.target.value)}
                  placeholder="搜索单个产品"
                  className="w-full bg-transparent py-2.5 text-[14px] outline-none placeholder:text-[#bbb]"
                />
                {singleKeyword && (
                  <button
                    type="button"
                    aria-label="清空单个产品搜索"
                    onClick={() => setSingleKeyword("")}
                    className="text-[#bbb]"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              {visibleSingles.length === 0 ? (
                <p className="py-4 text-center text-[13px] text-[#999]">
                  没有找到「{singleKeyword}」相关的单个产品
                </p>
              ) : (
                <ul className="mt-2 max-h-56 divide-y divide-[#f0f0f0] overflow-y-auto rounded-lg border border-[#f0f0f0] px-3">
                  {visibleSingles.map((p) => (
                    <li key={p.id}>
                      <label className="flex cursor-pointer items-center gap-2.5 py-2.5">
                        <input
                          type="checkbox"
                          aria-label={`勾选${p.name}`}
                          checked={selectedIds.includes(p.id)}
                          onChange={() => toggleSelected(p.id)}
                          className="h-5 w-5 shrink-0 accent-[#07c160]"
                        />
                        <span className="min-w-0 flex-1 truncate text-[15px]">{p.name}</span>
                        {selectedIds.includes(p.id) && <Check size={16} className="shrink-0 text-[#07c160]" />}
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 truncate text-[12px] text-[#999]">
                {selectedNames.length > 0
                  ? `已选 ${selectedNames.length} 个：${selectedNames.join("、")}`
                  : "还没勾选单个产品"}
              </p>
            </>
          )}
        </div>
      )}

      <p className="mt-3 text-[12px] text-[#999]">产品不设价格，记账时价格从聊天报价里取。</p>
      {error && <p className="mt-2 text-[13px] text-[#fa5151]">{error}</p>}
      <button
        type="button"
        disabled={save.isPending}
        onClick={() => {
          if (!name.trim()) {
            setError("请填写产品名称");
            return;
          }
          if (kind === "package" && singles.length === 0) {
            setError("还没有单个产品，请先添加单个产品，再创建套餐");
            return;
          }
          if (kind === "package" && selectedIds.length === 0) {
            setError("套餐至少勾选 1 个单个产品");
            return;
          }
          setError("");
          save.mutate();
        }}
        className="mt-4 w-full rounded-xl bg-[#07c160] py-3 text-[16px] font-medium text-white disabled:opacity-50"
      >
        {save.isPending ? "保存中…" : product ? "保存" : "添加产品"}
      </button>
    </Sheet>
  );
}

function ModelSettings({ state, notify }: { state: StateData; notify: Notify }) {
  const invalidate = useInvalidateAll();
  const ai = state.ai;
  const [mode, setMode] = useState<"builtin" | "custom">(ai.mode);
  const [baseUrl, setBaseUrl] = useState(ai.baseUrl);
  const [apiKey, setApiKey] = useState("");
  const [modelName, setModelName] = useState(ai.modelName);
  const [error, setError] = useState("");
  const [testResult, setTestResult] = useState<{ message: string; latencyMs: number; model: string } | null>(null);

  const save = useMutation({
    mutationFn: (payload: { mode: "builtin" | "custom"; baseUrl: string; apiKey: string; modelName: string }) =>
      api.saveModelSettings(payload),
    onSuccess: (_r, payload) => {
      setApiKey("");
      setError("");
      notify(payload.mode === "builtin" ? "已切换到 Muse 内置模型" : "自定义模型已保存，识别将使用该模型");
      invalidate();
    },
    onError: (e) => setError(errMsg(e)),
  });

  const test = useMutation({
    mutationFn: () => api.testAiConnection({ mode, baseUrl: baseUrl.trim(), apiKey: apiKey.trim(), modelName: modelName.trim() }),
    onSuccess: (r) => {
      setTestResult({ message: r.message, latencyMs: r.latencyMs, model: r.model });
      setError("");
      notify("连接正常");
    },
    onError: (e) => {
      setTestResult(null);
      setError(errMsg(e));
    },
  });

  const selectBuiltin = () => {
    setMode("builtin");
    setError("");
    setTestResult(null);
    // Switching back to the built-in model takes effect immediately.
    if (ai.mode !== "builtin" && !save.isPending) {
      save.mutate({ mode: "builtin", baseUrl: "", apiKey: "", modelName: "" });
    }
  };

  const saveCustom = () => {
    if (!baseUrl.trim()) {
      setError("请填写接口地址 Base URL");
      return;
    }
    if (!modelName.trim()) {
      setError("请填写模型名称");
      return;
    }
    if (!apiKey.trim() && !ai.hasApiKey) {
      setError("请填写 API Key");
      return;
    }
    setError("");
    save.mutate({ mode: "custom", baseUrl: baseUrl.trim(), apiKey: apiKey.trim(), modelName: modelName.trim() });
  };

  const inputCls =
    "w-full rounded-lg bg-[#f5f5f5] px-3 py-2.5 text-[15px] outline-none placeholder:text-[#bbb]";
  const optionCls = "flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-[#f5f5f5]";

  return (
    <div className="space-y-3">
      <p className="px-1 text-[13px] text-[#999]">
        当前使用：<span className="text-[#666]">{ai.label}</span>。文字、图片、图文和提问都走所选模型。
      </p>

      <div className="divide-y divide-[#f0f0f0] rounded-xl bg-white">
        <button
          type="button"
          aria-label="使用 Muse 内置模型"
          aria-pressed={mode === "builtin"}
          onClick={selectBuiltin}
          className={optionCls}
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium">Muse 内置模型</span>
            <span className="mt-0.5 block text-[12px] text-[#999]">默认，免配置，支持看图识别</span>
          </span>
          {mode === "builtin" && <Check size={20} className="shrink-0 text-[#07c160]" />}
        </button>
        <button
          type="button"
          aria-label="使用自定义模型"
          aria-pressed={mode === "custom"}
          onClick={() => {
            setMode("custom");
            setError("");
            setTestResult(null);
          }}
          className={optionCls}
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium">自定义模型</span>
            <span className="mt-0.5 block text-[12px] text-[#999]">OpenAI 兼容接口，填接口地址、API Key 和模型名称</span>
          </span>
          {mode === "custom" && <Check size={20} className="shrink-0 text-[#07c160]" />}
        </button>
      </div>

      {mode === "custom" && (
        <div className="rounded-xl bg-white p-4">
          <label className="block">
            <span className="mb-1 block text-[13px] text-[#666]">接口地址 Base URL</span>
            <input
              {...FIELDS.saveModelSettings.baseUrl}
              aria-label="接口地址 Base URL"
              value={baseUrl}
              onChange={(e) => {
                setBaseUrl(e.target.value);
                setError("");
              }}
              placeholder="https://api.openai.com/v1"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className={inputCls}
            />
          </label>
          <label className="mt-3 block">
            <span className="mb-1 block text-[13px] text-[#666]">API Key</span>
            <input
              {...FIELDS.saveModelSettings.apiKey}
              aria-label="API Key"
              type="password"
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                setError("");
              }}
              placeholder={ai.hasApiKey ? `已保存 ${ai.apiKeyMasked}，不填则不修改` : "sk-..."}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className={inputCls}
            />
          </label>
          <label className="mt-3 block">
            <span className="mb-1 block text-[13px] text-[#666]">模型名称</span>
            <input
              {...FIELDS.saveModelSettings.modelName}
              aria-label="模型名称"
              value={modelName}
              onChange={(e) => {
                setModelName(e.target.value);
                setError("");
              }}
              placeholder="如 gpt-4o-mini、deepseek-chat"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className={inputCls}
            />
          </label>
          <p className="mt-3 text-[12px] leading-relaxed text-[#999]">
            图片识别需模型支持视觉。API Key 只保存在服务端，页面只显示掩码。
          </p>
          <button
            type="button"
            disabled={save.isPending}
            onClick={saveCustom}
            aria-label="保存并启用自定义模型"
            className="mt-3 w-full rounded-xl bg-[#07c160] py-2.5 text-[15px] font-medium text-white disabled:opacity-50"
          >
            {save.isPending ? "保存中…" : "保存并启用"}
          </button>
        </div>
      )}

      <button
        type="button"
        disabled={test.isPending || save.isPending}
        onClick={() => test.mutate()}
        aria-label="测试连接"
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-[15px] font-medium text-[#07c160] disabled:opacity-50"
      >
        {test.isPending ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
        {test.isPending ? "正在测试连接…" : "测试连接"}
      </button>
      {testResult && (
        <p className="rounded-lg bg-[#07c160]/10 px-3 py-2 text-[13px] leading-relaxed text-[#07874c]" role="status">
          连接正常（{testResult.model}，{testResult.latencyMs} ms）· 回复：{testResult.message}
        </p>
      )}
      {error && (
        <p className="rounded-lg bg-[#fff1f1] px-3 py-2 text-[13px] leading-relaxed text-[#fa5151]" role="alert">
          {error}
        </p>
      )}

      <div className="rounded-xl bg-white p-4 text-[13px] leading-relaxed text-[#666]">
        <p className="mb-1.5 text-[15px] font-semibold text-[#191919]">试试这样发</p>
        <p>· 口语：「昨天请客户吃饭花了三百二，还有打车四十五，刚收到尾款两千」</p>
        <p>· 图片：直接发账单照片、聊天截图或手写清单，模型看图识别</p>
        <p>· 图文：输入框里先写一句话，再点「+」选图片，文字和图片一起交给模型</p>
        <p>· 提问：「今天这个客户有多少账」「哪些还没确认」</p>
      </div>
    </div>
  );
}
