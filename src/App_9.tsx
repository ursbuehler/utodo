import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpDown,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Cloud,
  CloudOff,
  FileText,
  Paperclip,
  PanelLeftOpen,
  Plus,
  Search,
  Square,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { createClient } from "@supabase/supabase-js";

type TaskStatus = "offen" | "inBearbeitung" | "abgeschlossen";
type FilterMode = "aktiv" | "offen" | "inBearbeitung" | "abgeschlossen" | "alle";
type DateFilterMode = "alle" | "range" | "month" | "until";
type SortMode = "erfasst" | "datum" | "alphabet" | "kategorie";
type ViewMode = "kompakt" | "erweitert";
type SyncStatus = "idle" | "loading" | "ok" | "error";

type LoadOptions = {
  silent?: boolean;
};

type ViewPrefs = {
  webDefault: ViewMode;
  mobileDefault: ViewMode;
};

type CategoryItem = {
  id?: string;
  name: string;
  emoji: string;
  created_at?: string;
};

type FileAttachment = {
  id: string;
  name: string;
  type: string;
  size: number;
  dataUrl: string;
};

type Task = {
  id: string;
  title: string;
  category: string;
  dueDate: string;
  status: TaskStatus;
  createdAt: string;
  isImportant: boolean;
  description: string;
  attachments: FileAttachment[];
  done?: boolean;
  due_date?: string | null;
  created_at?: string;
  is_important?: boolean | null;
};

type SyncIndicatorProps = {
  syncStatus: SyncStatus;
  syncMessage: string;
  isCloudEnabled: boolean;
};

type EmojiPickerProps = {
  value: string;
  onSelect: (emoji: string) => void;
  buttonClassName?: string;
};

type AttachmentDropTextareaProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  rows: number;
  maxLength: number;
  dragOver: boolean;
  setDragOver: (value: boolean) => void;
  onDropFiles: (files: FileList | File[]) => Promise<void>;
  onPaperclipClick: () => void;
  roundedClassName?: string;
};

const STORAGE_KEY = "pendenzen-app-v15";
const SYNC_KEY = "pendenzen-sync-id";
const CATEGORY_KEY = "pendenzen-categories-v3";
const VIEW_PREFS_KEY = "pendenzen-view-prefs-v1";

const DEFAULT_CATEGORIES: CategoryItem[] = [
  { name: "Allgemein", emoji: "" },
  { name: "Arbeit", emoji: "💻" },
  { name: "Privat", emoji: "🏡" },
  { name: "Projekt", emoji: "🧩" },
  { name: "Einkauf", emoji: "🛍️" },
];

const DEFAULT_VIEW_PREFS: ViewPrefs = {
  webDefault: "kompakt",
  mobileDefault: "kompakt",
};

const EMOJI_OPTIONS = [
  "",
  "🗃️",
  "💻",
  "🏡",
  "🧩",
  "🛍️",
  "📌",
  "📞",
  "📧",
  "🧾",
  "💳",
  "🚘",
  "✈️",
  "🏥",
  "🎯",
  "🧠",
  "📚",
  "🛠️",
  "⚙️",
  "🧽",
  "🥗",
  "👨‍👩‍👧",
  "🎉",
  "📦",
  "🔐",
  "🗓️",
  "📈",
  "🏃",
  "🎵",
  "📷",
  "🌿",
];

const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024;
const MAX_FILES_PER_TASK = 5;

function createId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();

  const randomHex = (): string => Math.floor(Math.random() * 16).toString(16);
  let uuid = "";
  const template = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx";

  for (const char of template) {
    if (char === "x") uuid += randomHex();
    else if (char === "y") {
      const r = Math.floor(Math.random() * 16);
      uuid += ((r & 0x3) | 0x8).toString(16);
    } else uuid += char;
  }

  return uuid;
}

function detectMobile(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPhone|Android|Mobile|iPad|iPod/i.test(ua) || window.innerWidth < 768;
}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "";
const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  "";

const isCloudEnabled = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
const supabase = isCloudEnabled ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

function formatDate(value: string): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("de-CH", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function isOverdue(value: string): boolean {
  if (!value) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d < today;
}

function getStatusLabel(status: TaskStatus): string {
  if (status === "inBearbeitung") return "In Bearbeitung";
  if (status === "abgeschlossen") return "Abgeschlossen";
  return "Offen";
}

function getSortedCategories(categories: CategoryItem[]): CategoryItem[] {
  return [...categories].sort((a, b) =>
    a.name.localeCompare(b.name, "de-CH", { sensitivity: "base" })
  );
}

function getCategoryEmoji(categoryName: string, categories: CategoryItem[]): string {
  return categories.find((entry) => entry.name === categoryName)?.emoji || "";
}

function normalizeAttachments(value: unknown): FileAttachment[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      const entry = item as Partial<FileAttachment>;
      if (!entry?.name || !entry?.dataUrl) return null;
      return {
        id: entry.id || createId(),
        name: entry.name,
        type: entry.type || "application/octet-stream",
        size: entry.size || 0,
        dataUrl: entry.dataUrl,
      };
    })
    .filter(Boolean) as FileAttachment[];
}

function normalizeTasks(tasks: Partial<Task>[] | null | undefined): Task[] {
  return (tasks || []).map((task) => ({
    id: task.id || createId(),
    title: task.title || "",
    category: task.category || "Allgemein",
    dueDate: task.dueDate ?? task.due_date ?? "",
    status: (task.status as TaskStatus) || (task.done ? "abgeschlossen" : "offen"),
    createdAt: task.createdAt ?? task.created_at ?? new Date().toISOString(),
    isImportant: task.isImportant ?? task.is_important ?? false,
    description: task.description || "",
    attachments: normalizeAttachments((task as Partial<Task>).attachments),
  }));
}

function compareTasks(a: Task, b: Task, sortMode: SortMode): number {
  const statusOrder: Record<TaskStatus, number> = {
    offen: 0,
    inBearbeitung: 1,
    abgeschlossen: 2,
  };

  if (statusOrder[a.status] !== statusOrder[b.status]) {
    return statusOrder[a.status] - statusOrder[b.status];
  }

  if (sortMode === "erfasst") {
    if (a.isImportant !== b.isImportant) return a.isImportant ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  }

  if (sortMode === "datum") {
    if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;
    if (a.isImportant !== b.isImportant) return a.isImportant ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  }

  if (sortMode === "alphabet") {
    if (a.isImportant !== b.isImportant) return a.isImportant ? -1 : 1;
    return a.title.localeCompare(b.title, "de-CH", { sensitivity: "base" });
  }

  if (sortMode === "kategorie") {
    const categoryCompare = a.category.localeCompare(b.category, "de-CH", {
      sensitivity: "base",
    });
    if (categoryCompare !== 0) return categoryCompare;
    if (a.isImportant !== b.isImportant) return a.isImportant ? -1 : 1;
    return a.title.localeCompare(b.title, "de-CH", { sensitivity: "base" });
  }

  return b.createdAt.localeCompare(a.createdAt);
}

