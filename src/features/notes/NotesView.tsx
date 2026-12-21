import {
  BookOpenCheck,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  FolderHeart,
  FolderPlus,
  Inbox,
  Lightbulb,
  ListTodo,
  LoaderCircle,
  Mic,
  Music2,
  PanelsTopLeft,
  Pin,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  SquarePen,
  X
} from "lucide-react";
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LessonSlot, WeekMode } from "../../types";
import { HeroPicture, heroVariantFromSrc } from "../../components/HeroPicture";
import { FolderSheet } from "./FolderSheet";
import "./notes.css";
import { deadlineForCalendarDate } from "./noteDeadline";
import { NoteCard, notePreviewHtml } from "./NoteCard";
import { loadDraftsWithStatus, readDraftsSnapshot, type NotesLoadStatus } from "./noteStorage";
import type { NoteDropPlacement } from "./noteOrdering";
import type { LessonNoteContext, NoteClassification, NoteComposerRequest, NoteDocumentInput, NoteDraft, NoteFolder, SmartNote } from "./noteTypes";

let noteComposerModule: Promise<typeof import("./NoteComposer")> | undefined;
let calendarModule: Promise<typeof import("./SmartCalendarSheet")> | undefined;

function loadNoteComposer() {
  noteComposerModule ??= import("./NoteComposer");
  return noteComposerModule;
}

function loadSmartCalendar() {
  calendarModule ??= import("./SmartCalendarSheet");
  return calendarModule;
}

function preloadNoteComposer() {
  void loadNoteComposer().catch(() => undefined);
}

function preloadSmartCalendar() {
  void loadSmartCalendar().catch(() => undefined);
}

const LazyNoteComposer = lazy(async () => ({ default: (await loadNoteComposer()).NoteComposer }));
const LazySmartCalendarSheet = lazy(async () => ({ default: (await loadSmartCalendar()).SmartCalendarSheet }));

function SheetModuleFallback({ label }: { label: string }) {
  const layer = (
    <div className="sheet-layer sheet-module-layer" aria-live="polite">
      <div className="sheet-module-loading"><LoaderCircle className="spin" size={22} /><span>{label}</span></div>
    </div>
  );
  const portalHost = document.querySelector(".phone-frame");
  return portalHost ? createPortal(layer, portalHost) : layer;
}

interface NotesViewProps {
  visualSrc: string;
  notes: SmartNote[];
  folders: NoteFolder[];
  lessons: LessonSlot[];
  ready: boolean;
  storageStatus: NotesLoadStatus;
  weekMode: WeekMode;
  calendarRequestToken: number;
  composerRequest?: NoteComposerRequest | null;
  classifyDraft: (text: string) => NoteClassification;
  onCreate: (input: NoteDocumentInput) => Promise<SmartNote>;
  onCreateFolder: (name: string) => Promise<NoteFolder | null>;
  onDelete: (noteId: string) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onReorder: (sourceId: string, targetId: string, placement: NoteDropPlacement) => void;
  onToggle: (noteId: string) => void;
  onTogglePinned: (noteId: string) => void;
  onUpdate: (noteId: string, input: NoteDocumentInput) => Promise<SmartNote | undefined>;
  onCalendarRequestHandled: () => void;
  onComposerRequestHandled: () => void;
  onOpenSettings: () => void;
  onRetryStorage: () => Promise<void>;
  /** Блокирует ?compose=1, пока нет выбранной группы (избегаем двух dialog). */
  urlComposeAllowed?: boolean;
}

interface SmartFilter {
  id: string;
  label: string;
  space?: string;
  color?: string;
  icon: typeof Inbox;
  matches?: (note: SmartNote) => boolean;
}

interface NoteReorderState {
  sourceId: string;
  targetId?: string;
  placement?: NoteDropPlacement;
  moved: boolean;
}

function iconForSpace(space: string) {
  const value = space.toLocaleLowerCase("ru-RU");
  if (value.includes("учёб") || value.includes("учеб")) return BookOpenCheck;
  if (value.includes("работ")) return BriefcaseBusiness;
  if (value.includes("танц")) return Music2;
  if (value.includes("радио")) return Radio;
  if (value.includes("проект")) return PanelsTopLeft;
  if (value.includes("дел")) return ListTodo;
  if (value.includes("хот")) return FolderHeart;
  if (value.includes("иде")) return Lightbulb;
  return Sparkles;
}

