import { useEffect, useMemo, useState } from "react";
import { Check, Cloud, CloudOff, Plus, Search, Square, Trash2 } from "lucide-react";
import { createClient } from "@supabase/supabase-js";

const STORAGE_KEY = "pendenzen-app-v3";
const SYNC_KEY = "pendenzen-sync-id";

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

export default function PendenzenApp() {
  const [tasks, setTasks] = useState([]);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Allgemein");
  const [dueDate, setDueDate] = useState("");
  const [filter, setFilter] = useState("aktiv");
  const [search, setSearch] = useState("");
  const [syncId, setSyncId] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [isSyncConnected, setIsSyncConnected] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [editingTitle, setEditingTitle] = useState("");

  useEffect(() => {
    const savedSyncId = localStorage.getItem(SYNC_KEY) || "";
    setSyncId(savedSyncId);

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
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  }, [tasks]);

  async function loadCloudTasks(currentSyncId, options = {}) {
    if (!supabase || !currentSyncId.trim()) return;

    if (!options.silent) {
      setIsLoading(true);
      setSyncMessage("");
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
      return;
    }

    setTasks(normalizeTasks(data));

    if (!options.silent) {
      setSyncMessage("Synchronisation aktiv.");
    }
  }

  async function connectSync() {
    const cleanSyncId = syncId.trim();
    localStorage.setItem(SYNC_KEY, cleanSyncId);

    if (!cleanSyncId) {
      setIsSyncConnected(false);
      setSyncMessage("Bitte einen Synchronisations-Code eingeben.");
      return;
    }

    if (!supabase) {
      setIsSyncConnected(false);
      setSyncMessage("Cloud-Sync ist vorbereitet, aber Supabase ist noch nicht konfiguriert.");
      return;
    }

    await loadCloudTasks(cleanSyncId);
    setIsSyncConnected(true);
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
      setSyncMessage(`Speichern in der Cloud fehlgeschlagen: ${error.message}`);
      return false;
    }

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
      setSyncMessage(`Löschen in der Cloud fehlgeschlagen: ${error.message}`);
      return false;
    }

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
    setCategory("Allgemein");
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
  }

  function cancelEditing() {
    setEditingId("");
    setEditingTitle("");
  }

  async function saveEditedTask(id) {
    const cleanTitle = editingTitle.trim();
    if (!cleanTitle) return;

    const existingTask = tasks.find((task) => task.id === id);
    if (!existingTask) return;

    const updatedTask = { ...existingTask, title: cleanTitle };
    setTasks((prev) => prev.map((task) => (task.id === id ? updatedTask : task)));

    const ok = await saveTaskToCloud(updatedTask);
    if (!ok) {
      setTasks((prev) => prev.map((task) => (task.id === id ? existingTask : task)));
      return;
    }

    setEditingId("");
    setEditingTitle("");
    await loadCloudTasks(syncId, { silent: true });
  }

  useEffect(() => {
    if (!isSyncConnected || !supabase || !syncId.trim()) return;

    const intervalId = window.setInterval(() => {
      loadCloudTasks(syncId, { silent: true });
    }, 8000);

    return () => window.clearInterval(intervalId);
  }, [isSyncConnected, syncId]);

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
        return (
          task.title.toLowerCase().includes(searchLower) ||
          task.category.toLowerCase().includes(searchLower)
        );
      })
      .sort((a, b) => {
        const order = { offen: 0, inBearbeitung: 1, abgeschlossen: 2 };
        if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
        if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.dueDate) return -1;
        if (b.dueDate) return 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [tasks, filter, search]);

  const activeCount = tasks.filter((task) => task.status !== "abgeschlossen").length;
  const doneCount = tasks.filter((task) => task.status === "abgeschlossen").length;

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-8 lg:px-8">
        <div className="grid gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
          <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 lg:sticky lg:top-6 lg:h-fit">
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
              <div className="flex items-center gap-2 text-sm font-medium">
                {isCloudEnabled ? <Cloud className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />}
                Synchronisation
              </div>
              <p className="mt-2 text-xs leading-5 text-slate-600">
                Mit demselben Synchronisations-Code kannst du dieselbe Liste auf PC und iPhone verwenden.
              </p>
              <input
                value={syncId}
                onChange={(e) => setSyncId(e.target.value)}
                placeholder="z. B. urs-pendenzen"
                className="mt-3 w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base outline-none transition focus:border-slate-400"
              />
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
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
              {syncMessage ? (
                <p className="mt-2 text-xs text-slate-500">{syncMessage}</p>
              ) : null}
            </div>

            <div className="mb-5 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-slate-100 p-4">
                <div className="text-xs text-slate-500">Aktiv</div>
                <div className="mt-1 text-2xl font-semibold">{activeCount}</div>
              </div>
              <div className="rounded-2xl bg-slate-100 p-4">
                <div className="text-xs text-slate-500">Abgeschlossen</div>
                <div className="mt-1 text-2xl font-semibold">{doneCount}</div>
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
                    <option>Allgemein</option>
                    <option>Arbeit</option>
                    <option>Privat</option>
                    <option>Projekt</option>
                    <option>Einkauf</option>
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
            <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Suchen"
                  className="w-full rounded-2xl border border-slate-300 py-3 pl-10 pr-4 text-base outline-none transition focus:border-slate-400"
                />
              </div>

              <div className="flex flex-wrap gap-2">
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
            </div>

            <div className="mt-4 space-y-3">
              {filteredTasks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-500">
                  Noch keine passenden Pendenzen vorhanden.
                </div>
              ) : (
                filteredTasks.map((task) => (
                  <article
                    key={task.id}
                    className="flex items-start gap-3 rounded-2xl border border-slate-200 p-4 transition hover:bg-slate-50"
                  >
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
                        <div className="flex h-5 w-5 items-center justify-center rounded-sm border border-green-600 bg-white text-green-600">
                          <Check className="h-4 w-4" />
                        </div>
                      ) : (
                        <div className="flex h-5 w-5 items-center justify-center rounded-sm border border-red-600 bg-red-600 text-white">
                          <Check className="h-4 w-4" />
                        </div>
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex-1">
                          {editingId === task.id ? (
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                              <input
                                value={editingTitle}
                                onChange={(e) => setEditingTitle(e.target.value)}
                                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none transition focus:border-slate-400"
                              />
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
                            <h2
                              className={`text-base font-medium ${
                                task.status === "abgeschlossen"
                                  ? "text-slate-400 line-through"
                                  : "text-slate-900"
                              }`}
                            >
                              {task.title}
                            </h2>
                          )}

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
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}