function SyncIndicator({ syncStatus, syncMessage, isCloudEnabled }: SyncIndicatorProps) {
  if (syncStatus === "ok") {
    return (
      <span className="inline-flex items-center gap-2 text-green-700">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-green-100 ring-1 ring-green-200">
          <Check className="h-4 w-4" strokeWidth={2.6} />
        </span>
        <span>Synchronisation aktiv.</span>
      </span>
    );
  }

  if (syncStatus === "error") {
    return (
      <span className="inline-flex items-center gap-2 text-red-700">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-red-100 ring-1 ring-red-200">
          <TriangleAlert className="h-4 w-4" />
        </span>
        <span>{syncMessage || "Synchronisation inaktiv."}</span>
      </span>
    );
  }

  if (syncStatus === "loading") {
    return (
      <span className="inline-flex items-center gap-2 text-slate-600">
        <Cloud className="h-4 w-4" />
        <span>Synchronisation wird geladen ...</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2 text-slate-600">
      {isCloudEnabled ? <Cloud className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />}
      <span>{syncMessage || "Synchronisation noch nicht verbunden."}</span>
    </span>
  );
}

function OverdueIndicator() {
  return (
    <span className="inline-flex items-center justify-center text-red-600" title="Überfällig">
      <CalendarDays className="h-4 w-4" strokeWidth={2.2} />
    </span>
  );
}

function EmojiPicker({ value, onSelect, buttonClassName }: EmojiPickerProps) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });

  useEffect(() => {
    function updatePosition() {
      if (!buttonRef.current) return;
      const rect = buttonRef.current.getBoundingClientRect();
      setPosition({
        top: rect.bottom + 8,
        left: rect.left,
      });
    }

    if (open) {
      updatePosition();
      window.addEventListener("resize", updatePosition);
      window.addEventListener("scroll", updatePosition, true);
    }

    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={
          buttonClassName ||
          "flex h-12 w-16 items-center justify-center rounded-2xl border border-slate-300 bg-white text-2xl transition hover:bg-slate-50"
        }
        aria-label="Emoji auswählen"
      >
        {value || <span className="text-xs text-slate-400">—</span>}
      </button>

      {open &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
            <div
              className="fixed z-[80] w-[280px] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl"
              style={{ top: position.top, left: position.left }}
            >
              <div className="grid grid-cols-6 gap-2">
                {EMOJI_OPTIONS.map((emoji) => (
                  <button
                    key={emoji || "empty"}
                    type="button"
                    onClick={() => {
                      onSelect(emoji);
                      setOpen(false);
                    }}
                    className={`flex h-10 w-10 items-center justify-center rounded-xl text-xl transition hover:bg-slate-100 ${
                      value === emoji ? "bg-slate-100 ring-1 ring-slate-300" : ""
                    }`}
                  >
                    {emoji || <span className="text-[10px] text-slate-400">kein</span>}
                  </button>
                ))}
              </div>
            </div>
          </>,
          document.body
        )}
    </>
  );
}

function renderDescriptionWithLinks(text: string) {
  const regex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(regex);

  return parts.map((part, index) => {
    if (/^https?:\/\/[^\s]+$/.test(part)) {
      return (
        <a
          key={index}
          href={part}
          target="_blank"
          rel="noreferrer"
          className="break-all text-blue-600 underline underline-offset-2 hover:text-blue-700"
        >
          {part}
        </a>
      );
    }
    return <span key={index}>{part}</span>;
  });
}

function AttachmentDropTextarea({
  value,
  onChange,
  placeholder,
  rows,
  maxLength,
  dragOver,
  setDragOver,
  onDropFiles,
  onPaperclipClick,
  roundedClassName = "rounded-2xl",
}: AttachmentDropTextareaProps) {
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setDragOver(false);
        await onDropFiles(e.dataTransfer.files);
      }}
      className={`relative border bg-white transition ${
        dragOver ? "border-blue-400 ring-4 ring-blue-100" : "border-slate-300"
      } ${roundedClassName}`}
    >
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={rows}
        maxLength={maxLength}
        className={`w-full bg-transparent px-4 py-3 pr-14 text-sm outline-none ${roundedClassName}`}
      />

      <button
        type="button"
        onClick={onPaperclipClick}
        className="absolute right-3 top-3 rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
        aria-label="Datei anhängen"
        title="Datei anhängen"
      >
        <Paperclip className="h-4 w-4" />
      </button>

      {dragOver ? (
        <div className={`pointer-events-none absolute inset-0 flex items-center justify-center bg-blue-50/80 text-sm font-medium text-blue-700 ${roundedClassName}`}>
          Dateien hier ablegen
        </div>
      ) : null}
    </div>
  );
}

