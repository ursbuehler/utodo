import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  Plus,
  Search,
  Settings,
  Square,
  Trash2,
  TriangleAlert,
  X,
  CalendarDays,
  ArrowUpDown,
} from "lucide-react";
import { createClient } from "@supabase/supabase-js";

const STORAGE_KEY = "pendenzen-app-v6";
const SYNC_KEY = "pendenzen-sync-id";
const CATEGORY_KEY = "pendenzen-categories-v1";
const VIEW_PREFS_KEY = "pendenzen-view-prefs-v1";

const DEFAULT_CATEGORIES = ["Allgemein", "Arbeit", "Privat", "Projekt", "Einkauf"];
const DEFAULT_VIEW_PREFS = {
  webDefault: "kompakt",
  mobileDefault: "kompakt",
};

function createTaskId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();

  const randomHex = () => Math.floor(Math.random() * 16).toString(16);
  let uuid = "";
  const template = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx";

  for (const char of template) {
    if (char === "x") {
      uuid += randomHex();
    } else if (char === "y") {
      const r = Math.floor(Math.random() * 16);
      uuid += ((r & 0x3) | 0x8).toString(16);
    } else {
      uuid += char;
    }
  }

  return uuid;
}

function detectMobile() {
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

function formatDate(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("de-CH", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

function isOverdue(value) {
  if (!value) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d < today;
}

function getStatusLabel(status) {
  if (status === "inBearbeitung") return "In Bearbeitung";
  if (status === "abgeschlossen") return "Abgeschlossen";
  return "Offen";
}

function normalizeTasks(tasks) {
  return (tasks || []).map((task) => ({
    ...task,
    status: task.status || (task.done ? "abgeschlossen" : "offen"),
    dueDate: task.dueDate ?? task.due_date ?? "",
    createdAt: task.createdAt ?? task.created_at ?? new Date().toISOString(),
  }));
}

function compareTasks(a, b, sortMode) {
  const statusOrder = {
    offen: 0,
    inBearbeitung: 1,
    abgeschlossen: 2,
  };

  if (statusOrder[a.status] !== statusOrder[b.status]) {
    return statusOrder[a.status] - statusOrder[b.status];
  }

  if (sortMode === "alphabet") {
    return a.title.localeCompare(b.title, "de-CH", { sensitivity: "base" });
  }

  if (sortMode === "datum") {
    if (a.dueDate && b.dueDate) {
      return a.dueDate.localeCompare(b.dueDate); // ältestes Datum zuerst
    }
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;
    return b.createdAt.localeCompare(a.createdAt);
  }

  return b.createdAt.localeCompare(a.createdAt);
}

function SyncIndicator({ syncStatus, syncMessage, isCloudEnabled }) {
  if (syncStatus === "ok") {
    return (
      <span className="inline-flex items-center gap-2 text-green-700">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-green-100">
          <Check className="h-4 w-4" strokeWidth={2.6} />
        </span>
        <span>Synchronisation aktiv.</span>
      </span>
    );
  }

  if (syncStatus === "error") {
    return (
      <span className="inline-flex items-center gap-2 text-red-700">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-red-100">
          <TriangleAlert className="h-4 w-4" />
        </span>
        <span>{syncMessage || "Synchronisation fehlerhaft."}</span>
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
    <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center text-orange-500">
      <CalendarDays className="h-4 w-4" strokeWidth={2.2} />
      <span className="absolute -right-0.5 -top-1 text-[10px] font-bold leading-none text-orange-600">
        !
      </span>
    </span>
  );
}

export default function PendenzenApp() {
  const [tasks, setTasks] = useState([]);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Allgemein");
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);
  const [newCategory, setNewCategory] = useState("");
  const [dueDate, setDueDate] = useState("");

  const [filter, setFilter] = useState("aktiv");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("alle");
  const [dateFilterMode, setDateFilterMode] = useState("alle");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [dueUntil, setDueUntil] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [sortMode, setSortMode] = useState("erfasst");

  const [syncId, setSyncId] = useState("");
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [isSyncConnected, setIsSyncConnected] = useState(false);
  const [syncStatus, setSyncStatus] = useState("idle");

  const [editingId, setEditingId] = useState("");
  const [editingTitle, setEditingTitle] = useState("");
  const [editingCategory, setEditingCategory] = useState("Allgemein");
  const [editingDueDate, setEditingDueDate] = useState("");

  const [expandedTaskIds, setExpandedTaskIds] = useState([]);
  const [isMobile, setIsMobile] = useState(detectMobile());
  const [viewPrefs, setViewPrefs] = useState(DEFAULT_VIEW_PREFS);
  const [viewMode, setViewMode] = useState("kompakt");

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
        const parsed = JSON.parse(savedCategories);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCategories(parsed);
          setCategory(parsed[0]);
          setEditingCategory(parsed[0]);
        }
      } catch {
        setCategories(DEFAULT_CATEGORIES);
      }
    }

    const savedViewPrefs = localStorage.getItem(VIEW_PREFS_KEY);
    if (savedViewPrefs) {
      try {
        const parsed = JSON.parse(savedViewPrefs);
        const merged = { ...DEFAULT_VIEW_PREFS, ...parsed };
        setViewPrefs(merged);
      } catch {
        setViewPrefs(DEFAULT_VIEW_PREFS);
      }
    }

    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        setTasks(normalizeTasks(JSON.parse(saved)));
      } catch {
        setTasks([]);
      }
    }
  }, []);

  useEffect(() => {
    const defaultMode = isMobile ? viewPrefs.mobileDefault : viewPrefs.webDefault;
    setViewMode(defaultMode);
  }, [isMobile, viewPrefs]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  }, [tasks]);

  useEffect(() => {
    localStorage.setItem(CATEGORY_KEY, JSON.stringify(categories));
    if (!categories.includes(category)) {
      setCategory(categories[0] || "Allgemein");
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
        await loadCloudTasks(syncId, { silent: true });
        setIsSyncConnected(true);
        setSyncStatus("ok");
        setSyncMessage("Synchronisation aktiv.");
      } catch {
        setIsSyncConnected(false);
        setSyncStatus("error");
      }
    }

    autoConnect();
  }, [syncId]);

  async function loadCloudTasks(currentSyncId, options = {}) {
    if (!supabase || !currentSyncId.trim()) return;

    if (!options.silent) {
      setIsLoading(true);
      setSyncMessage("");
      setSyncStatus("loading");
    }

    const { data, error } = await supabase
      .from("tasks")
      .select("id, sync_id, title, category, due_date, status, created_at")
      .eq("sync_id", currentSyncId.trim())
      .order("created_at", { ascending: false });

    if (!options.silent) {
      setIsLoading(false);
    }

    if (error) {
      if (!options.silent) {
        setSyncMessage(`Synchronisation konnte nicht geladen werden: ${error.message}`);
      }
      setSyncStatus("error");
      setIsSyncConnected(false);
      return;
    }

    setTasks(normalizeTasks(data));
    setSyncStatus("ok");
    setIsSyncConnected(true);

    if (!options.silent) {
      setSyncMessage("Synchronisation aktiv.");
    }
  }

  async function connectSync() {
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
      setSyncMessage("Cloud-Sync ist vorbereitet, aber Supabase ist noch nicht konfiguriert.");
      return;
    }

    await loadCloudTasks(cleanSyncId);
  }

  async function saveTaskToCloud(task) {
    if (!supabase || !syncId.trim()) return false;

    const { error } = await supabase.from("tasks").upsert({
      id: task.id,
      sync_id: syncId.trim(),
      title: task.title,
      category: task.category,
      due_date: task.dueDate || null,
      status: task.status,
      created_at: task.createdAt,
    });

    if (error) {
      console.error("SUPABASE SAVE ERROR:", error);
      setSyncStatus("error");
      setSyncMessage(`Speichern in der Cloud fehlgeschlagen: ${error.message}`);
      return false;
    }

    setSyncStatus("ok");
    return true;
  }

  async function deleteTaskFromCloud(id) {
    if (!supabase || !syncId.trim()) return false;

    const { error } = await supabase
      .from("tasks")
      .delete()
      .eq("id", id)
      .eq("sync_id", syncId.trim());

    if (error) {
      console.error("SUPABASE DELETE ERROR:", error);
      setSyncStatus("error");
      setSyncMessage(`Löschen in der Cloud fehlgeschlagen: ${error.message}`);
      return false;
    }

    setSyncStatus("ok");
    return true;
  }

  async function addTask(e) {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    const newTask = {
      id: createTaskId(),
      title: cleanTitle,
      category,
      dueDate,
      status: "offen",
      createdAt: new Date().toISOString(),
    };

    setTasks((prev) => [newTask, ...prev]);

    const ok = await saveTaskToCloud(newTask);
    if (!ok) {
      setTasks((prev) => prev.filter((task) => task.id !== newTask.id));
      return;
    }

    await loadCloudTasks(syncId, { silent: true });

    setTitle("");
    setCategory(categories[0] || "Allgemein");
    setDueDate("");
  }

  async function cycleTaskStatus(id) {
    const existingTask = tasks.find((entry) => entry.id === id);
    if (!existingTask) return;

    const nextStatus =
      existingTask.status === "offen"
        ? "inBearbeitung"
        : existingTask.status === "inBearbeitung"
          ? "abgeschlossen"
          : "offen";

    const updatedTask = { ...existingTask, status: nextStatus };

    setTasks((prev) =>
      prev.map((entry) => (entry.id === id ? updatedTask : entry))
    );

    const ok = await saveTaskToCloud(updatedTask);
    if (!ok) {
      setTasks((prev) =>
        prev.map((entry) => (entry.id === id ? existingTask : entry))
      );
      return;
    }

    await loadCloudTasks(syncId, { silent: true });
  }

  async function deleteTask(id) {
    const previousTasks = tasks;
    setTasks((prev) => prev.filter((task) => task.id !== id));

    const ok = await deleteTaskFromCloud(id);
    if (!ok) {
      setTasks(previousTasks);
      return;
    }

    await loadCloudTasks(syncId, { silent: true });
  }

  function startEditing(task) {
    setEditingId(task.id);
    setEditingTitle(task.title);
    setEditingCategory(task.category || categories[0] || "Allgemein");
    setEditingDueDate(task.dueDate || "");
    setExpandedTaskIds((prev) => (prev.includes(task.id) ? prev : [...prev, task.id]));
  }

  function cancelEditing() {
    setEditingId("");
    setEditingTitle("");
    setEditingCategory(categories[0] || "Allgemein");
    setEditingDueDate("");
  }

  function addCategory() {
    const cleanCategory = newCategory.trim();
    if (!cleanCategory) return;
    if (categories.includes(cleanCategory)) {
      setNewCategory("");
      return;
    }
    setCategories((prev) => [...prev, cleanCategory]);
    setCategory(cleanCategory);
    setNewCategory("");
  }

  function removeCategory(categoryToRemove) {
    if (categories.length === 1) return;
    const fallbackCategory =
      categories.find((entry) => entry !== categoryToRemove) || "Allgemein";

    setCategories((prev) => prev.filter((entry) => entry !== categoryToRemove));
    setTasks((prev) =>
      prev.map((task) =>
        task.category === categoryToRemove
          ? { ...task, category: fallbackCategory }
          : task
      )
    );
  }

  async function saveEditedTask(id) {
    const cleanTitle = editingTitle.trim();
    if (!cleanTitle) return;

    const existingTask = tasks.find((task) => task.id === id);
    if (!existingTask) return;

    const updatedTask = {
      ...existingTask,
      title: cleanTitle,
      category: editingCategory || categories[0] || "Allgemein",
      dueDate: editingDueDate || "",
    };

    setTasks((prev) => prev.map((task) => (task.id === id ? updatedTask : task)));

    const ok = await saveTaskToCloud(updatedTask);
    if (!ok) {
      setTasks((prev) => prev.map((task) => (task.id === id ? existingTask : task)));
      return;
    }

    setEditingId("");
    setEditingTitle("");
    setEditingCategory(categories[0] || "Allgemein");
    setEditingDueDate("");
    await loadCloudTasks(syncId, { silent: true });
  }

  useEffect(() => {
    if (!isSyncConnected || !supabase || !syncId.trim()) return;

    const intervalId = window.setInterval(() => {
      loadCloudTasks(syncId, { silent: true });
    }, 8000);

    return () => window.clearInterval(intervalId);
  }, [isSyncConnected, syncId]);

  function toggleTaskExpanded(id) {
    setExpandedTaskIds((prev) =>
      prev.includes(id) ? prev.filter((entry) => entry !== id) : [...prev, id]
    );
  }

  function isTaskExpanded(id) {
    return viewMode === "erweitert" || expandedTaskIds.includes(id);
  }

  const filteredTasks = useMemo(() => {
    const searchLower = search.toLowerCase();

    return [...tasks]
      .filter((task) => {
        if (filter === "aktiv") return task.status !== "abgeschlossen";
        if (filter === "offen") return task.status === "offen";
        if (filter === "inBearbeitung") return task.status === "inBearbeitung";
        if (filter === "abgeschlossen") return task.status === "abgeschlossen";
        return true;
      })
      .filter((task) => {
        if (categoryFilter === "alle") return true;
        return task.category === categoryFilter;
      })
      .filter((task) => {
        if (
          !task.title.toLowerCase().includes(searchLower) &&
          !task.category.toLowerCase().includes(searchLower)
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
          if (!monthFilter) return true;
          return task.dueDate.startsWith(monthFilter);
        }

        if (dateFilterMode === "until") {
          if (!dueUntil) return true;
          return task.dueDate <= dueUntil;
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

  const openCount = tasks.filter((task) => task.status === "offen").length;
  const inProgressCount = tasks.filter((task) => task.status === "inBearbeitung").length;
  const doneCount = tasks.filter((task) => task.status === "abgeschlossen").length;

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <div className="grid gap-6 lg:grid-cols-[330px_minmax(0,1fr)]">
          <section className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-slate-200 lg:sticky lg:top-6 lg:h-fit">
            <div className="mb-5">
              <div className="inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
                Browser-App für PC & iPhone
              </div>
              <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">
                Pendenzenliste
              </h1>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Eine Pendenz hat drei Zustände: offen, in Bearbeitung und abgeschlossen.
              </p>
            </div>

            <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-medium">Status</div>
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
                  onClick={() => setIsSettingsOpen((prev) => !prev)}
                  className="rounded-2xl border border-slate-200 bg-white p-3 text-slate-700 transition hover:bg-slate-100"
                  aria-label="Einstellungen öffnen"
                >
                  <Settings className="h-5 w-5" />
                </button>
              </div>

              {isSettingsOpen ? (
                <div className="mt-4 space-y-4 border-t border-slate-200 pt-4">
                  <div>
                    <h2 className="text-sm font-semibold">Einstellungen</h2>
                    <p className="mt-1 text-xs text-slate-600">
                      Hier verwaltest du die Synchronisation, Kategorien und Standardansichten.
                    </p>
                  </div>

                  <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                    <div>
                      <label className="mb-1 block text-sm font-medium">Synchronisationsschlüssel</label>
                      <input
                        value={syncId}
                        onChange={(e) => setSyncId(e.target.value)}
                        placeholder="z. B. urs-pendenzen"
                        className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={connectSync}
                        className="w-full rounded-2xl bg-slate-900 px-4 py-3 text-sm font-medium text-white transition hover:opacity-95"
                      >
                        {isLoading ? "Lädt ..." : "Synchronisation verbinden"}
                      </button>
                      <button
                        type="button"
                        onClick={() => loadCloudTasks(syncId)}
                        className="w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-medium text-slate-800 transition hover:bg-slate-200"
                      >
                        Jetzt synchronisieren
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                    <div>
                      <h3 className="text-sm font-semibold">Standardansicht</h3>
                      <p className="mt-1 text-xs text-slate-600">
                        Lege getrennt fest, welche Darstellung standardmässig im Webbrowser und auf dem iPhone verwendet wird.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-sm font-medium">Webbrowser</label>
                        <select
                          value={viewPrefs.webDefault}
                          onChange={(e) =>
                            setViewPrefs((prev) => ({ ...prev, webDefault: e.target.value }))
                          }
                          className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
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
                            setViewPrefs((prev) => ({ ...prev, mobileDefault: e.target.value }))
                          }
                          className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
                        >
                          <option value="kompakt">Kompakt</option>
                          <option value="erweitert">Erweitert</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                    <div>
                      <h3 className="text-sm font-semibold">Kategorien</h3>
                      <p className="mt-1 text-xs text-slate-600">
                        Definiere hier frei, welche Kategorien du in der App verwenden willst.
                      </p>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value)}
                        placeholder="Neue Kategorie"
                        className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
                      />
                      <button
                        type="button"
                        onClick={addCategory}
                        className="rounded-2xl bg-slate-900 px-4 py-3 text-sm font-medium text-white transition hover:opacity-95"
                      >
                        Hinzufügen
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {categories.map((entry) => (
                        <span
                          key={entry}
                          className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-2 text-xs text-slate-700"
                        >
                          {entry}
                          {categories.length > 1 ? (
                            <button
                              type="button"
                              onClick={() => removeCategory(entry)}
                              className="rounded-full text-slate-500 transition hover:text-slate-900"
                              aria-label={`${entry} löschen`}
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex min-h-[112px] flex-col justify-between rounded-3xl bg-slate-100 p-5">
                <div className="text-sm font-medium text-slate-500">Offen</div>
                <div className="mt-3 text-4xl font-semibold leading-none">{openCount}</div>
              </div>
              <div className="flex min-h-[112px] flex-col justify-between rounded-3xl bg-slate-100 p-5">
                <div className="text-sm font-medium text-slate-500">In Bearbeitung</div>
                <div className="mt-3 text-4xl font-semibold leading-none">{inProgressCount}</div>
              </div>
              <div className="flex min-h-[112px] flex-col justify-between rounded-3xl bg-slate-100 p-5">
                <div className="text-sm font-medium text-slate-500">Abgeschlossen</div>
                <div className="mt-3 text-4xl font-semibold leading-none">{doneCount}</div>
              </div>
            </div>

            <form onSubmit={addTask} className="space-y-3">
              <div>
                <label className="mb-1 block text-sm font-medium">Neue Pendenz</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="z. B. Offerte prüfen"
                  className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none ring-0 transition focus:border-slate-400"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium">Kategorie</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
                  >
                    {categories.map((entry) => (
                      <option key={entry}>{entry}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium">Fällig am</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-base font-medium text-white shadow-sm transition hover:opacity-95"
              >
                <Plus className="h-5 w-5" />
                Pendenz hinzufügen
              </button>
            </form>
          </section>

          <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <div className="border-b border-slate-100 pb-4">
              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Suchen"
                  className="w-full rounded-2xl border border-slate-300 py-3 pl-10 pr-4 text-base outline-none transition focus:border-slate-400"
                />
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
                      onClick={() => setFilter(value)}
                      className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                        filter === value
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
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
                      onChange={(e) => setSortMode(e.target.value)}
                      className="rounded-2xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-slate-400"
                    >
                      <option value="erfasst">Nach Erfassung</option>
                      <option value="datum">Nach Datum</option>
                      <option value="alphabet">Nach Alphabet</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_1.2fr]">
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Kategorie</div>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
                  >
                    <option value="alle">Alle Kategorien</option>
                    {categories.map((entry) => (
                      <option key={entry} value={entry}>
                        {entry}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Datum</div>
                  <div className="grid gap-2">
                    <select
                      value={dateFilterMode}
                      onChange={(e) => setDateFilterMode(e.target.value)}
                      className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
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
                          className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
                        />
                        <input
                          type="date"
                          value={dateTo}
                          onChange={(e) => setDateTo(e.target.value)}
                          className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
                        />
                      </div>
                    ) : null}

                    {dateFilterMode === "month" ? (
                      <input
                        type="month"
                        value={monthFilter}
                        onChange={(e) => setMonthFilter(e.target.value)}
                        className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
                      />
                    ) : null}

                    {dateFilterMode === "until" ? (
                      <input
                        type="date"
                        value={dueUntil}
                        onChange={(e) => setDueUntil(e.target.value)}
                        className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
                      />
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {filteredTasks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-500">
                  Noch keine passenden Pendenzen vorhanden.
                </div>
              ) : (
                filteredTasks.map((task) => {
                  const expanded = isTaskExpanded(task.id);
                  const overdue = task.status !== "abgeschlossen" && isOverdue(task.dueDate);

                  return (
                    <article
                      key={task.id}
                      className="rounded-2xl border border-slate-200 p-4 transition hover:bg-slate-50"
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => cycleTaskStatus(task.id)}
                          className="mt-0.5 rounded-lg p-1 text-slate-700 transition hover:bg-slate-100"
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
                                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none transition focus:border-slate-400"
                              />
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <select
                                  value={editingCategory}
                                  onChange={(e) => setEditingCategory(e.target.value)}
                                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none transition focus:border-slate-400"
                                >
                                  {categories.map((entry) => (
                                    <option key={entry}>{entry}</option>
                                  ))}
                                </select>
                                <input
                                  type="date"
                                  value={editingDueDate}
                                  onChange={(e) => setEditingDueDate(e.target.value)}
                                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none transition focus:border-slate-400"
                                />
                              </div>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => saveEditedTask(task.id)}
                                  className="rounded-xl bg-slate-900 px-3 py-2 text-sm font-medium text-white"
                                >
                                  Speichern
                                </button>
                                <button
                                  type="button"
                                  onClick={cancelEditing}
                                  className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700"
                                >
                                  Abbrechen
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex flex-1 items-center gap-2">
                                <h2
                                  className={`min-w-0 text-base font-medium ${
                                    task.status === "abgeschlossen"
                                      ? "text-slate-400 line-through"
                                      : "text-slate-900"
                                  }`}
                                >
                                  {task.title}
                                </h2>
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

                          {(expanded || editingId === task.id) && editingId !== task.id ? (
                            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                                <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">
                                  {task.category}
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
                                  className="rounded-full px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                                >
                                  Bearbeiten
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteTask(task.id)}
                                  className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                                  aria-label="Pendenz löschen"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                          ) : null}

                          {viewMode === "erweitert" && editingId !== task.id ? (
                            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                                <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-600">
                                  {task.category}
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
                                  className="rounded-full px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                                >
                                  Bearbeiten
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteTask(task.id)}
                                  className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                                  aria-label="Pendenz löschen"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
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