const WIDE_NOTE_WORKSPACE_QUERY = "(min-width: 1280px) and (min-height: 600px)";
const NOTES_LIST_RENDER_CHUNK = 48;

function scheduleIdleWork(callback: () => void) {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(callback, { timeout: 1200 });
    return () => cancelIdleCallback(id);
  }
  const id = window.setTimeout(callback, 32);
  return () => window.clearTimeout(id);
}

export function NotesView({
  visualSrc,
  notes,
  folders,
  lessons = [],
  ready,
  storageStatus,
  weekMode = "all",
  calendarRequestToken,
  composerRequest,
  classifyDraft,
  onCreate,
  onCreateFolder,
  onDelete,
  onDeleteFolder,
  onReorder,
  onToggle,
  onTogglePinned,
  onUpdate,
  onCalendarRequestHandled,
  onComposerRequestHandled,
  onOpenSettings,
  onRetryStorage,
  urlComposeAllowed = true
}: NotesViewProps) {
  const [wideDesktop, setWideDesktop] = useState(() => window.matchMedia(WIDE_NOTE_WORKSPACE_QUERY).matches);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState("all");
  const [query, setQuery] = useState("");
  const composeFromUrl = () =>
    urlComposeAllowed && new URLSearchParams(window.location.search).get("compose") === "1";
  const [composerOpen, setComposerOpen] = useState(() => composeFromUrl() && ready);
  const [folderSheetOpen, setFolderSheetOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<SmartNote | null>(null);
  const [restoringDraft, setRestoringDraft] = useState<NoteDraft | null>(null);
  const [drafts, setDrafts] = useState<NoteDraft[]>(() => readDraftsSnapshot());
  const [voiceStartToken, setVoiceStartToken] = useState(0);
  const [composerSeed, setComposerSeed] = useState("");
  const [composerDueAt, setComposerDueAt] = useState<string | undefined>(undefined);
  const [composerLessonContext, setComposerLessonContext] = useState<LessonNoteContext | undefined>(undefined);
  const [revealedNoteId, setRevealedNoteId] = useState<string | null>(null);
  const [reorderState, setReorderState] = useState<NoteReorderState | null>(null);
  const [reorderAnnouncement, setReorderAnnouncement] = useState("");
  const [listRenderLimit, setListRenderLimit] = useState(NOTES_LIST_RENDER_CHUNK);
  const deferredQuery = useDeferredValue(query);
  const voiceRequestIdRef = useRef(0);
  const reorderStateRef = useRef<NoteReorderState | null>(null);
  const reorderOriginRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const media = window.matchMedia(WIDE_NOTE_WORKSPACE_QUERY);
    const update = (event: MediaQueryListEvent) => setWideDesktop(event.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (ready && composeFromUrl()) setComposerOpen(true);
  }, [ready, urlComposeAllowed]);

  useEffect(() => {
    let active = true;
    void loadDraftsWithStatus().then(({ drafts: stored }) => {
      if (active) setDrafts((current) => current.length === stored.length && current.every((draft, index) => (
        draft.id === stored[index]?.id
        && draft.updatedAt === stored[index]?.updatedAt
        && draft.text === stored[index]?.text
        && draft.contentHtml === stored[index]?.contentHtml
      )) ? current : stored);
    });
    return () => { active = false; };
  }, []);

  const filters = useMemo<SmartFilter[]>(() => {
    const folderFilters = folders.map((folder) => ({
      id: `folder:${folder.id}`,
      label: folder.name,
      space: folder.name,
      color: folder.color,
      icon: iconForSpace(folder.name)
    }));
    const reserved = new Set(folders.map((folder) => folder.name.toLocaleLowerCase("ru-RU")));
    const dynamic = [...new Set(notes.map((note) => note.space))]
      .filter((space) => !reserved.has(space.toLocaleLowerCase("ru-RU")))
      .sort((a, b) => a.localeCompare(b, "ru"))
      .map((space) => ({ id: `space:${space}`, label: space, space, icon: iconForSpace(space) }));
    return [{ id: "all", label: "Все", icon: Inbox }, ...folderFilters, ...dynamic];
  }, [folders, notes]);

  const todayDateKey = new Date().toDateString();
  const { openCount, studyCount, todayCount, deadlineCount } = useMemo(() => {
    let open = 0;
    let study = 0;
    let today = 0;
    let deadlines = 0;
    for (const note of notes) {
      if (note.status !== "open") continue;
      open += 1;
      if (note.space === "Учёба" || note.kind === "homework") study += 1;
      if (note.dueAt) {
        deadlines += 1;
        if (new Date(note.dueAt).toDateString() === todayDateKey) today += 1;
      }
    }
    return { openCount: open, studyCount: study, todayCount: today, deadlineCount: deadlines };
  }, [notes, todayDateKey]);
  const showNoteControls = ready && notes.length > 0;
  const summaryFilters = useMemo<SmartFilter[]>(() => [
    { id: "smart:open", label: "Открытые", icon: ListTodo, matches: (note) => note.status === "open" },
    { id: "smart:study", label: "Учёба", icon: BookOpenCheck, matches: (note) => note.status === "open" && (note.space === "Учёба" || note.kind === "homework") },
    { id: "smart:today", label: "Сегодня", icon: CheckCircle2, matches: (note) => note.status === "open" && Boolean(note.dueAt) && new Date(note.dueAt!).toDateString() === todayDateKey }
  ], [todayDateKey]);
  const selectedFilter = [...summaryFilters, ...filters].find((filter) => filter.id === activeFilter) ?? filters[0];
  const visibleNotes = useMemo(() => {
    const normalizedQuery = deferredQuery.trim().toLocaleLowerCase("ru-RU");
    return notes.filter((note) => {
      if (selectedFilter.matches && !selectedFilter.matches(note)) return false;
      if (selectedFilter.space && note.space !== selectedFilter.space) return false;
      if (!normalizedQuery) return true;
      return `${note.title} ${note.text} ${note.space} ${note.topic ?? ""} ${note.subjectLabel ?? ""}`.toLocaleLowerCase("ru-RU").includes(normalizedQuery);
    });
  }, [deferredQuery, notes, selectedFilter]);
  const renderedNotes = useMemo(
    () => visibleNotes.slice(0, listRenderLimit),
    [listRenderLimit, visibleNotes]
  );

  useEffect(() => {
    setListRenderLimit(NOTES_LIST_RENDER_CHUNK);
  }, [activeFilter, deferredQuery, notes.length]);

  useEffect(() => {
    if (renderedNotes.length >= visibleNotes.length) return;
    return scheduleIdleWork(() => {
      setListRenderLimit((limit) => Math.min(visibleNotes.length, limit + NOTES_LIST_RENDER_CHUNK));
    });
  }, [renderedNotes.length, visibleNotes.length]);
  const selectedPreviewNote = wideDesktop
    ? visibleNotes.find((note) => note.id === selectedNoteId) ?? visibleNotes[0] ?? null
    : null;

  const calendarDate = new Date();
  const calendarDay = calendarDate.getDate();
  const calendarMonth = new Intl.DateTimeFormat("ru-RU", { month: "short" }).format(calendarDate).replace(".", "");
  function updateReorderState(next: NoteReorderState | null) {
    reorderStateRef.current = next;
    setReorderState(next);
  }

  function startReorder(noteId: string, clientX: number, clientY: number) {
    const note = notes.find((item) => item.id === noteId);
    if (!note || note.status !== "open") return;
    setRevealedNoteId(null);
    reorderOriginRef.current = { x: clientX, y: clientY };
    updateReorderState({ sourceId: noteId, moved: false });
  }

  function moveReorder(noteId: string, clientX: number, clientY: number) {
    const current = reorderStateRef.current;
    if (!current || current.sourceId !== noteId) return;
    const distance = Math.hypot(clientX - reorderOriginRef.current.x, clientY - reorderOriginRef.current.y);
    if (!current.moved && distance < 7) return;

    const scrollHost = document.querySelector<HTMLElement>(".content-scroll");
    if (scrollHost) {
      const scrollRect = scrollHost.getBoundingClientRect();
      const edgeSize = Math.min(64, scrollRect.height * 0.16);
      if (clientY < scrollRect.top + edgeSize) scrollHost.scrollTop -= 12;
      else if (clientY > scrollRect.bottom - edgeSize) scrollHost.scrollTop += 12;
    }

    const targetElement = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-note-id]");
    const targetId = targetElement?.dataset.noteId;
    const source = notes.find((note) => note.id === current.sourceId);
    const target = notes.find((note) => note.id === targetId);
    if (!targetId) {
      if (!current.moved) updateReorderState({ ...current, moved: true });
      return;
    }
    if (!source || !target || source.id === target.id || target.status !== "open" || source.pinned !== target.pinned) {
      if (!current.moved || current.targetId) updateReorderState({ sourceId: current.sourceId, moved: true });
      return;
    }

    const targetRect = targetElement!.getBoundingClientRect();
    const placement: NoteDropPlacement = clientY < targetRect.top + targetRect.height / 2 ? "before" : "after";
    if (current.moved && current.targetId === target.id && current.placement === placement) return;
    updateReorderState({ sourceId: current.sourceId, targetId: target.id, placement, moved: true });
  }

  function finishReorder(noteId: string) {
    const current = reorderStateRef.current;
    if (!current || current.sourceId !== noteId) return;
    if (current.moved && current.targetId && current.placement) {
      const source = notes.find((note) => note.id === current.sourceId);
      const target = notes.find((note) => note.id === current.targetId);
      onReorder(current.sourceId, current.targetId, current.placement);
      if (source && target) {
        setReorderAnnouncement(
          `Запись «${source.title}» перемещена ${current.placement === "before" ? "перед" : "после"} «${target.title}»`
        );
      }
    }
    updateReorderState(null);
  }

  function moveNoteWithKeyboard(noteId: string, direction: "up" | "down") {
    const source = visibleNotes.find((note) => note.id === noteId);
    if (!source || source.status !== "open") return;
    const group = visibleNotes.filter((note) => note.status === "open" && note.pinned === source.pinned);
    const sourceIndex = group.findIndex((note) => note.id === noteId);
    const targetIndex = sourceIndex + (direction === "up" ? -1 : 1);
    const target = group[targetIndex];
    if (!target) {
      setReorderAnnouncement(direction === "up" ? "Запись уже первая" : "Запись уже последняя");
      return;
    }
    onReorder(noteId, target.id, direction === "up" ? "before" : "after");
    setReorderAnnouncement(`Запись «${source.title}» перемещена ${direction === "up" ? "выше" : "ниже"}`);
  }

  useEffect(() => {
    if (revealedNoteId && !notes.some((note) => note.id === revealedNoteId)) setRevealedNoteId(null);
  }, [notes, revealedNoteId]);

  useEffect(() => {
    if (!ready || notes.length > 0) return;
    setActiveFilter("all");
    setQuery("");
  }, [ready, notes.length]);

  useEffect(() => {
    if (!reorderState) return;
    const moveFromWindow = (event: PointerEvent | MouseEvent) => {
      const current = reorderStateRef.current;
      if (current) moveReorder(current.sourceId, event.clientX, event.clientY);
    };
    const moveTouchFromWindow = (event: TouchEvent) => {
      const current = reorderStateRef.current;
      const touch = event.touches[0];
      if (current && touch) moveReorder(current.sourceId, touch.clientX, touch.clientY);
    };
    const finishFromWindow = () => {
      const current = reorderStateRef.current;
      if (current) {
        const activeElement = document.activeElement;
        if (
          activeElement instanceof HTMLElement &&
          activeElement.closest<HTMLElement>("[data-note-id]")?.dataset.noteId === current.sourceId
        ) {
          activeElement.blur();
        }
        finishReorder(current.sourceId);
      }
    };
    const cancelFromWindow = () => updateReorderState(null);
    const supportsPointerEvents = "PointerEvent" in window;
    if (supportsPointerEvents) {
      window.addEventListener("pointermove", moveFromWindow, true);
      window.addEventListener("pointerup", finishFromWindow, true);
      window.addEventListener("pointercancel", cancelFromWindow, true);
    } else {
      window.addEventListener("mousemove", moveFromWindow, true);
      window.addEventListener("touchmove", moveTouchFromWindow, true);
      window.addEventListener("mouseup", finishFromWindow, true);
      window.addEventListener("touchend", finishFromWindow, true);
      window.addEventListener("touchcancel", cancelFromWindow, true);
    }
    window.addEventListener("blur", cancelFromWindow);
    return () => {
      if (supportsPointerEvents) {
        window.removeEventListener("pointermove", moveFromWindow, true);
        window.removeEventListener("pointerup", finishFromWindow, true);
        window.removeEventListener("pointercancel", cancelFromWindow, true);
      } else {
        window.removeEventListener("mousemove", moveFromWindow, true);
        window.removeEventListener("touchmove", moveTouchFromWindow, true);
        window.removeEventListener("mouseup", finishFromWindow, true);
        window.removeEventListener("touchend", finishFromWindow, true);
        window.removeEventListener("touchcancel", cancelFromWindow, true);
      }
      window.removeEventListener("blur", cancelFromWindow);
    };
  }, [reorderState]);

  useEffect(() => {
    if (!calendarRequestToken) return;
    preloadSmartCalendar();
    setCalendarOpen(true);
    onCalendarRequestHandled();
  }, [calendarRequestToken, onCalendarRequestHandled]);

  useEffect(() => {
    if (!composerRequest) return;
    preloadNoteComposer();
    setEditingNote(null);
    setRestoringDraft(null);
    setComposerSeed(composerRequest.seed ?? "");
    setComposerDueAt(composerRequest.dueAt);
    setComposerLessonContext(composerRequest.lessonContext);
    setVoiceStartToken(0);
    setComposerOpen(true);
    onComposerRequestHandled();
  }, [composerRequest, onComposerRequestHandled]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void Promise.allSettled([loadNoteComposer(), loadSmartCalendar()]);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  function closeComposer() {
    setComposerOpen(false);
    setEditingNote(null);
    setRestoringDraft(null);
    setVoiceStartToken(0);
    setComposerSeed("");
    setComposerDueAt(undefined);
    setComposerLessonContext(undefined);
    void loadDraftsWithStatus().then(({ drafts: stored }) => setDrafts((current) => current.length === stored.length && current.every((draft, index) => (
      draft.id === stored[index]?.id
      && draft.updatedAt === stored[index]?.updatedAt
      && draft.text === stored[index]?.text
      && draft.contentHtml === stored[index]?.contentHtml
    )) ? current : stored));
  }

  function createBlankNote(seed = "", dueAt?: string, lessonContext?: LessonNoteContext) {
    preloadNoteComposer();
    setEditingNote(null);
    setRestoringDraft(null);
    setComposerSeed(seed);
    setComposerDueAt(dueAt);
    setComposerLessonContext(lessonContext);
    setVoiceStartToken(0);
    setComposerOpen(true);
  }

  function startDictation() {
    preloadNoteComposer();
    setEditingNote(null);
    setRestoringDraft(null);
    setComposerSeed("");
    setComposerDueAt(undefined);
    setComposerLessonContext(undefined);
    voiceRequestIdRef.current += 1;
    setVoiceStartToken(voiceRequestIdRef.current);
    setComposerOpen(true);
  }

  function openNote(note: SmartNote) {
    preloadNoteComposer();
    setCalendarOpen(false);
    setEditingNote(note);
    setRestoringDraft(null);
    setComposerSeed("");
    setComposerDueAt(undefined);
    setComposerLessonContext(note.lessonContext);
    setVoiceStartToken(0);
    setComposerOpen(true);
  }

  function openDraft(draft: NoteDraft) {
    preloadNoteComposer();
    setEditingNote(notes.find((note) => note.id === draft.id) ?? null);
    setRestoringDraft(draft);
    setComposerSeed("");
    setComposerDueAt(undefined);
    setComposerLessonContext(draft.lessonContext ?? undefined);
    setVoiceStartToken(0);
    setComposerOpen(true);
  }

  async function saveNote(input: NoteDocumentInput, noteId?: string) {
    if (noteId) await onUpdate(noteId, input);
    else {
      const created = await onCreate(input);
      if (wideDesktop) setSelectedNoteId(created.id);
      setActiveFilter("all");
      setQuery("");
    }
  }

  const recoverableDrafts = drafts.some((draft) => draft.text.trim() || /<img\b/i.test(draft.contentHtml)) && (
    <section className="recoverable-drafts" aria-label="Черновики записей">
      <h3>Черновики</h3>
      {drafts.filter((draft) => draft.text.trim() || /<img\b/i.test(draft.contentHtml)).map((draft) => (
        <button key={draft.id} type="button" onClick={() => openDraft(draft)}>
          <SquarePen size={18} aria-hidden="true" />
          <span>{draft.text.trim().split("\n")[0].slice(0, 80) || "Запись с фото"}</span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      ))}
    </section>
  );

  return (
    <div className={`view-stack notes-view${wideDesktop ? " wide-note-workspace" : ""}`}>
      <div className="notes-dashboard">
        <section className="notes-heading">
          <div>
            <span>Личное пространство</span>
            <h2>Записи</h2>
          </div>
          <div className="notes-heading-actions">
            <button type="button" onPointerDown={preloadNoteComposer} onClick={startDictation} aria-label="Начать умную диктовку" title="Умная диктовка" data-testid="start-smart-dictation">
              <Mic size={20} />
            </button>
          </div>
        </section>

        {showNoteControls && <section className="notes-pulse" aria-label="Умные фильтры записей">
          <button type="button" className={activeFilter === "smart:open" ? "active" : ""} onClick={() => { setActiveFilter("smart:open"); setRevealedNoteId(null); }} aria-pressed={activeFilter === "smart:open"}>
            <span>Открыто</span><strong>{openCount}</strong><ListTodo size={18} />
          </button>
          <button type="button" className={activeFilter === "smart:study" ? "active" : ""} onClick={() => { setActiveFilter("smart:study"); setRevealedNoteId(null); }} aria-pressed={activeFilter === "smart:study"}>
            <span>Учёба</span><strong>{studyCount}</strong><BookOpenCheck size={18} />
          </button>
          <button type="button" className={activeFilter === "smart:today" ? "active" : ""} onClick={() => { setActiveFilter("smart:today"); setRevealedNoteId(null); }} aria-pressed={activeFilter === "smart:today"}>
            <span>Сегодня</span><strong>{todayCount}</strong><CheckCircle2 size={18} />
          </button>
        </section>}

        <button className="quick-capture create-entry" type="button" onPointerDown={preloadNoteComposer} onClick={() => createBlankNote()} aria-label="Создать запись" data-testid="open-note-composer">
          <span className="quick-capture-icon"><SquarePen size={23} /></span>
          <span>
            <strong>Создать запись</strong>
            <small>Текст, чек-лист, фото или идея в свободной форме</small>
          </span>
          <span className="quick-capture-tail" aria-hidden="true"><Sparkles size={14} /><ChevronRight size={21} /></span>
        </button>

        <button className="calendar-launch-card" type="button" onPointerDown={preloadSmartCalendar} onClick={() => setCalendarOpen(true)} aria-label="Открыть календарь пар и записей" data-testid="calendar-launch-card">
          <span className="calendar-launch-date" aria-hidden="true">
            <small>{calendarMonth}</small>
            <strong>{calendarDay}</strong>
          </span>
          <span className="calendar-launch-copy">
            <small>Пары + личные планы</small>
            <strong>Календарь</strong>
            <em>{deadlineCount ? `Сроков в записях: ${deadlineCount}` : "Все даты в одном ритме"}</em>
          </span>
          <span className="calendar-launch-tail" aria-hidden="true"><CalendarDays size={18} /><ChevronRight size={21} /></span>
        </button>

        {showNoteControls && <label className="notes-search">
          <Search size={18} />
          <input value={query} onChange={(event) => { setQuery(event.target.value); setRevealedNoteId(null); }} placeholder="Поиск по записям" aria-label="Поиск по записям" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="Очистить поиск" title="Очистить"><X size={16} /></button>}
        </label>}

        <div className="space-rail" aria-label="Папки записей">
          {showNoteControls && filters.map(({ id, label, space, color, icon: Icon }) => {
            const count = notes.filter((note) => !space || note.space === space).length;
            return (
              <button key={id} className={selectedFilter.id === id ? "active" : ""} type="button" title={label} onClick={() => { setActiveFilter(id); setRevealedNoteId(null); }} aria-pressed={selectedFilter.id === id}>
                {color ? <i className="folder-color" style={{ background: color }} aria-hidden="true" /> : <Icon size={16} />}
                <span>{label}</span>
                <small>{count}</small>
              </button>
            );
          })}
          <button className="folder-manage-button" type="button" onClick={() => setFolderSheetOpen(true)} aria-label="Добавить или изменить папки" title="Папки">
            <FolderPlus size={16} />
            <span>Папки</span>
          </button>
        </div>
        {wideDesktop && recoverableDrafts}
      </div>

      {!wideDesktop && recoverableDrafts}

      {!ready ? (
        <section className="notes-loading notes-storage-loading" aria-label="Загрузка записей" role="status">
          <LoaderCircle className="spin" size={19} aria-hidden="true" />
          <span>Восстанавливаем сохранённые записи</span>
        </section>
      ) : storageStatus === "unavailable" && notes.length === 0 ? (
        <section className="notes-storage-warning" role="status">
          <RefreshCw size={25} aria-hidden="true" />
          <h3>Не удалось открыть записи</h3>
          <p>Не удалось проверить данные на этом устройстве. Попробуйте ещё раз, не удаляя приложение.</p>
          <button type="button" onClick={() => void onRetryStorage()}><RefreshCw size={17} /> Повторить</button>
        </section>
      ) : visibleNotes.length ? (
        <section className={`notes-list ${reorderState ? "is-reordering" : ""}`} aria-label={`Записи: ${selectedFilter.label}`}>
          <header><span>{selectedFilter.label}</span><strong>{visibleNotes.length}</strong></header>
          <p className="visually-hidden" aria-live="polite">{reorderAnnouncement}</p>
          {renderedNotes.map((note) => (
            <NoteCard
              key={note.id}
              note={note}
              selected={wideDesktop && selectedPreviewNote?.id === note.id}
              revealed={revealedNoteId === note.id}
              reordering={reorderState?.sourceId === note.id}
              dropPlacement={reorderState?.targetId === note.id ? reorderState.placement : undefined}
              onEdit={(value) => {
                if (wideDesktop) setSelectedNoteId(value.id);
                else openNote(value);
              }}
              onDelete={async (noteId) => {
                await onDelete(noteId);
                setRevealedNoteId(null);
              }}
              onReveal={() => setRevealedNoteId(note.id)}
              onCloseReveal={() => setRevealedNoteId(null)}
              onMove={moveNoteWithKeyboard}
              onReorderStart={startReorder}
              onReorderEnd={finishReorder}
              onReorderCancel={() => updateReorderState(null)}
              onToggle={onToggle}
              onTogglePinned={onTogglePinned}
            />
          ))}
        </section>
      ) : (
        <section className={`notes-empty${!query && ready && notes.length === 0 ? " desktop-first-run" : ""}`}>
          <HeroPicture
            variant={heroVariantFromSrc(visualSrc)}
            className="notes-empty-backdrop"
            alt=""
            ariaHidden
          />
          <HeroPicture
            variant={heroVariantFromSrc(visualSrc)}
            className="notes-empty-visual"
            alt="Блокнот с расписанием и зарисовкой главного корпуса ВлГУ"
          />
          <div className="notes-empty-copy">
            {!query && ready && notes.length === 0 && <span className="notes-empty-kicker">ЛИЧНОЕ ПРОСТРАНСТВО</span>}
            <Sparkles size={23} />
            <h3>{query ? "Ничего не найдено" : !notes.length && ready ? "Начни с чистого листа" : "Здесь пока тихо"}</h3>
            <p>{query ? "Попробуйте другой запрос." : !notes.length && ready ? "Идеи, планы и задачи соберутся здесь." : "Новая запись появится в этом пространстве."}</p>
            {!query && ready && notes.length === 0 && (
              <div className="notes-empty-actions">
                <button className="notes-empty-create" type="button" onPointerDown={preloadNoteComposer} onClick={() => createBlankNote()}>
                  <SquarePen size={17} aria-hidden="true" /> Создать запись
                </button>
                <button className="notes-empty-dictate" type="button" onPointerDown={preloadNoteComposer} onClick={startDictation}>
                  <Mic size={17} aria-hidden="true" /> Надиктовать
                </button>
              </div>
            )}
            {!query && ready && notes.length === 0 && (
              <button className="notes-empty-recovery" type="button" onClick={onOpenSettings}>
                Были записи на другом адресе? Открыть импорт
              </button>
            )}
          </div>
        </section>
      )}

      {wideDesktop && selectedPreviewNote && (
        <NoteDetailPane
          note={selectedPreviewNote}
          onEdit={openNote}
          onToggle={onToggle}
          onTogglePinned={onTogglePinned}
        />
      )}

      {composerOpen && (
        <Suspense fallback={<SheetModuleFallback label="Открываем запись" />}>
          <LazyNoteComposer
            note={editingNote}
            folders={folders}
            open={composerOpen}
            initialSeed={composerSeed}
            initialDueAt={composerDueAt}
            initialLessonContext={composerLessonContext}
            restoredDraft={restoringDraft}
            voiceStartToken={voiceStartToken}
            classifyDraft={classifyDraft}
            onClose={closeComposer}
            onDelete={onDelete}
            onSave={saveNote}
          />
        </Suspense>
      )}
      <FolderSheet folders={folders} open={folderSheetOpen} onClose={() => setFolderSheetOpen(false)} onCreate={onCreateFolder} onDelete={onDeleteFolder} />
      {calendarOpen && (
        <Suspense fallback={<SheetModuleFallback label="Открываем календарь" />}>
          <LazySmartCalendarSheet
            lessons={lessons}
            notes={notes}
            open={calendarOpen}
            weekMode={weekMode}
            onClose={() => setCalendarOpen(false)}
            onCreateForDate={(date) => createBlankNote("", deadlineForCalendarDate(date))}
            onOpenNote={(noteId) => {
              const note = notes.find((item) => item.id === noteId);
              if (note) openNote(note);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

function NoteDetailPane({
  note,
  onEdit,
  onToggle,
  onTogglePinned
}: {
  note: SmartNote;
  onEdit: (note: SmartNote) => void;
  onToggle: (noteId: string) => void;
  onTogglePinned: (noteId: string) => void;
}) {
  const savedAt = note.contentUpdatedAt ?? note.createdAt ?? note.updatedAt;
  const timestamp = new Date(savedAt);
  const formattedDate = Number.isNaN(timestamp.getTime())
    ? ""
    : new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(timestamp);
  const preview = notePreviewHtml(note);
  const plainBody = note.text.split(/\r?\n/).slice(1).join("\n").trim();
  const normalizedTitle = note.title.trim().toLocaleLowerCase("ru-RU");
  const normalizedTopic = note.topic?.trim().toLocaleLowerCase("ru-RU") ?? "";
  const distinctTopic = normalizedTopic && !normalizedTitle.startsWith(normalizedTopic) && !normalizedTopic.startsWith(normalizedTitle);

  return (
    <aside className="note-detail-pane" aria-label={`Просмотр записи: ${note.title}`}>
      <header className="note-detail-top">
        <span>ЗАПИСЬ</span>
        {formattedDate && <time dateTime={savedAt}>{formattedDate}</time>}
        <button type="button" className={note.pinned ? "active" : ""} onClick={() => onTogglePinned(note.id)} aria-label={note.pinned ? "Открепить запись" : "Закрепить запись"} title={note.pinned ? "Открепить" : "Закрепить"}>
          <Pin size={17} fill={note.pinned ? "currentColor" : "none"} />
        </button>
      </header>
      <article className="note-detail-content">
        <h3>{note.title}</h3>
        <div className="note-detail-meta">
          {distinctTopic && <span>{note.topic}</span>}
          {note.space !== "Входящие" && note.space !== note.topic && <span>{note.space}</span>}
          {note.subjectLabel && note.subjectLabel !== note.topic && <span>{note.subjectLabel}</span>}
          {note.dueLabel && <span>{note.dueLabel}</span>}
        </div>
        {preview
          ? <div className="note-detail-body" dangerouslySetInnerHTML={{ __html: preview }} />
          : <p className="note-detail-plain">{plainBody || "В этой записи пока нет текста."}</p>}
      </article>
      <footer className="note-detail-actions">
        <button type="button" className="note-detail-complete" onClick={() => onToggle(note.id)}>
          <CheckCircle2 size={17} />{note.status === "done" ? "Вернуть в дела" : "Отметить выполненной"}
        </button>
        <button type="button" className="note-detail-edit" onClick={() => onEdit(note)}>
          <SquarePen size={17} />Редактировать
        </button>
      </footer>
    </aside>
  );
}