export default function PendenzenApp() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Allgemein");
  const [categories, setCategories] = useState<CategoryItem[]>(DEFAULT_CATEGORIES);
  const [newCategory, setNewCategory] = useState("");
  const [newCategoryEmoji, setNewCategoryEmoji] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [description, setDescription] = useState("");
  const [newAttachments, setNewAttachments] = useState<FileAttachment[]>([]);
  const [isImportantNew, setIsImportantNew] = useState(false);
  const [isDescriptionDragOver, setIsDescriptionDragOver] = useState(false);

  const [filter, setFilter] = useState<FilterMode>("aktiv");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("alle");
  const [dateFilterMode, setDateFilterMode] = useState<DateFilterMode>("alle");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [dueUntil, setDueUntil] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("erfasst");

  const [syncId, setSyncId] = useState("");
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [isSyncConnected, setIsSyncConnected] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("idle");

  const [editingId, setEditingId] = useState("");
  const [editingTitle, setEditingTitle] = useState("");
  const [editingCategory, setEditingCategory] = useState("Allgemein");
  const [editingDueDate, setEditingDueDate] = useState("");
  const [editingDescription, setEditingDescription] = useState("");
  const [editingAttachments, setEditingAttachments] = useState<FileAttachment[]>([]);
  const [editingImportant, setEditingImportant] = useState(false);
  const [isEditingDescriptionDragOver, setIsEditingDescriptionDragOver] = useState(false);

  const [expandedTaskIds, setExpandedTaskIds] = useState<string[]>([]);
  const [isMobile, setIsMobile] = useState(detectMobile());
  const [viewPrefs, setViewPrefs] = useState<ViewPrefs>(DEFAULT_VIEW_PREFS);
  const [viewMode, setViewMode] = useState<ViewMode>("kompakt");

  const newFileInputRef = useRef<HTMLInputElement | null>(null);
  const editFileInputRef = useRef<HTMLInputElement | null>(null);

  const sortedCategories = useMemo(() => getSortedCategories(categories), [categories]);

  async function filesToAttachments(fileList: FileList | File[]): Promise<FileAttachment[]> {
    const files = Array.from(fileList).slice(0, MAX_FILES_PER_TASK);
    const validFiles = files.filter((file) => file.size <= MAX_FILE_SIZE_BYTES);

    const readers = validFiles.map(
      (file) =>
        new Promise<FileAttachment>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () =>
            resolve({
              id: createId(),
              name: file.name,
              type: file.type || "application/octet-stream",
              size: file.size,
              dataUrl: String(reader.result || ""),
            });
          reader.onerror = () => reject(new Error(`Datei ${file.name} konnte nicht gelesen werden.`));
          reader.readAsDataURL(file);
        })
    );

    return Promise.all(readers);
  }

  async function addFilesToNew(fileList: FileList | File[]) {
    const nextFiles = await filesToAttachments(fileList);
    setNewAttachments((prev) => [...prev, ...nextFiles].slice(0, MAX_FILES_PER_TASK));
  }

  async function addFilesToEdit(fileList: FileList | File[]) {
    const nextFiles = await filesToAttachments(fileList);
    setEditingAttachments((prev) => [...prev, ...nextFiles].slice(0, MAX_FILES_PER_TASK));
  }

  function removeNewAttachment(id: string) {
    setNewAttachments((prev) => prev.filter((file) => file.id !== id));
  }

  function removeEditingAttachment(id: string) {
    setEditingAttachments((prev) => prev.filter((file) => file.id !== id));
  }

  function downloadAttachment(file: FileAttachment) {
    const link = document.createElement("a");
    link.href = file.dataUrl;
    link.download = file.name;
    link.click();
  }

  useEffect(() => {
    const onResize = () => setIsMobile(detectMobile());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const savedSyncId = localStorage.getItem(SYNC_KEY) || "";
    setSyncId(savedSyncId);

    const savedCategories = localStorage.getItem(CATEGORY_KEY);
    if (savedCategories) {
      try {
        const parsed = JSON.parse(savedCategories) as CategoryItem[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCategories(parsed);
          const firstSorted = getSortedCategories(parsed)[0];
          setCategory(firstSorted?.name || "Allgemein");
          setEditingCategory(firstSorted?.name || "Allgemein");
        }
      } catch {
        setCategories(DEFAULT_CATEGORIES);
      }
    }

    const savedViewPrefs = localStorage.getItem(VIEW_PREFS_KEY);
    if (savedViewPrefs) {
      try {
        const parsed = JSON.parse(savedViewPrefs) as Partial<ViewPrefs>;
        setViewPrefs({ ...DEFAULT_VIEW_PREFS, ...parsed });
      } catch {
        setViewPrefs(DEFAULT_VIEW_PREFS);
      }
    }

    const savedTasks = localStorage.getItem(STORAGE_KEY);
    if (savedTasks) {
      try {
        setTasks(normalizeTasks(JSON.parse(savedTasks) as Partial<Task>[]));
      } catch {
        setTasks([]);
      }
    }
  }, []);

  useEffect(() => {
    setViewMode(isMobile ? viewPrefs.mobileDefault : viewPrefs.webDefault);
  }, [isMobile, viewPrefs]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  }, [tasks]);

  useEffect(() => {
    localStorage.setItem(CATEGORY_KEY, JSON.stringify(categories));
    if (!categories.some((entry) => entry.name === category)) {
      setCategory(getSortedCategories(categories)[0]?.name || "Allgemein");
    }
  }, [categories, category]);

  useEffect(() => {
    localStorage.setItem(VIEW_PREFS_KEY, JSON.stringify(viewPrefs));
  }, [viewPrefs]);

  useEffect(() => {
    if (!syncId.trim() || !supabase) return;

    async function autoConnect() {
      try {
        setSyncStatus("loading");
        await loadCloudCategories(syncId);
        await loadCloudTasks(syncId, { silent: true });
        setIsSyncConnected(true);
        setSyncStatus("ok");
        setSyncMessage("Synchronisation aktiv.");
      } catch {
        setIsSyncConnected(false);
        setSyncStatus("error");
        setSyncMessage("Synchronisation inaktiv.");
      }
    }

    void autoConnect();
  }, [syncId]);

  async function loadCloudTasks(currentSyncId: string, options: LoadOptions = {}): Promise<void> {
    if (!supabase || !currentSyncId.trim()) return;

    if (!options.silent) {
      setIsLoading(true);
      setSyncMessage("");
      setSyncStatus("loading");
    }

    const { data, error } = await supabase
      .from("tasks")
      .select("id, sync_id, title, category, due_date, status, created_at, is_important, description, attachments")
      .eq("sync_id", currentSyncId.trim())
      .order("created_at", { ascending: false });

    if (!options.silent) setIsLoading(false);

    if (error) {
      setSyncStatus("error");
      setIsSyncConnected(false);
      setSyncMessage(`Synchronisation inaktiv: ${error.message}`);
      return;
    }

    setTasks(normalizeTasks((data as unknown as Partial<Task>[]) || []));
    setSyncStatus("ok");
    setIsSyncConnected(true);

    if (!options.silent) setSyncMessage("Synchronisation aktiv.");
  }

  async function loadCloudCategories(currentSyncId: string): Promise<void> {
    if (!supabase || !currentSyncId.trim()) return;

    const { data, error } = await supabase
      .from("categories")
      .select("id, sync_id, name, emoji, created_at")
      .eq("sync_id", currentSyncId.trim())
      .order("name", { ascending: true });

    if (error) {
      console.error("SUPABASE CATEGORY LOAD ERROR:", error);
      return;
    }

    const mapped = ((data as unknown as CategoryItem[]) || []).map((entry) => ({
      id: entry.id,
      name: entry.name,
      emoji: entry.emoji || "",
      created_at: entry.created_at,
    }));

    if (mapped.length > 0) setCategories(mapped);
  }

  async function connectSync(): Promise<void> {
    const cleanSyncId = syncId.trim();
    localStorage.setItem(SYNC_KEY, cleanSyncId);

    if (!cleanSyncId) {
      setIsSyncConnected(false);
      setSyncStatus("error");
      setSyncMessage("Bitte einen Synchronisations-Code eingeben.");
      return;
    }

    if (!supabase) {
      setIsSyncConnected(false);
      setSyncStatus("error");
      setSyncMessage("Synchronisation inaktiv: Supabase ist noch nicht konfiguriert.");
      return;
    }

    await loadCloudCategories(cleanSyncId);
    await loadCloudTasks(cleanSyncId);
  }

  async function saveTaskToCloud(task: Task): Promise<boolean> {
    if (!supabase || !syncId.trim()) return false;

    const { error } = await supabase.from("tasks").upsert({
      id: task.id,
      sync_id: syncId.trim(),
      title: task.title,
      category: task.category,
      due_date: task.dueDate || null,
      status: task.status,
      created_at: task.createdAt,
      is_important: task.isImportant ?? false,
      description: task.description || "",
      attachments: task.attachments || [],
    });

    if (error) {
      console.error("SUPABASE SAVE ERROR:", error);
      setSyncStatus("error");
      setSyncMessage(`Synchronisation inaktiv: ${error.message}`);
      return false;
    }

    setSyncStatus("ok");
    setSyncMessage("Synchronisation aktiv.");
    return true;
  }

  async function deleteTaskFromCloud(id: string): Promise<boolean> {
    if (!supabase || !syncId.trim()) return false;

    const { error } = await supabase
      .from("tasks")
      .delete()
      .eq("id", id)
      .eq("sync_id", syncId.trim());

    if (error) {
      console.error("SUPABASE DELETE ERROR:", error);
      setSyncStatus("error");
      setSyncMessage(`Synchronisation inaktiv: ${error.message}`);
      return false;
    }

    setSyncStatus("ok");
    setSyncMessage("Synchronisation aktiv.");
    return true;
  }

  async function saveCategoryToCloud(categoryItem: CategoryItem): Promise<boolean> {
    if (!supabase || !syncId.trim()) return false;

    const { error } = await supabase.from("categories").upsert({
      sync_id: syncId.trim(),
      name: categoryItem.name,
      emoji: categoryItem.emoji || "",
    });

    if (error) {
      console.error("SUPABASE CATEGORY SAVE ERROR:", error);
      setSyncStatus("error");
      setSyncMessage(`Synchronisation inaktiv: ${error.message}`);
      return false;
    }

    return true;
  }

  async function updateCategoryEmoji(categoryName: string, emoji: string): Promise<void> {
    if (!supabase || !syncId.trim()) return;

    const previousCategories = categories;
    setCategories((prev) =>
      prev.map((entry) => (entry.name === categoryName ? { ...entry, emoji } : entry))
    );

    const { error } = await supabase
      .from("categories")
      .update({ emoji })
      .eq("sync_id", syncId.trim())
      .eq("name", categoryName);

    if (error) {
      console.error("SUPABASE CATEGORY UPDATE ERROR:", error);
      setCategories(previousCategories);
      setSyncStatus("error");
      setSyncMessage(`Synchronisation inaktiv: ${error.message}`);
      return;
    }

    await loadCloudCategories(syncId);
  }

  async function deleteCategoryFromCloud(categoryName: string): Promise<boolean> {
    if (!supabase || !syncId.trim()) return false;

    const { error } = await supabase
      .from("categories")
      .delete()
      .eq("sync_id", syncId.trim())
      .eq("name", categoryName);

    if (error) {
      console.error("SUPABASE CATEGORY DELETE ERROR:", error);
      setSyncStatus("error");
      setSyncMessage(`Synchronisation inaktiv: ${error.message}`);
      return false;
    }

    return true;
  }

  async function addTask(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    const newTask: Task = {
      id: createId(),
      title: cleanTitle,
      category,
      dueDate,
      status: "offen",
      createdAt: new Date().toISOString(),
      isImportant: isImportantNew,
      description: description.trim(),
      attachments: newAttachments,
    };

    setTasks((prev) => [newTask, ...prev]);

    const ok = await saveTaskToCloud(newTask);
    if (!ok) {
      setTasks((prev) => prev.filter((task) => task.id !== newTask.id));
      return;
    }

    await loadCloudTasks(syncId, { silent: true });
    setTitle("");
    setCategory(sortedCategories[0]?.name || "Allgemein");
    setDueDate("");
    setDescription("");
    setNewAttachments([]);
    setIsImportantNew(false);
    setIsDescriptionDragOver(false);
  }

  async function cycleTaskStatus(id: string): Promise<void> {
    const existingTask = tasks.find((entry) => entry.id === id);
    if (!existingTask) return;

    const nextStatus: TaskStatus =
      existingTask.status === "offen"
        ? "inBearbeitung"
        : existingTask.status === "inBearbeitung"
          ? "abgeschlossen"
          : "offen";

    const updatedTask: Task = { ...existingTask, status: nextStatus };

    setTasks((prev) => prev.map((entry) => (entry.id === id ? updatedTask : entry)));

    const ok = await saveTaskToCloud(updatedTask);
    if (!ok) {
      setTasks((prev) => prev.map((entry) => (entry.id === id ? existingTask : entry)));
      return;
    }

    await loadCloudTasks(syncId, { silent: true });
  }

  async function toggleImportant(id: string): Promise<void> {
    const existingTask = tasks.find((entry) => entry.id === id);
    if (!existingTask) return;

    const updatedTask: Task = {
      ...existingTask,
      isImportant: !existingTask.isImportant,
    };

    setTasks((prev) => prev.map((entry) => (entry.id === id ? updatedTask : entry)));

    const ok = await saveTaskToCloud(updatedTask);
    if (!ok) {
      setTasks((prev) => prev.map((entry) => (entry.id === id ? existingTask : entry)));
      return;
    }

    await loadCloudTasks(syncId, { silent: true });
  }

  async function deleteTask(id: string): Promise<void> {
    const previousTasks = tasks;
    setTasks((prev) => prev.filter((task) => task.id !== id));

    const ok = await deleteTaskFromCloud(id);
    if (!ok) {
      setTasks(previousTasks);
      return;
    }

    await loadCloudTasks(syncId, { silent: true });
  }

  function startEditing(task: Task): void {
    setEditingId(task.id);
    setEditingTitle(task.title);
    setEditingCategory(task.category || sortedCategories[0]?.name || "Allgemein");
    setEditingDueDate(task.dueDate || "");
    setEditingDescription(task.description || "");
    setEditingAttachments(task.attachments || []);
    setEditingImportant(task.isImportant ?? false);
    setExpandedTaskIds((prev) => (prev.includes(task.id) ? prev : [...prev, task.id]));
  }

  function cancelEditing(): void {
    setEditingId("");
    setEditingTitle("");
    setEditingCategory(sortedCategories[0]?.name || "Allgemein");
    setEditingDueDate("");
    setEditingDescription("");
    setEditingAttachments([]);
    setEditingImportant(false);
    setIsEditingDescriptionDragOver(false);
  }

  async function addCategory(): Promise<void> {
    const cleanCategory = newCategory.trim();
    if (!cleanCategory) return;

    if (categories.some((entry) => entry.name === cleanCategory)) {
      setNewCategory("");
      return;
    }

    const categoryItem: CategoryItem = {
      name: cleanCategory,
      emoji: newCategoryEmoji || "",
    };

    setCategories((prev) => [...prev, categoryItem]);

    const ok = await saveCategoryToCloud(categoryItem);
    if (!ok) {
      setCategories((prev) => prev.filter((entry) => entry.name !== cleanCategory));
      return;
    }

    await loadCloudCategories(syncId);
    setCategory(cleanCategory);
    setNewCategory("");
    setNewCategoryEmoji("");
  }

  async function removeCategory(categoryToRemove: string): Promise<void> {
    if (categories.length === 1) return;

    const usedByTasks = tasks.some((task) => task.category === categoryToRemove);

    if (usedByTasks) {
      const confirmed = window.confirm(
        `Die Kategorie "${categoryToRemove}" wird bereits in Pendenzen verwendet. Wirklich löschen?`
      );
      if (!confirmed) return;
    }

    const fallbackCategory =
      categories.find((entry) => entry.name !== categoryToRemove)?.name || "Allgemein";

    const previousCategories = categories;
    const previousTasks = tasks;

    setCategories((prev) => prev.filter((entry) => entry.name !== categoryToRemove));
    setTasks((prev) =>
      prev.map((task) =>
        task.category === categoryToRemove ? { ...task, category: fallbackCategory } : task
      )
    );

    const ok = await deleteCategoryFromCloud(categoryToRemove);
    if (!ok) {
      setCategories(previousCategories);
      setTasks(previousTasks);
      return;
    }

    for (const task of previousTasks) {
      if (task.category === categoryToRemove) {
        await saveTaskToCloud({ ...task, category: fallbackCategory });
      }
    }

    await loadCloudCategories(syncId);
    await loadCloudTasks(syncId, { silent: true });
  }

  async function saveEditedTask(id: string): Promise<void> {
    const cleanTitle = editingTitle.trim();
    if (!cleanTitle) return;

    const existingTask = tasks.find((task) => task.id === id);
    if (!existingTask) return;

    const updatedTask: Task = {
      ...existingTask,
      title: cleanTitle,
      category: editingCategory || sortedCategories[0]?.name || "Allgemein",
      dueDate: editingDueDate || "",
      description: editingDescription.trim(),
      attachments: editingAttachments,
      isImportant: editingImportant,
    };

    setTasks((prev) => prev.map((task) => (task.id === id ? updatedTask : task)));

    const ok = await saveTaskToCloud(updatedTask);
    if (!ok) {
      setTasks((prev) => prev.map((task) => (task.id === id ? existingTask : task)));
      return;
    }

    setEditingId("");
    setEditingTitle("");
    setEditingCategory(sortedCategories[0]?.name || "Allgemein");
    setEditingDueDate("");
    setEditingDescription("");
    setEditingAttachments([]);
    setEditingImportant(false);
    setIsEditingDescriptionDragOver(false);
    await loadCloudTasks(syncId, { silent: true });
  }

  useEffect(() => {
    if (!isSyncConnected || !supabase || !syncId.trim()) return;

    const intervalId = window.setInterval(() => {
      void loadCloudCategories(syncId);
      void loadCloudTasks(syncId, { silent: true });
    }, 8000);

    return () => window.clearInterval(intervalId);
  }, [isSyncConnected, syncId]);

  function toggleTaskExpanded(id: string): void {
    setExpandedTaskIds((prev) =>
      prev.includes(id) ? prev.filter((entry) => entry !== id) : [...prev, id]
    );
  }

  function isTaskExpanded(id: string): boolean {
    return viewMode === "erweitert" || expandedTaskIds.includes(id);
  }

  const filteredTasks = useMemo((): Task[] => {
    const searchLower = search.toLowerCase();

    return [...tasks]
      .filter((task) => {
        if (filter === "aktiv") return task.status !== "abgeschlossen";
        if (filter === "offen") return task.status === "offen";
        if (filter === "inBearbeitung") return task.status === "inBearbeitung";
        if (filter === "abgeschlossen") return task.status === "abgeschlossen";
        return true;
      })
      .filter((task) => (categoryFilter === "alle" ? true : task.category === categoryFilter))
      .filter((task) => {
        if (
          !task.title.toLowerCase().includes(searchLower) &&
          !task.category.toLowerCase().includes(searchLower) &&
          !task.description.toLowerCase().includes(searchLower)
        ) {
          return false;
        }

        if (dateFilterMode === "alle") return true;
        if (!task.dueDate) return false;

        if (dateFilterMode === "range") {
          if (dateFrom && task.dueDate < dateFrom) return false;
          if (dateTo && task.dueDate > dateTo) return false;
          return true;
        }

        if (dateFilterMode === "month") {
          return !monthFilter ? true : task.dueDate.startsWith(monthFilter);
        }

        if (dateFilterMode === "until") {
          return !dueUntil ? true : task.dueDate <= dueUntil;
        }

        return true;
      })
      .sort((a, b) => compareTasks(a, b, sortMode));
  }, [
    tasks,
    filter,
    search,
    categoryFilter,
    dateFilterMode,
    dateFrom,
    dateTo,
    dueUntil,
    monthFilter,
    sortMode,
  ]);

  return (
    <main className="min-h-screen bg-gradient-to-b from-slate-100 via-slate-50 to-white text-slate-900">
      {isSettingsOpen ? (
        <div className="fixed inset-0 z-40">
          <div
            className="absolute inset-0 bg-slate-900/30 backdrop-blur-[2px]"
            onClick={() => setIsSettingsOpen(false)}
          />
          <aside className="absolute left-0 top-0 h-full w-full max-w-[460px] overflow-hidden bg-white shadow-2xl ring-1 ring-slate-200">
            <div className="flex h-full flex-col">
              <div className="flex items-center justify-between border-b border-slate-200 px-6 py-5">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Einstellungen</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Synchronisation, Kategorien und Standardansichten
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(false)}
                  className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                  aria-label="Einstellungen schliessen"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto px-6 py-5">
                <div className="space-y-5">
                  <div className="space-y-3 rounded-3xl bg-slate-50 p-5 ring-1 ring-slate-200">
                    <h3 className="text-sm font-semibold">Synchronisation</h3>
                    <div>
                      <label className="mb-1 block text-sm font-medium">Synchronisationsschlüssel</label>
                      <input
                        value={syncId}
                        onChange={(e) => setSyncId(e.target.value)}
                        placeholder="z. B. urs-pendenzen"
                        className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => void connectSync()}
                        className="w-full rounded-2xl bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:opacity-95"
                      >
                        {isLoading ? "Lädt ..." : "Synchronisation verbinden"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void loadCloudCategories(syncId);
                          void loadCloudTasks(syncId);
                        }}
                        className="w-full rounded-2xl bg-white px-4 py-3 text-sm font-medium text-slate-800 shadow-sm ring-1 ring-slate-200 transition hover:bg-slate-100"
                      >
                        Jetzt synchronisieren
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-3xl bg-slate-50 p-5 ring-1 ring-slate-200">
                    <h3 className="text-sm font-semibold">Standardansicht</h3>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-sm font-medium">Webbrowser</label>
                        <select
                          value={viewPrefs.webDefault}
                          onChange={(e) =>
                            setViewPrefs((prev) => ({
                              ...prev,
                              webDefault: e.target.value as ViewMode,
                            }))
                          }
                          className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                        >
                          <option value="kompakt">Kompakt</option>
                          <option value="erweitert">Erweitert</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium">iPhone / Mobile</label>
                        <select
                          value={viewPrefs.mobileDefault}
                          onChange={(e) =>
                            setViewPrefs((prev) => ({
                              ...prev,
                              mobileDefault: e.target.value as ViewMode,
                            }))
                          }
                          className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                        >
                          <option value="kompakt">Kompakt</option>
                          <option value="erweitert">Erweitert</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4 rounded-3xl bg-slate-50 p-5 ring-1 ring-slate-200">
                    <div>
                      <h3 className="text-sm font-semibold">Kategorien</h3>
                      <p className="mt-1 text-xs text-slate-600">
                        Kategorien anlegen, Emojis optional auswählen und später wieder ändern.
                      </p>
                    </div>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                      <EmojiPicker value={newCategoryEmoji} onSelect={setNewCategoryEmoji} />
                      <input
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value)}
                        placeholder="Neue Kategorie"
                        className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                      />
                      <button
                        type="button"
                        onClick={() => void addCategory()}
                        className="rounded-2xl bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:opacity-95"
                      >
                        Hinzufügen
                      </button>
                    </div>

                    <div className="space-y-2">
                      {sortedCategories.map((entry) => (
                        <div
                          key={entry.name}
                          className="flex items-center justify-between gap-3 rounded-2xl bg-white px-3 py-3 ring-1 ring-slate-200"
                        >
                          <div className="flex items-center gap-3">
                            {entry.emoji ? <span className="text-xl">{entry.emoji}</span> : null}
                            <span className="text-sm text-slate-700">{entry.name}</span>
                          </div>

                          <div className="flex items-center gap-2">
                            <EmojiPicker
                              value={entry.emoji}
                              onSelect={(emoji) => void updateCategoryEmoji(entry.name, emoji)}
                              buttonClassName="flex h-10 w-14 items-center justify-center rounded-xl border border-slate-300 bg-white text-xl transition hover:bg-slate-50"
                            />

                            {categories.length > 1 ? (
                              <button
                                type="button"
                                onClick={() => void removeCategory(entry.name)}
                                className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                                aria-label={`${entry.name} löschen`}
                              >
                                <X className="h-4 w-4" />
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      ) : null}

      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
        <div className="grid gap-6 lg:grid-cols-[330px_minmax(0,1fr)]">
          <section className="rounded-[2rem] bg-white/95 p-6 shadow-lg shadow-slate-200/60 ring-1 ring-slate-200 backdrop-blur lg:sticky lg:top-6 lg:h-fit">
            <div className="mb-6">
              <img
                src="/logo.png"
                alt="uTodo Logo"
                className="h-auto w-[220px] max-w-full"
              />
              <p className="mt-3 text-sm font-medium tracking-wide text-slate-600">
                Organisiert. Überall. Sofort.
              </p>
            </div>

            <div className="mb-6 rounded-3xl border border-slate-200 bg-slate-50/90 p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold">Status</div>
                  <div className="mt-2 text-xs leading-5">
                    <SyncIndicator
                      syncStatus={syncStatus}
                      syncMessage={syncMessage}
                      isCloudEnabled={isCloudEnabled}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(true)}
                  className="rounded-2xl border border-slate-200 bg-white p-3 text-slate-700 shadow-sm transition hover:bg-slate-100 hover:shadow"
                  aria-label="Einstellungen öffnen"
                >
                  <PanelLeftOpen className="h-5 w-5" />
                </button>
              </div>
            </div>

            <form onSubmit={addTask} className="space-y-3">
              <div>
                <label className="mb-1 block text-sm font-medium">Neue Pendenz</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="z. B. Offerte prüfen"
                  className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none ring-0 transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium">Kategorie</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                  >
                    {sortedCategories.map((entry) => (
                      <option key={entry.name} value={entry.name}>
                        {entry.emoji ? `${entry.emoji} ${entry.name}` : entry.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium">Fällig am</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium">Detailbeschreibung</label>

                <AttachmentDropTextarea
                  value={description}
                  onChange={setDescription}
                  placeholder="Optionale Zusatzinformationen, Notizen oder Links zur Pendenz"
                  rows={6}
                  maxLength={5000}
                  dragOver={isDescriptionDragOver}
                  setDragOver={setIsDescriptionDragOver}
                  onDropFiles={addFilesToNew}
                  onPaperclipClick={() => newFileInputRef.current?.click()}
                />

                <input
                  ref={newFileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={async (e: ChangeEvent<HTMLInputElement>) => {
                    if (e.target.files) await addFilesToNew(e.target.files);
                    e.target.value = "";
                  }}
                />

                <div className="mt-1 flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">{description.length}/5000</p>
                  <p className="text-xs text-slate-500">
                    Dateien per Drag & Drop ins Textfeld oder via Büroklammer
                  </p>
                </div>

                {newAttachments.length > 0 ? (
                  <div className="mt-3 space-y-2">
                    {newAttachments.map((file) => (
                      <div
                        key={file.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-800">
                            {file.name}
                          </div>
                          <div className="text-xs text-slate-500">{formatFileSize(file.size)}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeNewAttachment(file.id)}
                          className="rounded-full p-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              <label className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={isImportantNew}
                  onChange={(e) => setIsImportantNew(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                <span>Als wichtig markieren</span>
              </label>

              <button
                type="submit"
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-base font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:opacity-95"
              >
                <Plus className="h-5 w-5" />
                Pendenz hinzufügen
              </button>
            </form>
          </section>

          <section className="rounded-[2rem] bg-white/95 p-6 shadow-lg shadow-slate-200/60 ring-1 ring-slate-200 backdrop-blur">
            <div className="border-b border-slate-100 pb-4">
              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Suchen"
                  className="w-full rounded-2xl border border-slate-300 bg-white py-3 pl-10 pr-12 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                />
                {search ? (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    aria-label="Suche leeren"
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    ["aktiv", "Aktiv"],
                    ["offen", "Offen"],
                    ["inBearbeitung", "In Bearbeitung"],
                    ["abgeschlossen", "Abgeschlossen"],
                    ["alle", "Alle"],
                  ].map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setFilter(value as FilterMode)}
                      className={`rounded-full border px-4 py-2 text-sm font-medium transition ${
                        filter === value
                          ? "border-slate-900 bg-slate-900 text-white shadow-sm"
                          : "border-transparent bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-2xl bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setViewMode("kompakt")}
                      className={`rounded-xl px-4 py-2 text-sm font-medium transition ${
                        viewMode === "kompakt"
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600"
                      }`}
                    >
                      Kompakt
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("erweitert")}
                      className={`rounded-xl px-4 py-2 text-sm font-medium transition ${
                        viewMode === "erweitert"
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-600"
                      }`}
                    >
                      Erweitert
                    </button>
                  </div>

                  <div className="relative">
                    <ArrowUpDown className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <select
                      value={sortMode}
                      onChange={(e) => setSortMode(e.target.value as SortMode)}
                      className="rounded-2xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                    >
                      <option value="erfasst">Nach Erfassung</option>
                      <option value="datum">Nach Datum</option>
                      <option value="alphabet">Nach Alphabet</option>
                      <option value="kategorie">Nach Kategorie</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_1.2fr]">
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Kategorie
                  </div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                  >
                    <option value="alle">Alle Kategorien</option>
                    {sortedCategories.map((entry) => (
                      <option key={entry.name} value={entry.name}>
                        {entry.emoji ? `${entry.emoji} ${entry.name}` : entry.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Datum
                  </div>
                  <div className="grid gap-2">
                    <select
                      value={dateFilterMode}
                      onChange={(e) => setDateFilterMode(e.target.value as DateFilterMode)}
                      className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                    >
                      <option value="alle">Alle Daten</option>
                      <option value="range">Von bis</option>
                      <option value="month">Monat / Jahr</option>
                      <option value="until">Zu erledigen bis</option>
                    </select>

                    {dateFilterMode === "range" ? (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="date"
                          value={dateFrom}
                          onChange={(e) => setDateFrom(e.target.value)}
                          className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                        />
                        <input
                          type="date"
                          value={dateTo}
                          onChange={(e) => setDateTo(e.target.value)}
                          className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                        />
                      </div>
                    ) : null}

                    {dateFilterMode === "month" ? (
                      <input
                        type="month"
                        value={monthFilter}
                        onChange={(e) => setMonthFilter(e.target.value)}
                        className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                      />
                    ) : null}

                    {dateFilterMode === "until" ? (
                      <input
                        type="date"
                        value={dueUntil}
                        onChange={(e) => setDueUntil(e.target.value)}
                        className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                      />
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {filteredTasks.length === 0 ? (
                <div className="rounded-[1.6rem] border border-dashed border-slate-300 bg-slate-50/70 p-10 text-center text-slate-500">
                  Noch keine passenden Pendenzen vorhanden.
                </div>
              ) : (
                filteredTasks.map((task) => {
                  const expanded = isTaskExpanded(task.id);
                  const overdue = task.status !== "abgeschlossen" && isOverdue(task.dueDate);
                  const categoryEmoji = getCategoryEmoji(task.category, categories);
                  const hasDescription = task.description.trim().length > 0;
                  const hasAttachments = task.attachments.length > 0;

                  return (
                    <article
                      key={task.id}
                      className="rounded-[1.6rem] border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                    >
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          onClick={() => void cycleTaskStatus(task.id)}
                          className="rounded-lg p-0.5 text-slate-700 transition hover:bg-slate-100 self-start mt-[1px]"
                          aria-label="Status wechseln"
                          title="Offen → In Bearbeitung → Abgeschlossen"
                        >
                          {task.status === "offen" ? (
                            <Square className="h-5 w-5" />
                          ) : task.status === "inBearbeitung" ? (
                            <div className="flex h-5 w-5 items-center justify-center rounded-md border-2 border-green-700 bg-green-50 text-green-700 shadow-sm">
                              <Check className="h-4 w-4" strokeWidth={2.6} />
                            </div>
                          ) : (
                            <div className="flex h-5 w-5 items-center justify-center rounded-sm border border-red-600 bg-red-600 text-white">
                              <Check className="h-4 w-4" strokeWidth={2.6} />
                            </div>
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          {editingId === task.id ? (
                            <div className="space-y-2">
                              <input
                                value={editingTitle}
                                onChange={(e) => setEditingTitle(e.target.value)}
                                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                              />
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <select
                                  value={editingCategory}
                                  onChange={(e) => setEditingCategory(e.target.value)}
                                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                                >
                                  {sortedCategories.map((entry) => (
                                    <option key={entry.name} value={entry.name}>
                                      {entry.emoji ? `${entry.emoji} ${entry.name}` : entry.name}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="date"
                                  value={editingDueDate}
                                  onChange={(e) => setEditingDueDate(e.target.value)}
                                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200/70"
                                />
                              </div>

                              <div>
                                <AttachmentDropTextarea
                                  value={editingDescription}
                                  onChange={setEditingDescription}
                                  placeholder="Detailbeschreibung, Notizen oder Links"
                                  rows={8}
                                  maxLength={5000}
                                  dragOver={isEditingDescriptionDragOver}
                                  setDragOver={setIsEditingDescriptionDragOver}
                                  onDropFiles={addFilesToEdit}
                                  onPaperclipClick={() => editFileInputRef.current?.click()}
                                  roundedClassName="rounded-xl"
                                />

                                <input
                                  ref={editFileInputRef}
                                  type="file"
                                  multiple
                                  className="hidden"
                                  onChange={async (e: ChangeEvent<HTMLInputElement>) => {
                                    if (e.target.files) await addFilesToEdit(e.target.files);
                                    e.target.value = "";
                                  }}
                                />

                                <div className="mt-1 flex items-center justify-between gap-3">
                                  <p className="text-xs text-slate-500">
                                    {editingDescription.length}/5000
                                  </p>
                                  <p className="text-xs text-slate-500">
                                    Dateien per Drag & Drop ins Textfeld oder via Büroklammer
                                  </p>
                                </div>

                                {editingAttachments.length > 0 ? (
                                  <div className="mt-3 space-y-2">
                                    {editingAttachments.map((file) => (
                                      <div
                                        key={file.id}
                                        className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200"
                                      >
                                        <div className="min-w-0">
                                          <div className="truncate text-sm font-medium text-slate-800">
                                            {file.name}
                                          </div>
                                          <div className="text-xs text-slate-500">
                                            {formatFileSize(file.size)}
                                          </div>
                                        </div>

                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() => downloadAttachment(file)}
                                            className="rounded-full p-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                                            aria-label="Datei herunterladen"
                                          >
                                            <Paperclip className="h-4 w-4" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => removeEditingAttachment(file.id)}
                                            className="rounded-full p-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                                            aria-label="Datei entfernen"
                                          >
                                            <X className="h-4 w-4" />
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                ) : null}
                              </div>

                              <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                                <input
                                  type="checkbox"
                                  checked={editingImportant}
                                  onChange={(e) => setEditingImportant(e.target.checked)}
                                  className="h-4 w-4 rounded border-slate-300"
                                />
                                <span>Als wichtig markieren</span>
                              </label>

                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => void saveEditedTask(task.id)}
                                  className="rounded-xl bg-slate-900 px-3 py-2 text-sm font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:opacity-95"
                                >
                                  Speichern
                                </button>
                                <button
                                  type="button"
                                  onClick={cancelEditing}
                                  className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-200"
                                >
                                  Abbrechen
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex flex-1 items-center gap-1.5">
                                {task.isImportant ? (
                                  <button
                                    type="button"
                                    onClick={() => void toggleImportant(task.id)}
                                    className="rounded-full p-0.5 text-red-600 transition hover:bg-red-50"
                                    aria-label="Wichtig-Markierung entfernen"
                                    title="Wichtig"
                                  >
                                    <CircleAlert className="h-4 w-4" strokeWidth={2.2} />
                                  </button>
                                ) : null}

                                {categoryEmoji ? (
                                  <span className="inline-flex shrink-0 items-center text-[15px] leading-none">
                                    {categoryEmoji}
                                  </span>
                                ) : null}

                                <h2
                                  className={`min-w-0 text-base font-medium leading-5 ${
                                    task.status === "abgeschlossen"
                                      ? "text-slate-400 line-through"
                                      : "text-slate-900"
                                  }`}
                                >
                                  {task.title}
                                </h2>

                                {hasDescription ? (
                                  <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                                ) : null}

                                {hasAttachments ? (
                                  <Paperclip className="h-4 w-4 shrink-0 text-slate-400" />
                                ) : null}

                                {overdue ? <OverdueIndicator /> : null}
                              </div>

                              {viewMode === "kompakt" ? (
                                <button
                                  type="button"
                                  onClick={() => toggleTaskExpanded(task.id)}
                                  className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                                  aria-label="Details anzeigen"
                                >
                                  {expanded ? (
                                    <ChevronUp className="h-4 w-4" />
                                  ) : (
                                    <ChevronDown className="h-4 w-4" />
                                  )}
                                </button>
                              ) : null}
                            </div>
                          )}

                          {viewMode === "kompakt" && expanded && editingId !== task.id ? (
                            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                                <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">
                                  {categoryEmoji ? `${categoryEmoji} ${task.category}` : task.category}
                                </span>
                                {task.dueDate ? (
                                  <span
                                    className={`rounded-full px-3 py-1 ${
                                      isOverdue(task.dueDate) && task.status !== "abgeschlossen"
                                        ? "bg-red-100 text-red-700"
                                        : "bg-slate-100 text-slate-600"
                                    }`}
                                  >
                                    {formatDate(task.dueDate)}
                                  </span>
                                ) : null}
                                <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">
                                  {getStatusLabel(task.status)}
                                </span>
                              </div>

                              <div className="flex items-center gap-1 self-start">
                                <button
                                  type="button"
                                  onClick={() => startEditing(task)}
                                  className="rounded-full border border-transparent px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                                >
                                  Bearbeiten
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void deleteTask(task.id)}
                                  className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                                  aria-label="Pendenz löschen"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                          ) : null}

                          {viewMode === "erweitert" && editingId !== task.id ? (
                            <div className="mt-3 space-y-3">
                              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                                  <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">
                                    {categoryEmoji ? `${categoryEmoji} ${task.category}` : task.category}
                                  </span>
                                  {task.dueDate ? (
                                    <span
                                      className={`rounded-full px-3 py-1 ${
                                        isOverdue(task.dueDate) && task.status !== "abgeschlossen"
                                          ? "bg-red-100 text-red-700"
                                          : "bg-slate-100 text-slate-600"
                                      }`}
                                    >
                                      {formatDate(task.dueDate)}
                                    </span>
                                  ) : null}
                                  <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">
                                    {getStatusLabel(task.status)}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1 self-start">
                                  <button
                                    type="button"
                                    onClick={() => startEditing(task)}
                                    className="rounded-full border border-transparent px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                                  >
                                    Bearbeiten
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void deleteTask(task.id)}
                                    className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                                    aria-label="Pendenz löschen"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>

                              {task.description ? (
                                <div className="rounded-2xl bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700 ring-1 ring-slate-200">
                                  <div
                                    style={{
                                      display: "-webkit-box",
                                      WebkitLineClamp: 5,
                                      WebkitBoxOrient: "vertical",
                                      overflow: "hidden",
                                      whiteSpace: "pre-wrap",
                                      wordBreak: "break-word",
                                    }}
                                  >
                                    {renderDescriptionWithLinks(task.description)}
                                  </div>
                                </div>
                              ) : null}

                              {task.attachments.length > 0 ? (
                                <div className="flex flex-wrap gap-2">
                                  {task.attachments.map((file) => (
                                    <button
                                      key={file.id}
                                      type="button"
                                      onClick={() => downloadAttachment(file)}
                                      className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-xs text-slate-700 transition hover:bg-slate-200"
                                    >
                                      <Paperclip className="h-3.5 w-3.5" />
                                      <span className="max-w-[220px] truncate">{file.name}</span>
                                    </button>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}