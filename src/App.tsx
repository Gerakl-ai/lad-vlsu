import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent
} from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  Bell,
  BellRing,
  Smartphone,
  TriangleAlert,
  BookCheck,
  CalendarDays,
  CalendarPlus,
  CalendarX2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ClockAlert,
  CloudOff,
  Download,
  ExternalLink,
  Grid2X2,
  GitCompareArrows,
  GraduationCap,
  HardDrive,
  Info,
  MapPin,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Palette,
  Search,
  RefreshCw,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  SquarePen,
  Upload,
  UsersRound,
  Video,
  Waves,
  X
} from "lucide-react";
import type { AppTab, ApiStatus, LessonSlot, NotificationCapability, ReminderSettings, ScheduleState, WeekMode } from "./types";
import { downloadNotesBackup, parseNotesArchive } from "./features/notes/noteBackup";
import { deadlineForCalendarDate } from "./features/notes/noteDeadline";
import { createLessonNoteContext, notesLinkedToLesson } from "./features/notes/noteLinking";
import type { NoteComposerRequest, NoteDraft, NoteFolder, SmartNote } from "./features/notes/noteTypes";
import { importDrafts, loadDraftsWithStatus, loadFoldersWithStatus, loadNotesWithStatus, type NotesLoadStatus } from "./features/notes/noteStorage";
import { useSmartNotes } from "./features/notes/useSmartNotes";
import { importPersonalEvents, personalEventsOnDate, readPersonalEventsWithStatus, usePersonalEvents, type PersonalEvent } from "./features/notes/personalEvents";
import { GroupPickerSheet } from "./features/groups/GroupPickerSheet";
import type { DesktopCommand } from "./components/DesktopCommandPalette";
import { HeroPicture, heroVariantFromLight } from "./components/HeroPicture";
import { StudyCalendarPanel } from "./features/groups/StudyCalendarPanel";
import { parseGroupLink, resolveGroupLink, syncGroupLink } from "./features/groups/groupLinks";
import { groupBadgeParts, type GroupProfile } from "./features/groups/groupTypes";
import { readFavoriteGroups, readGroupScheduleCache, readKnownGroup, readRecentGroups, readSelectedGroup, writeGroupScheduleCache, writeSelectedGroup } from "./features/groups/groupStorage";
import { TeacherFullName } from "./features/teachers/TeacherFullName";
import { prefetchTeacherFullNames, uniqueTeacherLabels } from "./lib/teacherApi";
import {
  applyTheme,
  readCustomTheme,
  readTheme,
  saveCustomTheme,
  THEMES,
  type CustomTheme,
  type ThemeId
} from "./features/themes/theme";
import { activeWeekMode, loadSchedule, normalizeCachedSchedule } from "./lib/scheduleApi";
import { heroCopy } from "./lib/heroCopy";
import { scheduleNotice, preferNewerSchedule } from "./lib/freshness";
import { groupStudyCalendar } from "./lib/studyPeriods";
import { assetUrl } from "./lib/assetUrl";
import { backupSignature, markBackupMade, readBackupMade } from "./features/notes/backupState";
import { alignSubgroupOrder, lessonView, type SubgroupChoice } from "./lib/subgroup";
import { lessonWithSelectedVariant, readLessonSelections, selectedLessonVariant, setLessonSelection, writeLessonSelections } from "./lib/lessonSelection";
import { lessonChangeMessage } from "./lib/lessonChange";
import { primeUniversityScheduleCache, resetUniversityBundleCache } from "./lib/staticData";
import { isSelectedScheduleUpdate } from "./lib/scheduleUpdate";
import { readReminderSettings, writeReminderSettings } from "./lib/storage";
import { getNotificationCapability, requestNotificationPermission, scheduleNextReminder, sendTestNotification } from "./lib/reminders";
import { resolveScreenSwipe } from "./lib/screenGestures";
import { isActiveTabRetap, scrollBehaviorForTabRetap, scrollTabToTop, tabScrollContainer } from "./lib/tabNavigation";
import { weekStartForMode } from "./lib/academicWeek";
import {
  anchoredScheduleDayAfterClock,
  currentDayIndex,
  addDays,
  dateForWeekDay,
  dateKeyFromDate,
  relativeDayLabel,
  findNextStudyDay,
  type NextStudyDay,
  findCurrentAndNext,
  formatUpdatedAt,
  formatWeekMode,
  hasDatedLessons,
  hasConfirmedLessonTime,
  lessonTimeLabel,
  dayTimeLabel,
  lessonProgress,
  lessonTimingState,
  minutesFromTime,
  minutesUntilEnd,
  minutesUntilStart,
  selectDayLessons,
  selectedWeekModeForDate,
  vlsuWeekModeForDate,
  weekModeForDate,
  weekModeFromSnapshot
} from "./lib/time";

const WEEK_DAYS = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];
const WEEK_DAYS_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const WEEK_DATE_FORMATTER = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" });
const REMINDER_OPTIONS = [5, 10, 15, 30];
const HERO_VISUAL_DARK = assetUrl("images/hero-obsidian-campus.jpg");
const HERO_VISUAL_LIGHT = assetUrl("images/hero-porcelain-campus.jpg");
const MIN_STUDY_WINDOW = 20;
const STARTUP_NETWORK_BUDGET_MS = 1_000;
const INITIAL_GROUP_LINK = parseGroupLink(window.location.search);
const INITIAL_GROUP = (INITIAL_GROUP_LINK ? readKnownGroup(INITIAL_GROUP_LINK.nrec, INITIAL_GROUP_LINK.instituteId) : null) ?? readSelectedGroup();
const CACHED_SCHEDULE = INITIAL_GROUP ? readGroupScheduleCache(INITIAL_GROUP) : null;
const INITIAL_SCHEDULE = CACHED_SCHEDULE ? normalizeCachedSchedule(CACHED_SCHEDULE) : null;
if (INITIAL_SCHEDULE && CACHED_SCHEDULE?.allLessons.some((lesson, index) => lesson.rawText !== INITIAL_SCHEDULE.allLessons[index]?.rawText)) {
  writeGroupScheduleCache(INITIAL_SCHEDULE);
}
const INITIAL_FALLBACK_GROUP = [...readRecentGroups(), ...readFavoriteGroups()]
  .find((group) => group.nrec !== INITIAL_GROUP?.nrec && normalizeCachedSchedule(readGroupScheduleCache(group))) ?? null;
const MOTION_PARTICLES = Array.from({ length: 8 }, (_, index) => index);
const TAB_ORDER: AppTab[] = ["today", "week", "notes", "settings"];
const SCREEN_SWIPE_BLOCK_SELECTOR = [
  "input",
  "textarea",
  "select",
  "[contenteditable='true']",
  "[data-screen-swipe='ignore']",
  ".note-swipe-shell",
  ".space-rail",
  ".rich-toolbar",
  ".rich-palette"
].join(",");
type NotesViewComponent = typeof import("./features/notes/NotesView")["NotesView"];
const LazySmartCalendarSheet = lazy(async () => ({ default: (await import("./features/notes/SmartCalendarSheet")).SmartCalendarSheet }));
const LazyScheduleComparisonSheet = lazy(async () => ({ default: (await import("./features/groups/ScheduleComparisonSheet")).ScheduleComparisonSheet }));
const LazyTeacherScheduleSheet = lazy(async () => ({ default: (await import("./features/teachers/TeacherScheduleSheet")).TeacherScheduleSheet }));
const LazyThemeSheet = lazy(async () => ({ default: (await import("./features/themes/ThemeSheet")).ThemeSheet }));
const LazyDesktopCommandPalette = lazy(async () => ({ default: (await import("./components/DesktopCommandPalette")).DesktopCommandPalette }));

let notesViewPromise: Promise<NotesViewComponent> | null = null;
const loadNotesView = () => {
  notesViewPromise ??= import("./features/notes/NotesView")
    .then((module) => module.NotesView)
    .catch((error: unknown) => {
      notesViewPromise = null;
      throw error;
    });
  return notesViewPromise;
};

interface ActiveScreenGesture {
  pointerId: number;
  startX: number;
  startY: number;
  viewportWidth: number;
  deltaX: number;
  deltaY: number;
  axis: "pending" | "horizontal" | "vertical";
  blocked: boolean;
}

function screenSwipeBlocked(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest(SCREEN_SWIPE_BLOCK_SELECTOR));
}

function MotionScene() {
  return (
    <div className="motion-scene" aria-hidden="true">
      <span className="data-route data-route-a" />
      <span className="data-route data-route-b" />
      <span className="data-route data-route-c" />
      <span className="data-gate data-gate-a" />
      <span className="data-gate data-gate-b" />
      <div className="motion-particles">
        {MOTION_PARTICLES.map((particle) => <i key={particle} />)}
      </div>
    </div>
  );
}

import type { HeroMode } from "./lib/heroCopy";

function parseCurrentInfoLesson(text: string) {
  const match = text.match(/"(.+?)"\s*\((.+?)\)/);
  if (!match) return { subject: "Расписание загружено", room: "Группа" };
  return { subject: match[1], room: match[2] };
}

function formatLessonCount(count: number, unit: "pair" | "class" = "pair") {
  const mod10 = count % 10;
  const mod100 = count % 100;
  const forms = unit === "class" ? ["занятие", "занятия", "занятий"] : ["пара", "пары", "пар"];
  if (mod10 === 1 && mod100 !== 11) return `${count} ${forms[0]}`;
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return `${count} ${forms[1]}`;
  return `${count} ${forms[2]}`;
}

function formatVariantCount(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} вариант`;
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return `${count} варианта`;
  return `${count} вариантов`;
}

function formatNoteCount(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} запись`;
  if ([2, 3, 4].includes(mod10) && ![12, 13, 14].includes(mod100)) return `${count} записи`;
  return `${count} записей`;
}

function formatWeekChip(mode: WeekMode) {
  // Коротко и одинаковой длины: длинные варианты всё равно обрезались
  // до «Зна...», отнимая место у названия группы.
  if (mode === "denominator") return "Знам.";
  if (mode === "numerator") return "Числ.";
  return "Все";
}

function formatDuration(minutes: number) {
  if (minutes <= 0) return "сейчас";
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  const leftMinutes = minutes % 60;
  return leftMinutes ? `${hours} ч ${leftMinutes} мин` : `${hours} ч`;
}

function syncStatusText(status: ApiStatus, refreshedAt?: string) {
  const updatedAt = refreshedAt ? formatUpdatedAt(refreshedAt) : "";
  const updatedText = updatedAt ? `Обновлено ${updatedAt}` : "Кэш пуст";

  if (status === "loading") return "Подключение к ВлГУ";
  if (status === "checking-without-cache") return "Проверяем расписание";
  if (status === "refreshing") return refreshedAt ? `${updatedText} · синхронизация` : "Синхронизация";
  if (status === "updated") return "Расписание обновлено";
  if (status === "stale") return updatedAt ? `Офлайн · ${updatedAt}` : "ВлГУ не отвечает";
  if (status === "error-without-cache") return "Не удалось загрузить данные";

  return updatedText;
}

function formatScheduleDate(dateKey: string) {
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" })
    .format(new Date(`${dateKey}T12:00:00`));
}

function scheduleContentSignature(state: ScheduleState | null) {
  if (!state) return "";
  return JSON.stringify({
    groupNrec: state.groupNrec,
    currentInfo: state.currentInfo,
    allLessons: state.allLessons
  });
}

function initialAppTab(): AppTab {
  const requested = new URLSearchParams(window.location.search).get("tab");
  return requested === "week" || requested === "notes" || requested === "settings" ? requested : "today";
}

export function App() {
  const [selectedGroup, setSelectedGroup] = useState<GroupProfile | null>(INITIAL_GROUP);
  const [schedule, setSchedule] = useState<ScheduleState | null>(INITIAL_SCHEDULE);
  const [status, setStatus] = useState<ApiStatus>(() => (INITIAL_SCHEDULE ? "hydrating-from-cache" : "loading"));
  const [activeTab, setActiveTab] = useState<AppTab>(initialAppTab);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem("lad.desktop-nav-collapsed") === "true"; }
    catch { return false; }
  });
  const [weekOverride, setWeekOverride] = useState<WeekMode | "current">("current");
  const [settings, setSettings] = useState<ReminderSettings>(() => readReminderSettings());
  const [notice, setNotice] = useState("");
  const noticeLockUntilRef = useRef(0);
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [themeId, setThemeId] = useState<ThemeId>(() => readTheme());
  const [customTheme, setCustomTheme] = useState<CustomTheme>(() => readCustomTheme());
  const [themeSheetOpen, setThemeSheetOpen] = useState(false);
  const [groupPickerOpen, setGroupPickerOpen] = useState(() => !INITIAL_GROUP && !INITIAL_GROUP_LINK);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [teacherSheetOpen, setTeacherSheetOpen] = useState(false);
  const [teacherSheetQuery, setTeacherSheetQuery] = useState("");
  const [calendarCreateOnOpen, setCalendarCreateOnOpen] = useState(false);
  const [calendarRequestToken, setCalendarRequestToken] = useState(0);
  const [composerRequest, setComposerRequest] = useState<NoteComposerRequest | null>(null);
  const [selectedDate, setSelectedDate] = useState(() => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    return date;
  });
  const [dayMotionDirection, setDayMotionDirection] = useState<"forward" | "backward" | null>(null);
  const [NotesView, setNotesView] = useState<NotesViewComponent | null>(null);
  const [notesViewLoadFailed, setNotesViewLoadFailed] = useState(false);
  const [tabMotion, setTabMotion] = useState<{ id: number; direction: "forward" | "backward"; to: AppTab }>({ id: 0, direction: "forward", to: activeTab });
  const contentScrollRef = useRef<HTMLDivElement>(null);
  const pendingTabRef = useRef<AppTab>(activeTab);
  const [navPulseKey, setNavPulseKey] = useState(0);
  const tabScrollPositionsRef = useRef<Record<AppTab, number>>({ today: 0, week: 0, notes: 0, settings: 0 });
  const scheduleRef = useRef<ScheduleState | null>(schedule);
  const selectedGroupRef = useRef<GroupProfile | null>(selectedGroup);
  const groupSelectionRevisionRef = useRef(0);
  const lastAvailableGroupRef = useRef<GroupProfile | null>(INITIAL_FALLBACK_GROUP);
  const refreshInFlightGroupRef = useRef<string | null>(null);
  const refreshSequenceRef = useRef(0);
  const pendingStaticRefreshRef = useRef<string | null>(null);
  const dataUpdateScrollRef = useRef<Array<{ element: HTMLElement; top: number; left: number }> | null>(null);
  useLayoutEffect(() => {
    const positions = dataUpdateScrollRef.current;
    dataUpdateScrollRef.current = null;
    positions?.forEach(({ element, top, left }) => {
      if (element.isConnected) element.scrollTo({ top, left, behavior: "instant" });
    });
  }, [schedule]);
  const screenGestureRef = useRef<ActiveScreenGesture | null>(null);
  const suppressGestureClickUntilRef = useRef(0);
  const groupLinkHandledRef = useRef(false);
  const anchoredToLiveDayRef = useRef(true);

  const nowDate = useMemo(() => new Date(nowTick), [nowTick]);
  const freshness = useMemo(() => scheduleNotice(schedule, nowTick), [schedule, nowTick]);
  const reportedWeek = schedule
    ? weekModeFromSnapshot(activeWeekMode(schedule.currentInfo.currentWeekType), schedule.weekTypeAsOf ?? schedule.fetchedAt, nowDate)
    : "numerator";
  const calendarWeek = vlsuWeekModeForDate(nowDate);
  const currentWeek = schedule?.allLessons.some((lesson) => lesson.scheduleKind === "exam") ? reportedWeek : calendarWeek;
  const weekMode = weekOverride === "current" ? currentWeek : weekOverride;
  const notificationCapability = useMemo(() => getNotificationCapability(settings), [settings]);
  const smartNotes = useSmartNotes(schedule?.allLessons ?? [], weekMode, selectedGroup);
  const openNotes = useMemo(() => smartNotes.notes.filter((note) => note.status === "open"), [smartNotes.notes]);
  const focusNote = useMemo(() => {
    return [...openNotes].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.dueAt && b.dueAt) return a.dueAt.localeCompare(b.dueAt);
      if (a.dueAt) return -1;
      if (b.dueAt) return 1;
      const aSavedAt = a.contentUpdatedAt ?? a.createdAt ?? a.updatedAt;
      const bSavedAt = b.contentUpdatedAt ?? b.createdAt ?? b.updatedAt;
      return bSavedAt.localeCompare(aSavedAt);
    })[0];
  }, [openNotes]);

  const selectedDateKey = dateKeyFromDate(selectedDate);
  const outsideSchedulePeriod = Boolean(schedule?.validFrom && schedule.validThrough
    && (selectedDateKey < schedule.validFrom || selectedDateKey > schedule.validThrough));
  const todayDateKey = dateKeyFromDate(nowDate);
  const isSelectedToday = selectedDateKey === todayDateKey;
  const isSelectedPast = selectedDateKey < todayDateKey;
  // A manually previewed week must not change the actual timetable of a selected calendar date.
  const selectedWeekMode = selectedWeekModeForDate(selectedDate, currentWeek, "current", nowDate);
  const { todayLessons, current, next, unconfirmed } = useMemo(() => {
    const allLessons = schedule?.allLessons ?? [];
    const selectedLessons = selectDayLessons(allLessons, currentDayIndex(selectedDate), selectedWeekMode, selectedDate);
    if (isSelectedToday) return findCurrentAndNext(allLessons, selectedWeekMode, nowDate);
    return {
      todayLessons: selectedLessons,
      current: undefined,
      next: isSelectedPast ? undefined : selectedLessons[0],
      unconfirmed: isSelectedPast ? selectedLessons.find((lesson) => !hasConfirmedLessonTime(lesson)) : undefined
    };
  }, [isSelectedPast, isSelectedToday, nowDate, schedule?.allLessons, selectedDate, selectedWeekMode]);

  const [lessonSelections, setLessonSelections] = useState(() => readLessonSelections(selectedGroup?.nrec, schedule?.currentInfo.semester));
  useEffect(() => {
    setLessonSelections(readLessonSelections(selectedGroup?.nrec, schedule?.currentInfo.semester));
  }, [selectedGroup?.nrec, schedule?.currentInfo.semester]);
  const getLessonChoice = useCallback((lesson: LessonSlot, mode: WeekMode) => {
    const oppositeMode = mode === "numerator" ? "denominator" : "numerator";
    const counterpart = schedule?.allLessons.find((candidate) =>
      candidate.weekMode === oppositeMode && candidate.dayIndex === lesson.dayIndex
      && candidate.pairIndex === lesson.pairIndex && candidate.start === lesson.start
      && candidate.date === lesson.date);
    return selectedLessonVariant(lesson, mode, lessonSelections, counterpart);
  }, [lessonSelections, schedule]);
  const chooseLesson = useCallback((lesson: LessonSlot, mode: WeekMode, choice: number | "all") => {
    setLessonSelections((currentSelections) => {
      const nextSelections = setLessonSelection(currentSelections, lesson, mode, choice);
      writeLessonSelections(selectedGroup?.nrec, schedule?.currentInfo.semester, nextSelections);
      return nextSelections;
    });
  }, [selectedGroup?.nrec, schedule?.currentInfo.semester]);

  const heroFallback = schedule ? parseCurrentInfoLesson(schedule.currentInfo.currentLesson) : null;
  const heroLesson = current ?? unconfirmed ?? next;
  const heroChoice = heroLesson ? getLessonChoice(heroLesson, selectedWeekMode) : "all";
  const heroView = heroLesson ? lessonView(heroLesson, heroChoice, selectedWeekMode) : null;
  const heroChange = lessonChangeMessage(selectedGroup?.nrec, selectedDateKey, heroLesson, heroChoice);
  const dayCompleted = (isSelectedToday && !heroLesson && todayLessons.length > 0) || (isSelectedPast && !unconfirmed && todayLessons.length > 0);
  const freeStudyDay = Boolean(schedule) && !heroLesson && !todayLessons.length;
  const heroMode: HeroMode = heroLesson?.timeStatus === "unconfirmed" ? "unconfirmed"
    : current ? "current" : next ? "next" : dayCompleted ? "done" : freeStudyDay ? "free" : "loading";
  const heroSubject = heroView?.subject ?? (dayCompleted ? "Все пары пройдены" : freeStudyDay ? (isSelectedToday ? "Сегодня без пар" : "В этот день без пар") : heroFallback?.subject ?? "Загрузка расписания");
  const heroRoom = heroView
    ? (heroChange && heroChoice !== "all" ? "Дистант" : heroView.room ?? "Аудитория уточняется")
    : dayCompleted || freeStudyDay
      ? selectedGroup?.name ?? "Группа"
      : heroFallback?.room ?? selectedGroup?.instituteShortName ?? "ВлГУ";
  const heroStart = heroLesson?.start ?? todayLessons[0]?.start ?? "08:30";
  const heroEnd = heroLesson?.end ?? todayLessons[todayLessons.length - 1]?.end ?? "10:00";
  const heroTime = freeStudyDay ? "без пар" : heroLesson?.timeStatus === "unconfirmed" ? "Время уточняется" : heroLesson ? lessonTimeLabel(heroLesson)
    : todayLessons.length ? dayTimeLabel(todayLessons) : `${heroStart}-${heroEnd}`;
  const completedCount = isSelectedPast
    ? todayLessons.filter(hasConfirmedLessonTime).length
    : isSelectedToday
      ? todayLessons.filter((lesson) => lessonTimingState(lesson, nowDate) === "past").length
      : 0;
  const progress = current ? lessonProgress(current, nowDate) : dayCompleted || freeStudyDay ? 100 : 0;
  const remaining = heroLesson && current ? minutesUntilEnd(heroLesson, nowDate) : 0;
  const nextStudyDay = schedule ? findNextStudyDay(schedule.allLessons, selectedWeekMode, selectedDate, nowDate) : null;
  const datedScheduleLabel = schedule?.allLessons.length && hasDatedLessons(schedule.allLessons)
    ? schedule.allLessons.some((lesson) => lesson.scheduleKind === "classes") ? "Даты" : "Сессия"
    : undefined;

  const refreshSchedule = useCallback(async (): Promise<void> => {
    const group = selectedGroupRef.current;
    if (!group) return;
    if (refreshInFlightGroupRef.current === group.nrec) return;
    refreshInFlightGroupRef.current = group.nrec;
    const requestSequence = ++refreshSequenceRef.current;
    const currentSchedule = scheduleRef.current;
    const hasCache = Boolean(currentSchedule);
    setStatus(hasCache ? "refreshing" : "loading");
    let settled = false;
    const startupBudget = window.setTimeout(() => {
      if (settled) return;
      if (requestSequence !== refreshSequenceRef.current || selectedGroupRef.current?.nrec !== group.nrec) return;
      if (!hasCache) setStatus("checking-without-cache");
    }, STARTUP_NETWORK_BUDGET_MS);

    try {
      const loaded = await loadSchedule(group, hasCache, { staticOnly: !navigator.onLine });
      if (requestSequence !== refreshSequenceRef.current || selectedGroupRef.current?.nrec !== group.nrec) return;
      const preferred = alignSubgroupOrder(preferNewerSchedule(currentSchedule, loaded), loaded);
      const changed = scheduleContentSignature(currentSchedule) !== scheduleContentSignature(preferred);
      if (currentSchedule !== preferred) {
        dataUpdateScrollRef.current = [...document.querySelectorAll<HTMLElement>(
          ".content-scroll, .today-detail-scroll, .week-list, .notes-list, .settings-panels"
        )].map((element) => ({ element, top: element.scrollTop, left: element.scrollLeft }));
      }
      scheduleRef.current = preferred;
      if (preferred !== currentSchedule) writeGroupScheduleCache(preferred);
      setSchedule(preferred);
      setStatus(changed && hasCache ? "updated" : "ready");
    } catch {
      if (requestSequence !== refreshSequenceRef.current || selectedGroupRef.current?.nrec !== group.nrec) return;
      if (!currentSchedule) {
        setStatus("error-without-cache");
        return;
      }

      setStatus("stale");
    } finally {
      settled = true;
      window.clearTimeout(startupBudget);
      if (refreshInFlightGroupRef.current === group.nrec) refreshInFlightGroupRef.current = null;
      if (pendingStaticRefreshRef.current === group.nrec && selectedGroupRef.current?.nrec === group.nrec) {
        pendingStaticRefreshRef.current = null;
        window.setTimeout(() => void refreshSchedule(), 0);
      }
    }
  }, []);

  function selectGroup(group: GroupProfile) {
    groupSelectionRevisionRef.current += 1;
    if (selectedGroupRef.current?.nrec !== group.nrec && scheduleRef.current?.groupNrec === selectedGroupRef.current?.nrec) {
      lastAvailableGroupRef.current = selectedGroupRef.current;
    }
    const cached = readGroupScheduleCache(group);
    const normalizedCache = cached ? normalizeCachedSchedule(cached) : null;
    if (normalizedCache && cached?.allLessons.some((lesson, index) => lesson.rawText !== normalizedCache.allLessons[index]?.rawText)) {
      writeGroupScheduleCache(normalizedCache);
    }
    selectedGroupRef.current = group;
    pendingStaticRefreshRef.current = null;
    refreshSequenceRef.current += 1;
    scheduleRef.current = normalizedCache;
    writeSelectedGroup(group);
    syncGroupLink(group);
    setSelectedGroup(group);
    setSchedule(normalizedCache);
    setStatus(normalizedCache ? "hydrating-from-cache" : "loading");
    setWeekOverride("current");
    setGroupPickerOpen(false);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    anchoredToLiveDayRef.current = true;
    setSelectedDate(today);
    window.setTimeout(() => void refreshSchedule(), 0);
  }

  function showNotice(message: string, lockMs = 0) {
    if (lockMs > 0) noticeLockUntilRef.current = Date.now() + lockMs;
    setNotice(message);
  }

  useEffect(() => {
    if (!selectedGroup) return;
    const timer = window.setTimeout(() => refreshSchedule(), 0);
    return () => window.clearTimeout(timer);
  }, [refreshSchedule, selectedGroup]);

  useEffect(() => {
    document.title = selectedGroup ? `${selectedGroup.name} · Лад ВлГУ` : "Лад ВлГУ";
  }, [selectedGroup]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (!window.matchMedia("(min-width: 960px) and (min-height: 600px)").matches) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const inPalette = Boolean(target?.closest(".desktop-command-palette"));
      if (!inPalette && target?.matches("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      setCommandPaletteOpen((open) => !open);
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    const applyDataUpdate = (data: unknown) => {
      const group = selectedGroupRef.current;
      if (!group || !isSelectedScheduleUpdate(data, group.nrec)) return;
      resetUniversityBundleCache();
      if (refreshInFlightGroupRef.current === group.nrec) pendingStaticRefreshRef.current = group.nrec;
      else void refreshSchedule();
    };
    const handleDataUpdate = (event: MessageEvent) => {
      if (navigator.serviceWorker?.controller && event.source === navigator.serviceWorker.controller) applyDataUpdate(event.data);
    };
    navigator.serviceWorker?.addEventListener("message", handleDataUpdate);
    import.meta.hot?.on("lad-static-data-updated", applyDataUpdate);
    return () => {
      navigator.serviceWorker?.removeEventListener("message", handleDataUpdate);
      import.meta.hot?.off("lad-static-data-updated", applyDataUpdate);
    };
  }, [refreshSchedule]);

  useEffect(() => {
    if (groupLinkHandledRef.current || !INITIAL_GROUP_LINK) return;
    if (selectedGroupRef.current?.nrec === INITIAL_GROUP_LINK.nrec) {
      groupLinkHandledRef.current = true;
      return;
    }
    const selectionRevision = groupSelectionRevisionRef.current;
    let active = true;
    void resolveGroupLink(INITIAL_GROUP_LINK)
      .then((group) => {
        if (!active) return;
        groupLinkHandledRef.current = true;
        if (groupSelectionRevisionRef.current !== selectionRevision) return;
        if (group) selectGroup(group);
        else {
          const cached = selectedGroupRef.current;
          if (cached) syncGroupLink(cached);
          else setGroupPickerOpen(true);
        }
      })
      .catch(() => {
        if (active) {
          groupLinkHandledRef.current = true;
          if (groupSelectionRevisionRef.current === selectionRevision) setGroupPickerOpen(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const refreshIfNeeded = () => {
      const cached = scheduleRef.current;
      const fetchedAt = cached ? Date.parse(cached.fetchedAt) : 0;
      const cacheIsOld = !Number.isFinite(fetchedAt) || Date.now() - fetchedAt > 5 * 60_000;
      if (navigator.onLine && cacheIsOld) void refreshSchedule();
    };
    const handleVisible = () => {
      if (document.visibilityState === "visible") refreshIfNeeded();
    };

    window.addEventListener("online", refreshIfNeeded);
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      window.removeEventListener("online", refreshIfNeeded);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [refreshSchedule]);

  useEffect(() => {
    if (activeTab !== "notes" || NotesView) return;
    let cancelled = false;
    void loadNotesView().then((Component) => {
      if (!cancelled) {
        setNotesView(() => Component);
        setNotesViewLoadFailed(false);
      }
    }).catch(() => {
      if (!cancelled) setNotesViewLoadFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, NotesView]);

  useEffect(() => {
    if (status !== "updated") return;
    const timer = window.setTimeout(() => setStatus("ready"), 2400);
    return () => window.clearTimeout(timer);
  }, [status]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const rolled = anchoredScheduleDayAfterClock(selectedDate, anchoredToLiveDayRef.current, new Date(nowTick));
    if (rolled) setSelectedDate(rolled);
  }, [nowTick, selectedDate]);

  useEffect(() => {
    const bumpClock = () => {
      if (document.visibilityState === "visible") setNowTick(Date.now());
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) bumpClock();
    };
    document.addEventListener("visibilitychange", bumpClock);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", bumpClock);
    return () => {
      document.removeEventListener("visibilitychange", bumpClock);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", bumpClock);
    };
  }, []);

  useEffect(() => {
    if (!schedule) return;
    return scheduleNextReminder(schedule.allLessons, currentWeek, settings, (message) => {
      if (Date.now() < noticeLockUntilRef.current) return;
      setNotice(message);
    });
  }, [currentWeek, schedule, settings, todayDateKey]);

  async function enableReminders() {
    const capability = getNotificationCapability(settings);
    if (capability.status === "install-required" || capability.status === "unsupported" || capability.status === "denied") {
      showNotice(capability.detail, 3500);
      return;
    }

    const permission = await requestNotificationPermission();
    const nextSettings = {
      ...settings,
      enabled: permission === "granted",
      permission
    };
    setSettings(nextSettings);
    writeReminderSettings(nextSettings);
    showNotice(permission === "granted" ? "Напоминания включены. Проверь тестовой кнопкой." : "Браузер не дал доступ к уведомлениям.", 3500);
  }

  async function testNotification() {
    setNotificationBusy(true);
    try {
      let permission: ReminderSettings["permission"] = typeof Notification === "undefined" ? "unsupported" : Notification.permission;
      if (permission === "default") permission = await requestNotificationPermission();
      const nextSettings = { ...settings, enabled: permission === "granted", permission };
      setSettings(nextSettings);
      writeReminderSettings(nextSettings);

      const capability = getNotificationCapability(nextSettings);
      if (!capability.canSendNow) {
        showNotice(capability.detail, 3500);
        return;
      }

      await sendTestNotification();
      showNotice("Тестовое уведомление отправлено.", 3500);
    } catch {
      showNotice("Не удалось отправить тест. Проверь разрешения и режим PWA.", 3500);
    } finally {
      setNotificationBusy(false);
    }
  }

  function updateReminderMinutes(minutesBefore: number) {
    const nextSettings = { ...settings, minutesBefore };
    setSettings(nextSettings);
    writeReminderSettings(nextSettings);
  }

  function selectTheme(nextTheme: ThemeId) {
    setThemeId(nextTheme);
    applyTheme(nextTheme, customTheme);
    if (nextTheme !== "custom") window.setTimeout(() => setThemeSheetOpen(false), 180);
  }

  function updateCustomTheme(nextTheme: CustomTheme) {
    saveCustomTheme(nextTheme);
    setCustomTheme(nextTheme);
    setThemeId("custom");
    applyTheme("custom", nextTheme);
  }

  const navigateToTab = useCallback((nextTab: AppTab) => {
    if (nextTab !== activeTab && pendingTabRef.current === nextTab) return;
    pendingTabRef.current = nextTab;
    const container = contentScrollRef.current;
    if (isActiveTabRetap(activeTab, nextTab)) {
      scrollTabToTop(nextTab, container, scrollBehaviorForTabRetap());
      tabScrollPositionsRef.current[nextTab] = 0;
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) setNavPulseKey((key) => key + 1);
      return;
    }
    const activeScroller = tabScrollContainer(activeTab, container);
    if (activeScroller) tabScrollPositionsRef.current[activeTab] = activeScroller.scrollTop;
    const direction = TAB_ORDER.indexOf(nextTab) > TAB_ORDER.indexOf(activeTab) ? "forward" : "backward";
    const commitTab = () => {
      setTabMotion((current) => ({ id: current.id + 1, direction, to: nextTab }));
      setActiveTab(nextTab);
    };
    if (nextTab === "notes" && !NotesView) {
      setNotesViewLoadFailed(false);
      commitTab();
      void loadNotesView().then((Component) => {
        if (pendingTabRef.current !== nextTab) return;
        setNotesView(() => Component);
        setNotesViewLoadFailed(false);
      }).catch(() => {
        if (pendingTabRef.current !== nextTab) return;
        setNotesViewLoadFailed(true);
        setNotice("Не удалось открыть записи. Попробуйте ещё раз.");
      });
      return;
    }
    commitTab();
  }, [NotesView, activeTab]);

  const pickScheduleDate = useCallback((date: Date) => {
    const next = new Date(date);
    next.setHours(0, 0, 0, 0);
    anchoredToLiveDayRef.current = dateKeyFromDate(next) === dateKeyFromDate(new Date());
    setSelectedDate(next);
  }, []);

  const shiftSelectedDay = useCallback((offset: -1 | 1) => {
    setDayMotionDirection(offset > 0 ? "forward" : "backward");
    setSelectedDate((date) => {
      const next = addDays(date, offset);
      anchoredToLiveDayRef.current = dateKeyFromDate(next) === dateKeyFromDate(new Date());
      return next;
    });
  }, []);

  const openLessonComposer = useCallback((lesson: LessonSlot, date: Date, intent: "note" | "homework") => {
    const group = selectedGroupRef.current;
    if (!group) return;
    const mode = selectedWeekModeForDate(date, currentWeek, "current", nowDate);
    const selectedLesson = lessonWithSelectedVariant(lesson, getLessonChoice(lesson, mode));
    setComposerRequest({
      id: Date.now(),
      lessonContext: createLessonNoteContext(selectedLesson, date, intent, "lesson", group)
    });
    navigateToTab("notes");
  }, [currentWeek, getLessonChoice, navigateToTab, nowDate]);

  const openComposerForDate = useCallback((date: Date) => {
    setComposerRequest({ id: Date.now(), dueAt: deadlineForCalendarDate(date) });
    navigateToTab("notes");
  }, [navigateToTab]);

  const showScheduleDate = useCallback((date: Date) => {
    const nextDate = new Date(date);
    nextDate.setHours(0, 0, 0, 0);
    setDayMotionDirection(nextDate.getTime() >= selectedDate.getTime() ? "forward" : "backward");
    anchoredToLiveDayRef.current = dateKeyFromDate(nextDate) === dateKeyFromDate(new Date());
    setSelectedDate(nextDate);
    navigateToTab("today");
  }, [navigateToTab, selectedDate]);

  const desktopCommands: DesktopCommand[] = [
    { id: "today", label: "Сегодня", description: "Вернуться к текущей дате", category: "Переход", keywords: "пары расписание день сейчас", icon: CalendarDays, run: () => showScheduleDate(new Date()) },
    { id: "week", label: "Неделя", description: "Расписание и нагрузка по дням", category: "Переход", keywords: "расписание пары", icon: Grid2X2, run: () => navigateToTab("week") },
    { id: "notes", label: "Записи", description: "Заметки, дела и папки", category: "Переход", keywords: "заметки дела", icon: NotebookPen, run: () => navigateToTab("notes") },
    { id: "new-note", label: "Создать запись", description: "Открыть чистый лист", category: "Записи", keywords: "заметка новая дело написать", icon: SquarePen, run: () => {
      setComposerRequest({ id: Date.now() });
      navigateToTab("notes");
    } },
    { id: "settings", label: "Настройки", description: "Оформление и напоминания", category: "Переход", keywords: "тема уведомления", icon: Settings, run: () => navigateToTab("settings") },
    { id: "previous-day", label: "Предыдущий день", description: "Открыть день перед выбранным", category: "Дата", keywords: "вчера назад календарь", icon: ChevronLeft, run: () => showScheduleDate(addDays(selectedDate, -1)) },
    { id: "next-day", label: "Следующий день", description: "Открыть день после выбранного", category: "Дата", keywords: "завтра вперед календарь", icon: ChevronRight, run: () => showScheduleDate(addDays(selectedDate, 1)) },
    { id: "calendar", label: "Открыть календарь", description: "Выбрать дату, пару или событие", category: "Действие", keywords: "месяц дата планы", icon: CalendarDays, run: () => { setCalendarCreateOnOpen(false); setCalendarOpen(true); } },
    { id: "new-event", label: "Добавить событие", description: "Запланировать личное событие", category: "Действие", keywords: "календарь встреча", icon: CalendarPlus, run: () => { setCalendarCreateOnOpen(true); setCalendarOpen(true); } },
    { id: "group", label: "Сменить группу", description: "Найти расписание другой группы ВлГУ", category: "Действие", keywords: "институт выбрать группу", icon: UsersRound, run: () => setGroupPickerOpen(true) },
    ...(selectedGroup ? [
      { id: "compare", label: "Сравнить группы", description: "Сопоставить расписания двух групп", category: "Действие", keywords: "пары сравнение", icon: GitCompareArrows, run: () => setComparisonOpen(true) },
      { id: "teachers", label: "Расписание преподавателя", description: "Поиск преподавателя ВлГУ и его пары", category: "Действие", keywords: "преподаватель препод фио", icon: GraduationCap, run: () => { setTeacherSheetQuery(""); setTeacherSheetOpen(true); } }
    ] : []),
    { id: "refresh", label: "Обновить расписание", description: "Проверить свежие данные ВлГУ", category: "Действие", keywords: "синхронизация сеть", icon: RefreshCw, run: () => { void refreshSchedule(); } },
    { id: "theme", label: "Сменить тему", description: "Открыть галерею оформления", category: "Действие", keywords: "цвета дизайн", icon: Palette, run: () => setThemeSheetOpen(true) }
  ];

  const resetScreenGesture = useCallback(() => {
    const view = contentScrollRef.current?.querySelector<HTMLElement>(".view-stack");
    if (view?.style.transform) {
      view.style.transition = "transform 220ms cubic-bezier(.2,.8,.2,1)";
      view.style.transform = "";
    }
  }, []);

  function beginScreenGesture(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    screenGestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX - rect.left,
      startY: event.clientY,
      viewportWidth: rect.width,
      deltaX: 0,
      deltaY: 0,
      axis: "pending",
      blocked: screenSwipeBlocked(event.target)
    };
  }

  function moveScreenGesture(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = screenGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    gesture.deltaX = event.clientX - rect.left - gesture.startX;
    gesture.deltaY = event.clientY - gesture.startY;

    if (gesture.axis === "pending" && Math.max(Math.abs(gesture.deltaX), Math.abs(gesture.deltaY)) >= 9) {
      gesture.axis = Math.abs(gesture.deltaX) > Math.abs(gesture.deltaY) * 1.08 ? "horizontal" : "vertical";
    }
    if (gesture.axis === "horizontal" && !gesture.blocked) {
      if (event.cancelable) event.preventDefault();
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const view = event.currentTarget.querySelector<HTMLElement>(".view-stack");
      if (view) {
        view.style.transition = "none";
        const distance = Math.sign(gesture.deltaX) * Math.min(28, Math.abs(gesture.deltaX) * .16);
        view.style.transform = `translate3d(${distance}px,0,0)`;
      }
    } else if (gesture.axis === "vertical") {
      resetScreenGesture();
    }
  }

  function finishScreenGesture(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = screenGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    screenGestureRef.current = null;
    resetScreenGesture();
    if (gesture.axis !== "horizontal" || gesture.blocked) return;

    if (Math.abs(gesture.deltaX) > 18) suppressGestureClickUntilRef.current = performance.now() + 320;
    const action = resolveScreenSwipe({
      activeTab,
      startX: gesture.startX,
      viewportWidth: gesture.viewportWidth,
      deltaX: gesture.deltaX,
      deltaY: gesture.deltaY
    });
    if (action?.kind === "tab") navigateToTab(action.tab);
    if (action?.kind === "day") shiftSelectedDay(action.offset);
  }

  function cancelScreenGesture() {
    screenGestureRef.current = null;
    resetScreenGesture();
  }

  function suppressClickAfterGesture(event: ReactMouseEvent<HTMLDivElement>) {
    if (performance.now() >= suppressGestureClickUntilRef.current) return;
    event.preventDefault();
    event.stopPropagation();
  }

  useLayoutEffect(() => {
    const container = contentScrollRef.current;
    const activeScroller = tabScrollContainer(activeTab, container);
    if (activeScroller) activeScroller.scrollTop = tabScrollPositionsRef.current[activeTab];
  }, [activeTab]);

  useLayoutEffect(() => {
    if (!tabMotion.id || tabMotion.to !== activeTab) return;
    const container = contentScrollRef.current;
    const view = container?.querySelector<HTMLElement>(":scope > .view-stack, :scope > .notes-loading");
    if (!view || typeof view.animate !== "function") return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const desktop = window.matchMedia("(min-width: 960px) and (min-height: 600px)").matches;
    const lightweight = document.documentElement.dataset.visualQuality === "lite";
    const offset = desktop ? lightweight ? 20 : 32 : lightweight ? 16 : 26;
    const direction = tabMotion.direction === "forward" ? 1 : -1;
    const keyframes: Keyframe[] = reducedMotion
      ? [{ opacity: 0.62 }, { opacity: 1 }]
      : [
          { opacity: 0.48, transform: `translate3d(${offset * direction}px, 0, 0)` },
          { opacity: 0.9, transform: `translate3d(${offset * direction * 0.12}px, 0, 0)`, offset: 0.72 },
          { opacity: 1, transform: "translate3d(0, 0, 0)" }
        ];
    const animation = view.animate(keyframes, {
      duration: reducedMotion ? 100 : lightweight ? 300 : desktop ? 380 : 360,
      easing: "cubic-bezier(.16, 1, .3, 1)",
      fill: "both"
    });
    animation.id = `tab-view-enter-${tabMotion.direction}`;
    animation.onfinish = () => animation.cancel();
    return () => {
      animation.onfinish = null;
      animation.cancel();
    };
  }, [activeTab, tabMotion, NotesView]);

  const nextLabel = isSelectedToday ? "Сегодня новых пар нет" : "В этот день новых пар нет";
  const displayLessons = todayLessons;
  const hasStudyCalendar = Boolean(groupStudyCalendar(selectedGroup?.nrec));
  const isLoading = status === "loading" && !schedule && !hasStudyCalendar;
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const prepare = () => {
      if (!navigator.serviceWorker.controller || timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (navigator.onLine) void primeUniversityScheduleCache().catch(() => undefined);
      }, 3000);
    };
    prepare();
    navigator.serviceWorker.addEventListener("controllerchange", prepare);
    window.addEventListener("online", prepare);
    return () => {
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener("controllerchange", prepare);
      window.removeEventListener("online", prepare);
    };
  }, []);
  const isScheduleUnavailable = !schedule && (hasStudyCalendar
    || status === "checking-without-cache" || status === "error-without-cache");
  const hasLoadedLessons = Boolean(schedule?.allLessons.length);
  const lightHero = themeId === "custom"
    ? customTheme.mode === "light"
    : Boolean(THEMES.find((theme) => theme.id === themeId)?.isLight);

  return (
    <main className="app-shell">
      <section className="phone-frame" data-sidebar-collapsed={desktopSidebarCollapsed ? "true" : "false"} aria-label={`${selectedGroup?.name ?? "ВлГУ"} расписание`} inert={comparisonOpen || teacherSheetOpen || undefined}>
        <div className="ambient-grid" />
        <div className="light-sweep" />
        <MotionScene />
        <Header
          group={selectedGroup}
          currentWeek={currentWeek}
          datedScheduleLabel={datedScheduleLabel}
          status={status}
          refreshedAt={schedule?.fetchedAt}
          onRefresh={() => refreshSchedule()}
          onThemeOpen={() => setThemeSheetOpen(true)}
          onGroupOpen={() => setGroupPickerOpen(true)}
          onCommandOpen={() => setCommandPaletteOpen(true)}
          sidebarCollapsed={desktopSidebarCollapsed}
          onToggleSidebar={() => setDesktopSidebarCollapsed((collapsed) => {
            const next = !collapsed;
            try { localStorage.setItem("lad.desktop-nav-collapsed", String(next)); } catch { /* Optional preference. */ }
            return next;
          })}
        />

        <div
          className="content-scroll"
          ref={contentScrollRef}
          data-active-tab={activeTab}
          data-tab-motion-id={tabMotion.id}
          data-tab-motion-direction={tabMotion.direction}
          onPointerDownCapture={beginScreenGesture}
          onPointerMoveCapture={moveScreenGesture}
          onPointerUpCapture={finishScreenGesture}
          onPointerCancelCapture={cancelScreenGesture}
          onClickCapture={suppressClickAfterGesture}
        >
          {freshness?.warn && (activeTab === "today" || activeTab === "week") && (
            <p className={`freshness-banner level-${freshness.level}`} role="status">
              <TriangleAlert size={14} aria-hidden="true" />
              <span>
                <strong>{freshness.title}</strong>
                {freshness.detail && <small>{freshness.detail}</small>}
              </span>
            </p>
          )}

          {isLoading && (activeTab === "today" || activeTab === "week") && <SkeletonView light={lightHero} />}

          {isScheduleUnavailable && (activeTab === "today" || activeTab === "week") && (
            <ScheduleAvailabilityView checking={status === "loading" || status === "checking-without-cache"} scheduleBusy={status === "loading" || status === "checking-without-cache" || status === "hydrating-from-cache"} groupNrec={selectedGroup?.nrec} selectedDateKey={selectedDateKey} onRetry={() => refreshSchedule()} onGroupOpen={() => setGroupPickerOpen(true)} onRestore={lastAvailableGroupRef.current ? () => selectGroup(lastAvailableGroupRef.current!) : undefined}
              onOpenPeriodDate={(date) => { pickScheduleDate(new Date(`${date}T12:00:00`)); setCalendarCreateOnOpen(false); setCalendarOpen(true); }} />
          )}

          {!isLoading && !isScheduleUnavailable && activeTab === "today" && (
            <TodayView
              getLessonChoice={getLessonChoice}
              onChooseLesson={chooseLesson}
              heroSubject={heroSubject}
              heroVisual={lightHero ? HERO_VISUAL_LIGHT : HERO_VISUAL_DARK}
              scheduleLessons={schedule?.allLessons ?? []}
              lightHero={lightHero}
              heroRoom={heroRoom}
              heroTime={heroTime}
              heroStart={heroStart}
              heroChange={heroChange}
              heroMode={heroMode}
              progress={progress}
              remaining={remaining}
              completedCount={completedCount}
              dayCompleted={dayCompleted}
              hasLoadedLessons={hasLoadedLessons}
              current={current}
              next={next}
              nextStudyDay={nextStudyDay}
              nextLabel={nextLabel}
              lessons={displayLessons}
              weekMode={selectedWeekMode}
              selectedDate={selectedDate}
              isSelectedToday={isSelectedToday}
              isSelectedPast={isSelectedPast}
              now={nowDate}
              notes={openNotes}
              groupNrec={selectedGroup?.nrec}
              focusNote={focusNote}
              onToggleNote={smartNotes.toggleNote}
              onOpenNotes={() => navigateToTab("notes")}
              onOpenCalendar={() => { setCalendarCreateOnOpen(false); setCalendarOpen(true); }}
              onAddEvent={() => { setCalendarCreateOnOpen(true); setCalendarOpen(true); }}
              onSelectDate={pickScheduleDate}
              onShiftDate={shiftSelectedDay}
              onOpenWeek={() => navigateToTab("week")}
              motionDirection={dayMotionDirection}
              onCreateLessonNote={openLessonComposer}
              outsideSchedulePeriod={outsideSchedulePeriod}
              scheduleValidFrom={schedule?.validFrom}
              scheduleValidThrough={schedule?.validThrough}
              schedulePeriodEstimated={schedule?.periodEstimated}
              savedScheduleDate={schedule?.allLessons.reduce((latest, lesson) => lesson.date && lesson.date > latest ? lesson.date : latest, "")}
            />
          )}

          {!isLoading && !isScheduleUnavailable && activeTab === "week" && (
            <WeekView
              getLessonChoice={getLessonChoice}
              onChooseLesson={chooseLesson}
              lessons={schedule?.allLessons ?? []}
              weekMode={weekMode}
              weekOverride={weekOverride}
              setWeekOverride={setWeekOverride}
              selectedDate={selectedDate}
              notes={openNotes}
              groupNrec={selectedGroup?.nrec}
              onToggleNote={smartNotes.toggleNote}
              onOpenCalendar={() => { setCalendarCreateOnOpen(false); setCalendarOpen(true); }}
              onSelectDate={showScheduleDate}
              onCompareGroups={() => setComparisonOpen(true)}
              onOpenTeachers={(query = "") => {
                setTeacherSheetQuery(query);
                setTeacherSheetOpen(true);
              }}
              onCreateLessonNote={openLessonComposer}
              validFrom={schedule?.validFrom}
              validThrough={schedule?.validThrough}
            />
          )}

          {isScheduleUnavailable && activeTab === "week" && selectedGroup && (
            <div className="week-teacher-actions">
              <CompareGroupsButton onClick={() => setComparisonOpen(true)} />
              <TeachersButton onClick={() => { setTeacherSheetQuery(""); setTeacherSheetOpen(true); }} />
            </div>
          )}

          {activeTab === "notes" && (
            NotesView ? (
              <NotesView
                visualSrc={lightHero ? HERO_VISUAL_LIGHT : HERO_VISUAL_DARK}
                notes={smartNotes.notes}
                folders={smartNotes.folders}
                lessons={schedule?.allLessons ?? []}
                ready={smartNotes.ready}
                storageStatus={smartNotes.storageStatus}
                onRetryStorage={smartNotes.retryStorage}
                weekMode={currentWeek}
                calendarRequestToken={calendarRequestToken}
                composerRequest={composerRequest}
                classifyDraft={smartNotes.classifyDraft}
                onCreate={smartNotes.createNote}
                onCreateFolder={smartNotes.createFolder}
                onDelete={smartNotes.deleteNote}
                onDeleteFolder={smartNotes.deleteFolder}
                onReorder={smartNotes.reorderNotes}
                onToggle={smartNotes.toggleNote}
                onTogglePinned={smartNotes.togglePinned}
                onUpdate={smartNotes.updateNote}
                onCalendarRequestHandled={() => setCalendarRequestToken(0)}
                onComposerRequestHandled={() => setComposerRequest(null)}
                onOpenSettings={() => navigateToTab("settings")}
                urlComposeAllowed={Boolean(selectedGroup) && !groupPickerOpen}
              />
            ) : notesViewLoadFailed ? (
              <section className="notes-loading notes-load-error" role="alert">
                <p>Не удалось открыть записи</p>
                <button type="button" onClick={() => {
                  setNotesViewLoadFailed(false);
                  void loadNotesView().then((Component) => {
                    setNotesView(() => Component);
                    setNotesViewLoadFailed(false);
                  }).catch(() => setNotesViewLoadFailed(true));
                }}>Повторить</button>
              </section>
            ) : (
              <section className="notes-loading notes-chunk-loading" aria-label="Открываем записи" role="status">
                <NotebookPen size={22} aria-hidden="true" />
                <span>Открываем записи</span>
              </section>
            )
          )}

          {activeTab === "settings" && (
            <SettingsView
              settings={settings}
              notice={notice}
              capability={notificationCapability}
              busy={notificationBusy}
              onEnable={enableReminders}
              onTest={testNotification}
              onMinutes={updateReminderMinutes}
              schedule={schedule}
              themeId={themeId}
              customThemeName={customTheme.name}
              onThemeOpen={() => setThemeSheetOpen(true)}
              notes={smartNotes.notes}
              notesReady={smartNotes.ready}
              notesStorageStatus={smartNotes.storageStatus}
              folderStorageStatus={smartNotes.folderStorageStatus}
              onImportNotes={smartNotes.importNotes}
              folders={smartNotes.folders}
            />
          )}
        </div>

        <BottomNav activeTab={activeTab} navPulseKey={navPulseKey} onTabChange={navigateToTab} sidebarCollapsed={desktopSidebarCollapsed} />
        {comparisonOpen && selectedGroup && <Suspense fallback={createPortal(
          <div className="comparison-backdrop"><section className="comparison-sheet" role="dialog" aria-label="Открываем сравнение">
            <header className="comparison-header"><div><h2>Сравнить группы</h2></div>
              <button type="button" className="comparison-icon" onClick={() => setComparisonOpen(false)} aria-label="Закрыть сравнение" title="Закрыть"><X size={21} /></button>
            </header><p className="comparison-empty" role="status">Открываем сравнение...</p>
          </section></div>, document.body)}>
          <LazyScheduleComparisonSheet group={selectedGroup} schedule={schedule} initialDate={selectedDate}
            getLessonChoice={getLessonChoice} onClose={() => setComparisonOpen(false)} />
        </Suspense>}
        {teacherSheetOpen && <Suspense fallback={createPortal(
          <div className="teacher-backdrop"><section className="teacher-sheet" role="dialog" aria-label="Открываем преподавателей">
            <header className="teacher-header"><div><h2>Преподаватель</h2></div>
              <button type="button" className="teacher-icon" onClick={() => setTeacherSheetOpen(false)} aria-label="Закрыть" title="Закрыть"><X size={21} /></button>
            </header><p className="teacher-empty" role="status">Открываем поиск...</p>
          </section></div>, document.body)}>
          <LazyTeacherScheduleSheet
            quickLabels={uniqueTeacherLabelsFromLessons(schedule?.allLessons ?? [], weekMode, getLessonChoice)}
            initialQuery={teacherSheetQuery}
            onClose={() => setTeacherSheetOpen(false)}
          />
        </Suspense>}
        {calendarOpen && (
          <Suspense fallback={null}>
            <LazySmartCalendarSheet
              lessons={schedule?.allLessons ?? []}
              getLessonChoice={getLessonChoice}
              scheduleAvailable={Boolean(schedule)}
              scheduleValidFrom={schedule?.validFrom}
              scheduleValidThrough={schedule?.validThrough}
              groupNrec={selectedGroup?.nrec}
              notes={smartNotes.notes}
              open={calendarOpen}
              initialCreateEvent={calendarCreateOnOpen}
              weekMode={currentWeek}
              initialDate={selectedDate}
              onClose={() => { setCalendarOpen(false); setCalendarCreateOnOpen(false); }}
              onCreateForDate={openComposerForDate}
              onOpenNote={() => navigateToTab("notes")}
              onSelectDate={showScheduleDate}
            />
          </Suspense>
        )}
        {themeSheetOpen && (
          <Suspense fallback={null}>
            <LazyThemeSheet
              currentTheme={themeId}
              customTheme={customTheme}
              open={themeSheetOpen}
              onClose={() => setThemeSheetOpen(false)}
              onCustomChange={updateCustomTheme}
              onSelect={selectTheme}
            />
          </Suspense>
        )}
        {commandPaletteOpen && (
          <Suspense fallback={null}>
            <LazyDesktopCommandPalette
              open={commandPaletteOpen}
              commands={desktopCommands}
              onClose={() => setCommandPaletteOpen(false)}
              shortcutLabel={typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K"}
            />
          </Suspense>
        )}
        <GroupPickerSheet
          open={groupPickerOpen}
          selectedGroup={selectedGroup}
          onClose={() => selectedGroup && setGroupPickerOpen(false)}
          onSelect={selectGroup}
        />
      </section>
    </main>
  );
}

interface HeaderProps {
  group: GroupProfile | null;
  currentWeek: WeekMode;
  datedScheduleLabel?: "Даты" | "Сессия";
  status: ApiStatus;
  refreshedAt?: string;
  onRefresh: () => void;
  onThemeOpen: () => void;
  onGroupOpen: () => void;
  onCommandOpen: () => void;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
}

function Header({ group, currentWeek, datedScheduleLabel, status, refreshedAt, onRefresh, onThemeOpen, onGroupOpen, onCommandOpen, sidebarCollapsed, onToggleSidebar }: HeaderProps) {
  const isBusy = status === "loading" || status === "checking-without-cache" || status === "refreshing";
  const connectionState = status === "stale" || status === "error-without-cache" ? "offline" : isBusy ? "syncing" : "ready";
  const badge = groupBadgeParts(group?.name ?? "ВлГУ");
  const groupName = group?.name ?? "Выберите группу";
  const titleParts = /^(.+)(-\d+[А-Яа-яA-Za-z]*)$/.exec(groupName);

  return (
    <header className="topbar" data-sync-status={status}>
      <button className="desktop-sidebar-toggle" type="button" onClick={onToggleSidebar}
        data-collapsed={sidebarCollapsed}
        aria-label={sidebarCollapsed ? "Развернуть навигацию" : "Свернуть навигацию"}
        title={sidebarCollapsed ? "Развернуть навигацию" : "Свернуть навигацию"}>
        <span className="desktop-sidebar-toggle-glyph" aria-hidden="true">
          <PanelLeftOpen className="is-open" size={19} />
          <PanelLeftClose className="is-close" size={19} />
        </span>
      </button>
      <button className="brand brand-button" type="button" onClick={onGroupOpen} aria-label={group ? `Сменить группу. Сейчас ${group.name}` : "Выбрать группу"}>
        <span className="brand-mark group-brand-mark" data-visual={group?.visualKey ?? "institute-0"} aria-hidden="true">
          <strong>{badge.prefix}</strong>
          {badge.suffix && <small>{badge.suffix}</small>}
        </span>
        <div>
          <h1 aria-label={groupName}>{titleParts ? <><span aria-hidden="true">{titleParts[1]}</span><wbr aria-hidden="true" /><span className="group-title-suffix" aria-hidden="true">{titleParts[2]}</span></> : groupName}</h1>
          <p>{group?.instituteShortName ?? "ВлГУ"}</p>
        </div>
        <ChevronDown className="brand-chevron" size={17} />
      </button>

      <div className="header-actions">
        <button className="week-chip" type="button" onClick={onRefresh} aria-label="Обновить расписание">
          {/* Иконка календаря убрана: рядом стоит само слово «Числ.»/«Знам.»,
              а место в шапке нужнее названию группы. */}
          <span>{datedScheduleLabel ?? formatWeekChip(currentWeek)}</span>
          <i className={`week-chip-health ${connectionState}`} title={syncStatusText(status, refreshedAt)} aria-hidden="true" />
          <RefreshCw className={isBusy ? "spin" : ""} size={16} />
        </button>
        <button className="desktop-command-trigger" type="button" onClick={onCommandOpen} aria-label="Быстрый переход" title="Быстрый переход" aria-keyshortcuts="Control+K Meta+K">
          <Search size={17} aria-hidden="true" />
          <span>Поиск</span>
          <kbd>{typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K"}</kbd>
        </button>
        <button className="header-icon-button" type="button" onClick={onThemeOpen} aria-label="Сменить тему" title="Сменить тему" data-testid="open-theme-picker">
          <Palette size={20} />
        </button>
      </div>

      <div className="sync-line">
        <span>{group?.instituteName ?? "Владимирский государственный университет"}</span>
        <span
          className={`sync-status sync-status-${status}`}
          aria-live="polite"
          title={status === "stale" ? "ВлГУ временно не отвечает. Показано последнее сохранённое расписание." : undefined}
        >
          {syncStatusText(status, refreshedAt)}
        </span>
      </div>
    </header>
  );
}

type LessonChoiceResolver = (lesson: LessonSlot, mode: WeekMode) => SubgroupChoice;
type LessonChoiceSetter = (lesson: LessonSlot, mode: WeekMode, choice: number | "all") => void;

function TodayView({
  getLessonChoice,
  onChooseLesson,
  heroSubject,
  heroVisual,
  scheduleLessons,
  lightHero,
  heroRoom,
  heroTime,
  heroStart,
  heroChange,
  heroMode,
  progress,
  remaining,
  completedCount,
  dayCompleted,
  hasLoadedLessons,
  current,
  next,
  nextStudyDay,
  nextLabel,
  lessons,
  weekMode,
  selectedDate,
  isSelectedToday,
  isSelectedPast,
  now,
  notes,
  groupNrec,
  focusNote,
  onToggleNote,
  onOpenNotes,
  onOpenCalendar,
  onAddEvent,
  onSelectDate,
  onShiftDate,
  onOpenWeek,
  motionDirection,
  onCreateLessonNote,
  outsideSchedulePeriod,
  scheduleValidFrom,
  scheduleValidThrough,
  schedulePeriodEstimated,
  savedScheduleDate
}: {
  getLessonChoice: LessonChoiceResolver;
  onChooseLesson: LessonChoiceSetter;
  heroSubject: string;
  heroVisual: string;
  scheduleLessons: LessonSlot[];
  lightHero: boolean;
  heroRoom: string;
  heroTime: string;
  heroStart: string;
  heroChange: string | null;
  heroMode: HeroMode;
  progress: number;
  remaining: number;
  completedCount: number;
  dayCompleted: boolean;
  hasLoadedLessons: boolean;
  current?: LessonSlot;
  next?: LessonSlot;
  nextStudyDay: NextStudyDay | null;
  nextLabel: string;
  lessons: LessonSlot[];
  weekMode: WeekMode;
  selectedDate: Date;
  isSelectedToday: boolean;
  isSelectedPast: boolean;
  now: Date;
  notes: SmartNote[];
  groupNrec?: string;
  focusNote?: SmartNote;
  onToggleNote: (noteId: string) => void;
  onOpenNotes: () => void;
  onOpenCalendar: () => void;
  onAddEvent: () => void;
  onSelectDate: (date: Date) => void;
  onShiftDate: (offset: -1 | 1) => void;
  onOpenWeek: () => void;
  motionDirection: "forward" | "backward" | null;
  onCreateLessonNote: (lesson: LessonSlot, date: Date, intent: "note" | "homework") => void;
  outsideSchedulePeriod: boolean;
  scheduleValidFrom?: string;
  scheduleValidThrough?: string;
  schedulePeriodEstimated?: boolean;
  savedScheduleDate?: string;
}) {
  const titleClass = heroSubject.length > 38 ? "dense-title" : heroSubject.length > 24 ? "compact-title" : "";
  const personalEvents = usePersonalEvents();
  const selectedPersonalEvents = personalEventsOnDate(personalEvents, selectedDate);
  const minutesToNext = next && isSelectedToday ? minutesUntilStart(next, now) : 0;
  const nextView = next ? lessonView(next, getLessonChoice(next, weekMode), weekMode) : null;
  const desktopWeekLoads = useMemo(
    () => buildWeekLoads(scheduleLessons, weekMode, scheduleValidFrom, scheduleValidThrough, selectedDate),
    [scheduleLessons, weekMode, scheduleValidFrom, scheduleValidThrough, selectedDate]
  );
  const upcomingWeekMode = nextStudyDay ? weekModeForDate(nextStudyDay.date, weekMode, selectedDate) : weekMode;
  const orderedDayLessons = [...lessons].sort((left, right) => minutesFromTime(left.start) - minutesFromTime(right.start));
  const studyMinutes = orderedDayLessons.reduce((total, lesson) => lesson.end
    ? total + Math.max(0, minutesFromTime(lesson.end) - minutesFromTime(lesson.start))
    : total, 0);
  const freeWindows = orderedDayLessons.slice(1).reduce((total, lesson, index) => {
    const previous = orderedDayLessons[index];
    if (!previous.end) return total;
    const minutes = Math.max(0, minutesFromTime(lesson.start) - minutesFromTime(previous.end));
    return minutes > 0 ? { count: total.count + 1, minutes: total.minutes + minutes } : total;
  }, { count: 0, minutes: 0 });
  const freeWindowLabel = freeWindows.count === 1
    ? "1 окно"
    : freeWindows.count > 1 && freeWindows.count < 5 ? `${freeWindows.count} окна` : `${freeWindows.count} окон`;
  const firstDayLesson = orderedDayLessons[0];
  const lastDayLesson = orderedDayLessons[orderedDayLessons.length - 1];
  const dayTimeRange = firstDayLesson && lastDayLesson
    ? `${firstDayLesson.start} - ${lastDayLesson.end ?? lastDayLesson.start}`
    : "Без занятий";
  const hero = heroCopy({
    mode: heroMode,
    isSelectedToday,
    lessonProgress: progress,
    minutesToNext,
    minutesRemaining: remaining,
    nextStart: heroMode === "unconfirmed" ? heroStart : next?.start,
    completedCount,
    lessonCount: lessons.length,
    nextStudyDayLabel: nextStudyDay ? `${nextStudyDay.dayName}, ${nextStudyDay.firstLesson.start}` : undefined,
    hasLoadedLessons,
    formatDuration
  });
  const calendarDay = selectedDate.getDate();
  const calendarMonth = new Intl.DateTimeFormat("ru-RU", { month: "short" }).format(selectedDate).replace(".", "");
  const calendarLabel = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long" }).format(selectedDate);
  const dateEyebrow = relativeDayLabel(selectedDate, now);
  const dateCopyRef = useRef<HTMLSpanElement>(null);
  const dateKey = dateKeyFromDate(selectedDate);

  useLayoutEffect(() => {
    if (!motionDirection || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = dateCopyRef.current?.animate([
      { opacity: .6 },
      { opacity: 1 }
    ], { duration: 220, easing: "ease-out" });
    return () => animation?.cancel();
  }, [dateKey, motionDirection]);

  function moveDay(offset: number) {
    onShiftDate(offset > 0 ? 1 : -1);
  }

  return (
    <div className="view-stack today-view">
      <div className={`today-primary${selectedPersonalEvents.length ? " has-personal-events" : ""}${!outsideSchedulePeriod ? " has-day-summary" : ""}`}>
        <div className="today-date-navigator">
          <button className="date-step" type="button" onClick={() => moveDay(-1)} aria-label="Предыдущий день"><ChevronLeft size={21} /></button>
          <button
            className="today-date-launch"
            type="button"
            onClick={onOpenCalendar}
            aria-label={`Открыть календарь: ${calendarLabel}`}
            data-testid="today-calendar-launch"
          >
            <span className="today-date-tile" aria-hidden="true">
              <small>{calendarMonth}</small>
              <strong>{calendarDay}</strong>
            </span>
            <span className="today-date-copy" ref={dateCopyRef}>
              <small><CalendarDays size={14} /> {dateEyebrow}</small>
              <strong>{calendarLabel}</strong>
            </span>
          </button>
          <button className="date-step" type="button" onClick={() => moveDay(1)} aria-label="Следующий день"><ChevronRight size={21} /></button>
        </div>

        {selectedPersonalEvents.length > 0 && <section className="personal-day-events" aria-label="Личные события">
          {selectedPersonalEvents.map((event) => <button type="button" key={event.id} onClick={onOpenCalendar}>
            <CalendarDays size={18} /><span><strong>{event.title}</strong><small>{new Date(event.start).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}–{new Date(event.end).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}{event.location ? ` · ${event.location}` : ""}</small></span><ChevronRight size={18} />
          </button>)}
        </section>}
        {outsideSchedulePeriod ? (
          <section className="schedule-period-empty" role="status">
            <CalendarDays size={27} aria-hidden="true" />
            <h2>На эту дату расписание не подтверждено</h2>
            <p>{schedulePeriodEstimated
              ? "Есть только расписание этого семестра. Для выбранной даты пары пока не подтверждены."
              : `Расписание действует с ${scheduleValidFrom ? formatScheduleDate(scheduleValidFrom) : "начала семестра"} по ${scheduleValidThrough ? formatScheduleDate(scheduleValidThrough) : "конец семестра"}. Выбери дату в его пределах или другую группу.`}</p>
            <button type="button" onClick={() => {
              if (savedScheduleDate) onSelectDate(new Date(`${savedScheduleDate}T12:00:00`));
              else onOpenCalendar();
            }}>{savedScheduleDate ? "Открыть сохранённые занятия" : "Выбрать дату"} <ChevronRight size={17} /></button>
          </section>
        ) : <section className={`hero-card mode-${heroMode} ${titleClass} ${dayCompleted ? "completed-day" : ""} ${lightHero ? "light-hero" : ""}`}>
          <div className="hero-visual-stage" aria-hidden="true">
            <HeroPicture
              variant={heroVariantFromLight(lightHero)}
              className="hero-visual hero-visual-backdrop"
              alt=""
              ariaHidden
              fetchPriority="high"
            />
            <HeroPicture
              variant={heroVariantFromLight(lightHero)}
              className="hero-visual hero-visual-fit"
              alt=""
              ariaHidden
              fetchPriority="high"
            />
          </div>
          <div className="hero-sigil" aria-hidden="true">
            <span>{hero.sigilLabel}</span>
            <strong>{hero.sigilValue}</strong>
          </div>
          {hero.status && (
            <div className="status-pill">
              <span className={hero.status.live ? "live-dot" : "idle-dot"} />
              {hero.status.copy}
            </div>
          )}
          <h2>{heroSubject}</h2>
          <div className="hero-meta">
            <span>{heroChange && current && getLessonChoice(current, weekMode) !== "all" ? <Video size={21} /> : <MapPin size={21} />} {heroRoom}</span>
            <span><Clock3 size={21} /> {heroTime}</span>
          </div>
          {heroChange && <p className="lesson-change hero-change">{heroChange}</p>}

          {hero.showProgressRow && (
            <div className="progress-row" aria-label="Прогресс пары">
              <div className="progress-track">
                <span style={{ width: `${progress}%` }} />
              </div>
              <div className="progress-copy">
                <strong>{hero.progressTitle}</strong>
              </div>
            </div>
          )}
        </section>}

        {!outsideSchedulePeriod && <section className="today-day-summary" aria-label="Итоги дня">
          <header>
            <strong>Итоги дня</strong>
            <span>{dayTimeRange}</span>
          </header>
          <div className="today-day-summary-grid">
            <div><small>Занятия</small><strong>{lessons.length ? formatLessonCount(lessons.length) : "Нет"}</strong></div>
            <div><small>Учебное время</small><strong>{studyMinutes ? formatDuration(studyMinutes) : "-"}</strong></div>
            <div aria-label={`Свободные окна: ${freeWindows.minutes ? `${freeWindowLabel}, ${formatDuration(freeWindows.minutes)}` : "нет"}`}>
              <small>Окна</small>
              <strong>{freeWindows.minutes ? `${freeWindows.count} · ${formatDuration(freeWindows.minutes)}` : "Нет"}</strong>
            </div>
          </div>
        </section>}
      </div>

      <div className="today-detail-scroll">
        <button className="today-add-event" type="button" onClick={onAddEvent}>
          <CalendarPlus size={20} aria-hidden="true" />
          <span>Добавить событие</span>
          <ChevronRight size={19} aria-hidden="true" />
        </button>
        {!outsideSchedulePeriod && (!lessons.length || (dayCompleted && isSelectedToday)) && nextStudyDay && hasLoadedLessons && (
          <section className="upcoming-study" aria-label="Следующий учебный день">
            <button className="upcoming-day-launch" type="button" onClick={() => onSelectDate(nextStudyDay.date)}>
              <span>
                <small>Следующий учебный день</small>
                <strong>{new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long" }).format(nextStudyDay.date)}</strong>
              </span>
              <ChevronRight size={20} aria-hidden="true" />
            </button>
            <div className="upcoming-lessons">
              {nextStudyDay.lessons.slice(0, 3).map((lesson) => {
                const view = lessonView(lesson, getLessonChoice(lesson, upcomingWeekMode), upcomingWeekMode);
                return <div className="upcoming-lesson" key={lesson.id}>
                  <time>{lesson.start}</time>
                  <span><strong>{view.subject}</strong>{view.room && <small>{view.room}</small>}</span>
                </div>;
              })}
            </div>
          </section>
        )}
        {focusNote && (
          <button className="focus-note-card" type="button" onClick={onOpenNotes}>
            <span className="focus-note-icon"><BookCheck size={22} /></span>
            <span>
              <small>{focusNote.subjectLabel ? "К ближайшей паре" : focusNote.topic ?? focusNote.space}</small>
              <strong>{focusNote.title}</strong>
              <i>{[focusNote.subjectLabel, focusNote.dueLabel].filter(Boolean).join(" · ") || "Открыть запись"}</i>
            </span>
            <ChevronRight size={20} />
          </button>
        )}

        {current && (
          <section className="next-card">
            <div className="next-icon"><Waves size={28} /></div>
            <div>
              <span>Следующая пара</span>
              <strong>{nextView?.subject ?? nextLabel}</strong>
              {next && <small><Clock3 size={14} /> {lessonTimeLabel(next)}</small>}
              {nextView?.room && <small><MapPin size={14} /> {nextView.room}</small>}
            </div>
          </section>
        )}

        {!outsideSchedulePeriod && <Timeline
          lessons={lessons}
          current={current}
          next={next}
          now={now}
          selectedDate={selectedDate}
          isSelectedToday={isSelectedToday}
          isSelectedPast={isSelectedPast}
          notes={notes}
          groupNrec={groupNrec}
          onToggleNote={onToggleNote}
          onCreateLessonNote={onCreateLessonNote}
          getLessonChoice={getLessonChoice}
          onChooseLesson={onChooseLesson}
          selectedWeekMode={weekMode}
        />}
      </div>

      <TodayWeekPreview
        days={desktopWeekLoads}
        selectedDate={selectedDate}
        weekMode={weekMode}
        getLessonChoice={getLessonChoice}
        onSelectDate={onSelectDate}
        onOpenWeek={onOpenWeek}
      />
    </div>
  );
}

function TodayWeekPreview({
  days,
  selectedDate,
  weekMode,
  getLessonChoice,
  onSelectDate,
  onOpenWeek
}: {
  days: WeekDayLoad[];
  selectedDate: Date;
  weekMode: WeekMode;
  getLessonChoice: LessonChoiceResolver;
  onSelectDate: (date: Date) => void;
  onOpenWeek: () => void;
}) {
  const selectedKey = dateKeyFromDate(selectedDate);
  const weekCount = days.reduce((sum, day) => sum + day.count, 0);
  const confirmedDays = days.filter((day) => !day.outsidePeriod);
  const lessonMinutes = days.reduce((sum, day) => sum + day.lessons.reduce((daySum, lesson) => (
    lesson.end ? daySum + Math.max(0, minutesFromTime(lesson.end) - minutesFromTime(lesson.start)) : daySum
  ), 0), 0);
  const busiestDay = confirmedDays.reduce<WeekDayLoad | null>((best, day) => day.count > (best?.count ?? 0) ? day : best, null);
  const freeDays = confirmedDays.filter((day) => day.count === 0).length;
  const range = days.length
    ? `${WEEK_DATE_FORMATTER.format(days[0].date)} - ${WEEK_DATE_FORMATTER.format(days[days.length - 1].date)}`
    : "";

  return (
    <section className="today-week-preview" aria-label="Расписание на неделю">
      <header>
        <div>
          <small>Учебная неделя · {range}</small>
          <strong>{formatLessonCount(weekCount)}</strong>
        </div>
        <button type="button" onClick={onOpenWeek} aria-label="Открыть полное расписание на неделю">
          Вся неделя <ChevronRight size={16} aria-hidden="true" />
        </button>
      </header>
      <div className="today-week-days">
        {days.map((day) => {
          const dayKey = dateKeyFromDate(day.date);
          const active = dayKey === selectedKey;
          const previewLessons = day.lessons.slice(0, 2);
          const hiddenLessonCount = day.lessons.length - previewLessons.length;
          return (
            <button
              className={`today-week-day${active ? " active" : ""}${day.outsidePeriod ? " outside" : ""}`}
              data-date={dayKey}
              key={dayKey}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectDate(day.date)}
            >
              <span className="today-week-day-head">
                <span className="today-week-date">
                  <strong>{day.short}</strong>
                  <small>{day.date.getDate()}</small>
                </span>
                <strong className="today-week-load">{day.outsidePeriod ? "—" : formatLessonCount(day.count)}</strong>
              </span>
              <span className="today-week-day-copy">
                <strong>{day.dayName}</strong>
                {day.outsidePeriod ? <span className="today-week-empty">Даты не подтверждены</span> : previewLessons.length ? (
                  <span className="today-week-lessons">{previewLessons.map((lesson) => {
                    const view = lessonView(lesson, getLessonChoice(lesson, weekMode), weekMode);
                    const meta = [view.room, view.kind, view.teacher].filter(Boolean).join(" · ");
                    return <span className="today-week-lesson" key={lesson.id}>
                      <time>{lesson.start}{lesson.end ? `-${lesson.end}` : ""}</time>
                      <span>{view.subject}</span>
                      {meta && <small className="today-week-lesson-meta" title={meta}>{meta}</small>}
                    </span>;
                  })}{hiddenLessonCount > 0 && <small className="today-week-more">+ ещё {formatLessonCount(hiddenLessonCount)}</small>}</span>
                ) : (
                  <span className="today-week-empty">Свободный день</span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <footer className="today-week-summary" aria-label="Итоги учебной недели">
        <div><Clock3 size={18} aria-hidden="true" /><span><small>Время занятий</small><strong>{weekCount ? formatDuration(lessonMinutes) : "Нет данных"}</strong></span></div>
        <div><Activity size={18} aria-hidden="true" /><span><small>Самый плотный день</small><strong>{busiestDay ? `${busiestDay.dayName}, ${formatLessonCount(busiestDay.count)}` : "Нет занятий"}</strong></span></div>
        <div><CalendarDays size={18} aria-hidden="true" /><span><small>Свободные дни</small><strong>{freeDays ? `${freeDays} ${freeDays === 1 ? "день" : freeDays < 5 ? "дня" : "дней"}` : "Нет"}</strong></span></div>
      </footer>
    </section>
  );
}

function Timeline({
  lessons,
  current,
  next,
  now,
  selectedDate,
  isSelectedToday,
  isSelectedPast,
  notes,
  groupNrec,
  onToggleNote,
  onCreateLessonNote,
  getLessonChoice,
  onChooseLesson,
  selectedWeekMode
}: {
  lessons: LessonSlot[];
  current?: LessonSlot;
  next?: LessonSlot;
  now: Date;
  selectedDate: Date;
  isSelectedToday: boolean;
  isSelectedPast: boolean;
  notes: SmartNote[];
  groupNrec?: string;
  onToggleNote: (noteId: string) => void;
  onCreateLessonNote: (lesson: LessonSlot, date: Date, intent: "note" | "homework") => void;
  getLessonChoice: LessonChoiceResolver;
  onChooseLesson: LessonChoiceSetter;
  selectedWeekMode: WeekMode;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!lessons.length) return null;

  const completedCount = isSelectedPast
    ? lessons.filter(hasConfirmedLessonTime).length
    : isSelectedToday
      ? lessons.filter((lesson) => lessonTimingState(lesson, now) === "past").length
      : 0;
  const timelineLabel = isSelectedToday
    ? "Сегодня"
    : new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" }).format(selectedDate).replace(".", "");

  return (
    <section className="timeline-card">
      <div className="timeline-summary">
        <div>
          <span>{timelineLabel}</span>
          <strong>{isSelectedToday || isSelectedPast ? `${completedCount}/${lessons.length} пройдено` : `Занятий: ${lessons.length}`}</strong>
        </div>
        <p>{dayTimeLabel(lessons)}</p>
      </div>
      {lessons.map((lesson, index) => {
        // Перерыв рисуется там, где он и происходит — между парами. Раньше окна
        // были сведены в отдельную строку наверху, и день не читался как форма:
        // непонятно, где он плотный, а где можно выдохнуть.
        const previous = lessons[index - 1];
        const gapMinutes = previous && hasConfirmedLessonTime(previous) && hasConfirmedLessonTime(lesson)
          ? minutesFromTime(lesson.start) - minutesFromTime(previous.end)
          : 0;
        const showGap = gapMinutes >= MIN_STUDY_WINDOW;

        return (
        <Fragment key={lesson.id}>
        {showGap && (
          <p className="timeline-gap" aria-label={`Перерыв ${formatDuration(gapMinutes)}`}>
            <span>{formatDuration(gapMinutes)}</span>
          </p>
        )}
        <LessonRow
          key={lesson.id}
          lesson={lesson}
          isCurrent={lesson.id === current?.id}
          isNext={lesson.id === next?.id}
          isPast={hasConfirmedLessonTime(lesson) && (isSelectedPast || (isSelectedToday && lessonTimingState(lesson, now) === "past"))}
          isExpanded={expandedId === lesson.id}
          onToggle={() => setExpandedId((value) => (value === lesson.id ? null : lesson.id))}
          linkedNotes={notesLinkedToLesson(lessonWithSelectedVariant(lesson, getLessonChoice(lesson, selectedWeekMode)), notes, selectedDate, groupNrec)}
          onToggleNote={onToggleNote}
          onCreateNote={(intent) => onCreateLessonNote(lesson, selectedDate, intent)}
          choice={getLessonChoice(lesson, selectedWeekMode)}
          onChoose={(choice) => onChooseLesson(lesson, selectedWeekMode, choice)}
          weekMode={selectedWeekMode}
          groupNrec={groupNrec}
          dateKey={dateKeyFromDate(selectedDate)}
          index={index}
        />
        </Fragment>
        );
      })}
    </section>
  );
}

function LessonRow({
  lesson,
  isCurrent,
  isNext,
  isPast,
  isExpanded,
  onToggle,
  linkedNotes,
  onToggleNote,
  onCreateNote,
  choice,
  onChoose,
  weekMode,
  groupNrec,
  dateKey,
  index
}: {
  lesson: LessonSlot;
  isCurrent?: boolean;
  isNext?: boolean;
  isPast?: boolean;
  isExpanded: boolean;
  onToggle: () => void;
  linkedNotes: SmartNote[];
  onToggleNote: (noteId: string) => void;
  onCreateNote: (intent: "note" | "homework") => void;
  choice: SubgroupChoice;
  onChoose: (choice: number | "all") => void;
  weekMode: WeekMode;
  groupNrec?: string;
  dateKey: string;
  index: number;
}) {
  const rowRef = useRef<HTMLElement>(null);
  const view = lessonView(lesson, choice, weekMode);
  const change = lessonChangeMessage(groupNrec, dateKey, lesson, choice);

  function handleToggle() {
    const willExpand = !isExpanded;
    onToggle();
    if (!willExpand) return;

    window.setTimeout(() => {
      const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
      rowRef.current?.scrollIntoView({ block: "center", behavior });
    }, 70);
  }

  return (
    <article
      ref={rowRef}
      className={`lesson-row ${isCurrent ? "current" : ""} ${isNext ? "next" : ""} ${isPast ? "past" : ""} ${isExpanded ? "expanded" : ""}`}
      style={{ animationDelay: `${index * 55}ms` }}
    >
      <button type="button" className="lesson-row-button" onClick={handleToggle} aria-expanded={isExpanded}>
        <span className="lesson-time">
          <strong>{lesson.start}</strong>
          {lesson.end ? <span>{lesson.end}</span> : <ClockAlert size={14} aria-label="Время уточняется" />}
        </span>
        <span className="route-dot" aria-hidden="true" />
        <span className="lesson-title">{view.subject}</span>
        {(change || lesson.timeStatus === "unconfirmed") && <span className="lesson-change lesson-row-change">
          {[change, lesson.timeStatus === "unconfirmed" ? "Время уточняется" : undefined].filter(Boolean).join(" · ")}
        </span>}
        <span className="lesson-place">
          {change && choice !== "all" ? <Video size={16} /> : <MapPin size={16} />}
          {change && choice !== "all" ? "Дистант" : view.room || "Аудитория уточняется"}
          {view.kind ? <span>{view.kind}</span> : null}
          {(lesson.variants?.length ?? 0) > 1 && <span className="lesson-choice-hint">{formatVariantCount(lesson.variants?.length ?? 0)} · выбрать</span>}
        </span>
        <span className="row-end" aria-hidden="true">
          {isCurrent && <span className="row-chip">Сейчас</span>}
          {linkedNotes.length > 0 && <span className="lesson-note-count"><BookCheck size={14} /> {linkedNotes.length}</span>}
          {!isCurrent && linkedNotes.length === 0 && <ChevronRight className="row-chevron" size={20} />}
        </span>
      </button>
      {isExpanded && (
        <div className="lesson-detail">
          <span>{lesson.date ? formatScheduleDate(lesson.date) : formatWeekMode(weekMode)}</span>
          {lesson.variants && lesson.variants.length > 1 ? (
            <LessonVariantPicker lesson={lesson} choice={choice} onChoose={onChoose} />
          ) : view.teacher ? <span>{view.teacher}</span> : null}
          <div className="lesson-note-actions" aria-label="Добавить к паре">
            <button type="button" onClick={() => onCreateNote("note")}><NotebookPen size={16} /> Записка</button>
            <button type="button" onClick={() => onCreateNote("homework")}><BookCheck size={16} /> ДЗ</button>
          </div>
          {linkedNotes.length > 0 && (
            <div className="lesson-linked-notes">
              <strong><BookCheck size={15} /> Связано с предметом</strong>
              {linkedNotes.map((note) => (
                <button key={note.id} type="button" onClick={() => onToggleNote(note.id)}>
                  <span className="linked-note-check"><CheckCircle2 size={15} /></span>
                  <span>{note.title}</span>
                  {note.dueLabel && <small>{note.dueLabel}</small>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function LessonVariantPicker({ lesson, choice, onChoose }: {
  lesson: LessonSlot;
  choice: SubgroupChoice;
  onChoose: (choice: number | "all") => void;
}) {
  if (!lesson.variants || lesson.variants.length < 2) return null;
  return (
    <div className="lesson-variants" role="group" aria-label="Выбрать свою пару">
      <strong className="lesson-variants-label">Какая у тебя пара?</strong>
      {lesson.variants.map((variant, index) => (
        <button
          className={`lesson-variant ${choice === index ? "chosen" : ""}`}
          key={`${variant.rawText}-${index}`}
          type="button"
          aria-pressed={choice === index}
          onClick={() => onChoose(index)}
        >
          <strong>{variant.subject}</strong>
          <span>{[variant.room, variant.kind, variant.teacher].filter(Boolean).join(" · ")}</span>
        </button>
      ))}
      <button className="lesson-variants-all" type="button" aria-pressed={choice === "all"} onClick={() => onChoose("all")}>Показать все варианты</button>
    </div>
  );
}

interface WeekDayLoad {
  count: number;
  date: Date;
  dayName: string;
  lessons: LessonSlot[];
  outsidePeriod: boolean;
  short: string;
}

function buildWeekLoads(lessons: LessonSlot[], weekMode: WeekMode, validFrom?: string, validThrough?: string, baseDate = new Date()): WeekDayLoad[] {
  const weekStart = weekStartForMode(weekMode, baseDate);
  return WEEK_DAYS.map((dayName, index) => {
    const date = dateForWeekDay(index + 1, weekStart);
    const dateKey = dateKeyFromDate(date);
    const dayLessons = selectDayLessons(lessons, index + 1, weekMode, date);
    return {
      count: dayLessons.length,
      date,
      dayName,
      lessons: dayLessons,
      outsidePeriod: Boolean(validFrom && validThrough && (dateKey < validFrom || dateKey > validThrough)),
      short: WEEK_DAYS_SHORT[index]
    };
  });
}

function CompareGroupsButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="week-compare-button" onClick={onClick}>
    <span><GitCompareArrows size={19} aria-hidden="true" />Сравнить группы</span><ChevronRight size={18} aria-hidden="true" />
  </button>;
}

function TeachersButton({ onClick }: { onClick: () => void }) {
  return <button type="button" className="week-compare-button week-teachers-button" onClick={onClick}>
    <span><GraduationCap size={19} aria-hidden="true" />Расписание преподавателя</span><ChevronRight size={18} aria-hidden="true" />
  </button>;
}

function uniqueTeacherLabelsFromLessons(
  lessons: LessonSlot[],
  weekMode: WeekMode,
  getLessonChoice: LessonChoiceResolver
) {
  const labels: string[] = [];
  for (const lesson of lessons) {
    const view = lessonView(lesson, getLessonChoice(lesson, weekMode), weekMode);
    if (view.teacher) labels.push(view.teacher);
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of labels) {
    for (const part of raw.split(" / ")) {
      const label = part.trim();
      if (!label || seen.has(label)) continue;
      seen.add(label);
      result.push(label);
    }
  }
  return result.slice(0, 12);
}

function WeekLessonActions({ lesson, date, weekMode, choice, linkedNotes, onChooseLesson, onCreateLessonNote, onToggleNote }: {
  lesson: LessonSlot;
  date: Date;
  weekMode: WeekMode;
  choice: SubgroupChoice;
  linkedNotes: SmartNote[];
  onChooseLesson: LessonChoiceSetter;
  onCreateLessonNote: (lesson: LessonSlot, date: Date, intent: "note" | "homework") => void;
  onToggleNote: (noteId: string) => void;
}) {
  return <div className="mini-lesson-actions desktop-week-actions">
    {(lesson.variants?.length ?? 0) > 1 && <LessonVariantPicker lesson={lesson} choice={choice} onChoose={(nextChoice) => onChooseLesson(lesson, weekMode, nextChoice)} />}
    <button type="button" onClick={() => onCreateLessonNote(lesson, date, "note")}><NotebookPen size={15} /> Записка</button>
    <button type="button" onClick={() => onCreateLessonNote(lesson, date, "homework")}><BookCheck size={15} /> Добавить ДЗ</button>
    {linkedNotes.map((note) => (
      <button className="mini-linked-note" key={note.id} type="button" onClick={() => onToggleNote(note.id)} aria-label={`Отметить выполненным: ${note.title}`}>
        <CheckCircle2 size={14} /> <span>{note.title}</span>
      </button>
    ))}
  </div>;
}

function DesktopWeekCalendarBoard({ dayLoads, todayKey, weekMode, getLessonChoice, onChooseLesson, notes, groupNrec, onToggleNote, onSelectDate, onCreateLessonNote, expandedLessonId, setExpandedLessonId, personalEvents }: {
  dayLoads: WeekDayLoad[];
  todayKey: string;
  weekMode: WeekMode;
  getLessonChoice: LessonChoiceResolver;
  onChooseLesson: LessonChoiceSetter;
  notes: SmartNote[];
  groupNrec?: string;
  onToggleNote: (noteId: string) => void;
  onSelectDate: (date: Date) => void;
  onCreateLessonNote: (lesson: LessonSlot, date: Date, intent: "note" | "homework") => void;
  expandedLessonId: string | null;
  setExpandedLessonId: (lessonId: string | null) => void;
  personalEvents: PersonalEvent[];
}) {
  const entries = dayLoads.flatMap((day) => day.lessons.map((lesson) => ({ day, lesson })));
  const lessonStarts = entries.map(({ lesson }) => minutesFromTime(lesson.start));
  const lessonEnds = entries.map(({ lesson }) => lesson.end ? minutesFromTime(lesson.end) : minutesFromTime(lesson.start) + 60);
  const rangeStart = Math.floor(Math.min(...lessonStarts) / 60) * 60;
  const rangeEnd = Math.ceil(Math.max(...lessonEnds) / 60) * 60;
  const slotCount = Math.max(6, (rangeEnd - rangeStart) / 10);
  const selected = entries.find(({ day, lesson }) => expandedLessonId === `${dateKeyFromDate(day.date)}-${lesson.id}`);
  const personalEventsByDay = dayLoads.map((day) => personalEventsOnDate(personalEvents, day.date));
  const hourLabels = Array.from({ length: Math.ceil(slotCount / 6) }, (_, index) => rangeStart + index * 60);
  const gridRows = `repeat(${slotCount}, minmax(0, 1fr))`;

  return (
    <section className="desktop-week-calendar" aria-label="Расписание недели по времени">
      <div className="desktop-week-calendar-head">
        <div className="desktop-week-time-head"><Clock3 size={15} aria-hidden="true" /><span>Время</span></div>
        {dayLoads.map((day) => {
          const isToday = dateKeyFromDate(day.date) === todayKey;
          const outsidePeriod = day.outsidePeriod;
          return <button className={`desktop-week-day-head ${isToday ? "current-day" : ""}`} type="button" key={day.dayName} onClick={() => onSelectDate(day.date)} aria-label={`Открыть расписание: ${day.dayName}`}>
            <span className="desktop-week-date-tile">{String(day.date.getDate()).padStart(2, "0")}</span>
            <span className="desktop-week-day-copy"><strong>{day.dayName}</strong><small>{isToday ? "Сегодня" : WEEK_DATE_FORMATTER.format(day.date).replace(".", "")}</small></span>
            <span className="desktop-week-day-count">{day.count ? formatLessonCount(day.count) : outsidePeriod ? "нет данных" : "без пар"}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>;
        })}
      </div>

      <div className="desktop-week-calendar-body">
        <div className="desktop-week-time-axis" style={{ gridTemplateRows: gridRows }} aria-hidden="true">
          {hourLabels.map((minute) => <span key={minute} style={{ gridRow: `${Math.floor((minute - rangeStart) / 10) + 1} / span 6` }}>{`${String(Math.floor(minute / 60)).padStart(2, "0")}:00`}</span>)}
        </div>
        {dayLoads.map((day) => {
          const dayKey = dateKeyFromDate(day.date);
          const isToday = dayKey === todayKey;
          return <div className={`desktop-week-lane ${isToday ? "current-day" : ""}`} key={day.dayName} style={{ gridTemplateRows: gridRows }}>
            {hourLabels.map((minute) => <span className="desktop-week-hour-mark" key={minute} style={{ gridRow: `${Math.floor((minute - rangeStart) / 10) + 1} / span 1` }} aria-hidden="true" />)}
            {!day.lessons.length && <p className="desktop-week-empty">{day.outsidePeriod ? "Расписание не действует на эту дату" : "Занятий нет"}</p>}
            {day.lessons.map((lesson) => {
              const choice = getLessonChoice(lesson, weekMode);
              const selectedLesson = lessonWithSelectedVariant(lesson, choice);
              const linkedNotes = notesLinkedToLesson(selectedLesson, notes, day.date, groupNrec);
              const view = lessonView(lesson, choice, weekMode);
              const expanded = expandedLessonId === `${dayKey}-${lesson.id}`;
              const start = minutesFromTime(lesson.start);
              const end = lesson.end ? minutesFromTime(lesson.end) : start + 60;
              const startRow = Math.max(1, Math.floor((start - rangeStart) / 10) + 1);
              const endRow = Math.min(slotCount + 1, Math.max(startRow + 2, Math.ceil((end - rangeStart) / 10) + 1));
              const change = lessonChangeMessage(groupNrec, dayKey, lesson, choice);
              return <button
                className={`desktop-week-lesson ${expanded ? "selected" : ""} ${change ? "has-change" : ""}`}
                key={lesson.id}
                type="button"
                style={{ gridRow: `${startRow} / ${endRow}` }}
                aria-expanded={expanded}
                onClick={() => setExpandedLessonId(expanded ? null : `${dayKey}-${lesson.id}`)}
              >
                <span className="desktop-week-lesson-time">{lesson.end ? `${lesson.start}-${lesson.end}` : `${lesson.start} · время уточняется`}</span>
                <strong>{view.subject}</strong>
                <span className="desktop-week-lesson-meta">{[change && choice !== "all" ? "Дистант" : view.room, view.kind].filter(Boolean).join(" · ") || "ВлГУ"}</span>
                <span className="desktop-week-lesson-teacher">{view.teacher || "Преподаватель не указан"}</span>
                {(lesson.variants?.length ?? 0) > 1 && <span className="desktop-week-variant">{formatVariantCount(lesson.variants?.length ?? 0)}</span>}
                {linkedNotes.length > 0 && <span className="desktop-week-note-count"><BookCheck size={12} aria-hidden="true" />{linkedNotes.length}</span>}
              </button>;
            })}
          </div>;
        })}
      </div>

      {personalEventsByDay.some((events) => events.length > 0) && <div className="desktop-week-personal" aria-label="Личные события недели">
        <div className="desktop-week-personal-label"><CalendarDays size={15} aria-hidden="true" /><span>Личные события</span></div>
        {personalEventsByDay.map((events, index) => <div className="desktop-week-personal-day" key={dayLoads[index].dayName}>
          {events.map((event) => <button type="button" key={event.id} onClick={() => onSelectDate(dayLoads[index].date)}>
            <strong>{event.title}</strong>
            <span>{`${formatPersonalEventTime(event.start)}-${formatPersonalEventTime(event.end)}${event.location ? ` · ${event.location}` : ""}`}</span>
          </button>)}
        </div>)}
      </div>}

      {selected && (() => {
        const { day, lesson } = selected;
        const choice = getLessonChoice(lesson, weekMode);
        const linkedNotes = notesLinkedToLesson(lessonWithSelectedVariant(lesson, choice), notes, day.date, groupNrec);
        const view = lessonView(lesson, choice, weekMode);
        return <section className="desktop-week-selection" aria-live="polite" aria-label={`Выбрана пара: ${view.subject}`}>
          <div className="desktop-week-selection-copy"><span>{day.dayName} · {WEEK_DATE_FORMATTER.format(day.date)}</span><strong>{view.subject}</strong><small>{lessonTimeLabel(lesson)} · {[view.room, view.kind, view.teacher].filter(Boolean).join(" · ") || "ВлГУ"}</small></div>
          <WeekLessonActions lesson={lesson} date={day.date} weekMode={weekMode} choice={choice} linkedNotes={linkedNotes} onChooseLesson={onChooseLesson} onCreateLessonNote={onCreateLessonNote} onToggleNote={onToggleNote} />
        </section>;
      })()}
    </section>
  );
}

function formatPersonalEventTime(value: string) {
  return new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function WeekView({
  getLessonChoice,
  onChooseLesson,
  lessons,
  weekMode,
  weekOverride,
  setWeekOverride,
  selectedDate,
  validFrom,
  validThrough,
  notes,
  groupNrec,
  onToggleNote,
  onOpenCalendar,
  onCompareGroups,
  onOpenTeachers,
  onSelectDate,
  onCreateLessonNote
}: {
  getLessonChoice: LessonChoiceResolver;
  onChooseLesson: LessonChoiceSetter;
  lessons: LessonSlot[];
  weekMode: WeekMode;
  weekOverride: WeekMode | "current";
  setWeekOverride: (mode: WeekMode | "current") => void;
  selectedDate: Date;
  validFrom?: string;
  validThrough?: string;
  notes: SmartNote[];
  groupNrec?: string;
  onToggleNote: (noteId: string) => void;
  onOpenCalendar: () => void;
  onCompareGroups: () => void;
  onOpenTeachers: (query?: string) => void;
  onSelectDate: (date: Date) => void;
  onCreateLessonNote: (lesson: LessonSlot, date: Date, intent: "note" | "homework") => void;
}) {
  const [expandedLessonId, setExpandedLessonId] = useState<string | null>(null);
  const [loadMapOpen, setLoadMapOpen] = useState(() => window.matchMedia("(min-width: 960px) and (min-height: 600px)").matches);
  const personalEvents = usePersonalEvents();
  useEffect(() => {
    const media = window.matchMedia("(min-width: 960px) and (min-height: 600px)");
    const onChange = () => setLoadMapOpen(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  useEffect(() => {
    if (hasDatedLessons(lessons)) return;
    const raw: string[] = [];
    for (const lesson of lessons) {
      const view = lessonView(lesson, getLessonChoice(lesson, weekMode), weekMode);
      if (view.teacher) raw.push(view.teacher);
    }
    prefetchTeacherFullNames(uniqueTeacherLabels(raw));
  }, [lessons, weekMode, getLessonChoice]);
  if (hasDatedLessons(lessons)) {
    return <SessionScheduleView lessons={lessons} notes={notes} groupNrec={groupNrec} getLessonChoice={getLessonChoice} onChooseLesson={onChooseLesson} onToggleNote={onToggleNote} onOpenCalendar={onOpenCalendar} onCompareGroups={onCompareGroups} onOpenTeachers={onOpenTeachers} onCreateLessonNote={onCreateLessonNote} onSelectDate={onSelectDate} validFrom={validFrom} validThrough={validThrough} />;
  }

  const dayLoads = buildWeekLoads(lessons, weekMode, validFrom, validThrough);
  const totalLessons = dayLoads.reduce((sum, day) => sum + day.count, 0);
  const noVerifiedDays = dayLoads.every((day) => day.outsidePeriod);
  const partialWeek = !noVerifiedDays && dayLoads.some((day) => day.outsidePeriod);
  const todayKey = dateKeyFromDate(new Date());
  const selectedDateKey = dateKeyFromDate(selectedDate);
  const weekRange = `${WEEK_DATE_FORMATTER.format(dayLoads[0].date)} – ${WEEK_DATE_FORMATTER.format(dayLoads[dayLoads.length - 1].date)}`;

  return (
    <div className="view-stack week-view">
      <div className="week-overview">
        <section className="week-toolbar week-primary-toolbar">
          <div className="week-toolbar-copy">
            <span><Activity size={13} /> Расписание</span>
            <h2>Неделя</h2>
            <p>{weekRange} · {noVerifiedDays ? "нет данных" : partialWeek ? `${formatLessonCount(totalLessons)} · частично` : formatLessonCount(totalLessons)}</p>
          </div>
          <button className="week-calendar-button" type="button" onClick={onOpenCalendar} aria-label="Открыть календарь расписания" title="Календарь">
            <CalendarDays size={22} />
          </button>
        </section>

        <div className="week-teacher-actions">
          <CompareGroupsButton onClick={onCompareGroups} />
          <TeachersButton onClick={() => onOpenTeachers()} />
        </div>
        <details className="week-map-disclosure" open={loadMapOpen} onToggle={(event) => setLoadMapOpen(event.currentTarget.open)}>
          <summary><Activity size={15} aria-hidden="true" /> Карта нагрузки <ChevronDown size={17} aria-hidden="true" /></summary>
          <WeekMap dayLoads={dayLoads} selectedDateKey={selectedDateKey} onSelectDate={onSelectDate} />
        </details>

        <div className="mode-switch" role="radiogroup" aria-label="Тип недели">
          {[
            ["current", "Текущая"],
            ["numerator", "Числитель"],
            ["denominator", "Знаменатель"]
          ].map(([mode, label]) => (
            <button
              key={mode}
              className={weekOverride === mode ? "active" : ""}
              type="button"
              role="radio"
              aria-checked={weekOverride === mode}
              onClick={() => setWeekOverride(mode as WeekMode | "current")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {totalLessons > 0 && <DesktopWeekCalendarBoard
        dayLoads={dayLoads}
        todayKey={todayKey}
        weekMode={weekMode}
        getLessonChoice={getLessonChoice}
        onChooseLesson={onChooseLesson}
        notes={notes}
        groupNrec={groupNrec}
        onToggleNote={onToggleNote}
        onSelectDate={onSelectDate}
        onCreateLessonNote={onCreateLessonNote}
        expandedLessonId={expandedLessonId}
        setExpandedLessonId={setExpandedLessonId}
        personalEvents={personalEvents}
      />}

      <section className="week-list">
        {dayLoads.map((day) => {
          const isToday = dateKeyFromDate(day.date) === todayKey;
          const outsidePeriod = day.outsidePeriod;
          const dayEvents = personalEventsOnDate(personalEvents, day.date);
          return (
            <article className={`day-block ${isToday ? "current-day" : ""} ${day.count ? "" : "empty-day"}`} key={day.dayName}>
              <button className="day-title" type="button" onClick={() => onSelectDate(day.date)} aria-label={`Открыть расписание: ${day.dayName}`}>
                <div className="day-title-main">
                  <span className="day-date-tile">{String(day.date.getDate()).padStart(2, "0")}</span>
                  <div>
                    <h3>{day.dayName}</h3>
                    <small>{isToday ? "Сегодня" : WEEK_DATE_FORMATTER.format(day.date).replace(".", "")}</small>
                  </div>
                </div>
                <span>{day.count ? formatLessonCount(day.count) : outsidePeriod ? "нет данных" : "без пар"}</span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
              {day.lessons.length ? (
                day.lessons.map((lesson) => {
                  const choice = getLessonChoice(lesson, weekMode);
                  const linkedNotes = notesLinkedToLesson(lessonWithSelectedVariant(lesson, choice), notes, day.date, groupNrec);
                  const expanded = expandedLessonId === `${dateKeyFromDate(day.date)}-${lesson.id}`;
                  const view = lessonView(lesson, choice, weekMode);
                  const change = lessonChangeMessage(groupNrec, dateKeyFromDate(day.date), lesson, choice);
                  return (
                    <article className={`mini-lesson ${expanded ? "expanded" : ""}`} key={lesson.id}>
                      <button className="mini-lesson-main" type="button" onClick={() => setExpandedLessonId((value) => value === `${dateKeyFromDate(day.date)}-${lesson.id}` ? null : `${dateKeyFromDate(day.date)}-${lesson.id}`)} aria-expanded={expanded}>
                        <span className="mini-lesson-time" aria-label={lessonTimeLabel(lesson)}>
                          <time dateTime={lesson.start}>{lesson.start}</time>
                          {lesson.end ? <time dateTime={lesson.end}>{lesson.end}</time> : <ClockAlert size={14} aria-label="Время уточняется" />}
                        </span>
                        <strong>{view.subject}</strong>
                        <small className="mini-lesson-meta">
                          <span>{[change && choice !== "all" ? "Дистант" : view.room, view.kind].filter(Boolean).join(" · ") || "ВлГУ"}</span>
                          {view.teacher ? (
                            <span className="mini-lesson-teacher">{view.teacher}</span>
                          ) : <span className="mini-lesson-teacher">Преподаватель не указан</span>}
                          {(lesson.variants?.length ?? 0) > 1 && <span className="lesson-choice-hint">{formatVariantCount(lesson.variants?.length ?? 0)} · выбрать</span>}
                          {change && <span className="lesson-change">{change}</span>}
                        </small>
                        {linkedNotes.length > 0 && <span className="mini-note-badge"><BookCheck size={13} /> {linkedNotes.length}</span>}
                        <ChevronRight className="mini-lesson-chevron" size={18} aria-hidden="true" />
                      </button>
                      {expanded && (
                        <>
                          {view.teacher && (
                            <div className="mini-lesson-actions">
                              <TeacherFullName
                                label={view.teacher.split(" / ")[0]}
                                active={expanded}
                                onOpen={onOpenTeachers}
                              />
                            </div>
                          )}
                          <WeekLessonActions lesson={lesson} date={day.date} weekMode={weekMode} choice={choice} linkedNotes={linkedNotes} onChooseLesson={onChooseLesson} onCreateLessonNote={onCreateLessonNote} onToggleNote={onToggleNote} />
                        </>
                      )}
                    </article>
                  );
                })
              ) : !dayEvents.length ? (
                <p className="quiet-copy">{outsidePeriod ? "Расписание не действует на эту дату." : "В расписании на этот день занятий нет."}</p>
              ) : null}
              {dayEvents.map((event) => (
                <button className="week-personal-event" type="button" key={event.id} onClick={() => onSelectDate(day.date)} aria-label={`Открыть день: ${event.title}`}>
                  <CalendarDays size={17} aria-hidden="true" />
                  <span><strong>{event.title}</strong><small>{[new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" }).format(new Date(event.start)), event.location].filter(Boolean).join(" · ")}</small></span>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
              ))}
            </article>
          );
        })}
      </section>
    </div>
  );
}

function SessionScheduleView({ lessons, notes, groupNrec, getLessonChoice, onChooseLesson, onToggleNote, onOpenCalendar, onCompareGroups, onOpenTeachers, onCreateLessonNote, onSelectDate, validFrom, validThrough }: {
  lessons: LessonSlot[];
  notes: SmartNote[];
  groupNrec?: string;
  getLessonChoice: LessonChoiceResolver;
  onChooseLesson: LessonChoiceSetter;
  onToggleNote: (noteId: string) => void;
  onOpenCalendar: () => void;
  onCompareGroups: () => void;
  onOpenTeachers: (query?: string) => void;
  onSelectDate: (date: Date) => void;
  validFrom?: string;
  validThrough?: string;
  onCreateLessonNote: (lesson: LessonSlot, date: Date, intent: "note" | "homework") => void;
}) {
  const [expandedLessonId, setExpandedLessonId] = useState<string | null>(null);
  const todayKey = dateKeyFromDate();
  const hasClasses = lessons.some((lesson) => lesson.scheduleKind === "classes");
  const countUnit = hasClasses ? "class" : "pair";
  const upcoming = lessons.filter((lesson) => !lesson.date || lesson.date >= todayKey);
  const archived = !upcoming.length;
  const visibleLessons = [...(upcoming.length ? upcoming : lessons)].sort((a, b) => `${a.date ?? ""} ${a.start}`.localeCompare(`${b.date ?? ""} ${b.start}`, "ru"));
  const groups = visibleLessons.reduce<Array<{ key: string; title: string; lessons: LessonSlot[] }>>((items, lesson) => {
    const key = lesson.date ?? lesson.dayName;
    const existing = items.find((item) => item.key === key);
    const title = lesson.dateLabel ? `${lesson.dateLabel}` : lesson.dayName;
    if (existing) {
      existing.lessons.push(lesson);
      return items;
    }
    return [...items, { key, title, lessons: [lesson] }];
  }, []);

  return (
    <div className="view-stack week-view session-view">
      <div className="week-overview">
        <section className="week-toolbar">
          <div className="week-toolbar-copy">
            <span><Activity size={13} /> Расписание</span>
            <h2>{hasClasses ? "Занятия" : "Сессия"}</h2>
            <p className="session-summary-label">{archived ? "Архив" : "План"} · {formatLessonCount(visibleLessons.length, countUnit)}</p>
            {validFrom && validThrough && <p className="session-period-label" aria-label={`${formatScheduleDate(validFrom)} - ${formatScheduleDate(validThrough)}`}>
              <time dateTime={validFrom}>{validFrom.split("-").reverse().join(".")}</time> - <time dateTime={validThrough}>{validThrough.split("-").reverse().join(".")}</time>
            </p>}
          </div>
          <div className="week-index-visual" aria-label={`${groups.length} дат в расписании`}>
            <ShieldCheck size={18} />
            <strong>{groups.length}</strong>
            <small>дат</small>
          </div>
          <button className="week-calendar-button" type="button" onClick={onOpenCalendar} aria-label="Открыть календарь расписания" title="Календарь">
            <CalendarDays size={22} />
          </button>
        </section>

        <div className="week-teacher-actions">
          <CompareGroupsButton onClick={onCompareGroups} />
          <TeachersButton onClick={() => onOpenTeachers()} />
        </div>
        <section className="week-map session-map" aria-label={hasClasses ? "Даты занятий" : "Карта сессии"}>
          <div className="week-map-head">
            <span>{archived ? "Даты в расписании" : "Ближайшие даты"}</span>
            <strong>{formatLessonCount(visibleLessons.length, countUnit)}</strong>
          </div>
          <div className="session-map-grid">
            {groups.slice(0, 6).map((group) => (
              <button className="session-date-card" type="button" key={group.key} onClick={() => onSelectDate(new Date(`${group.key}T12:00:00`))} aria-label={`Открыть день: ${group.title}`}>
                <strong>{group.title}</strong>
                <span>{formatLessonCount(group.lessons.length, countUnit)}</span>
                {group.lessons[0] && <small aria-label={lessonTimeLabel(group.lessons[0])}>
                  <time>{group.lessons[0].start}</time>{group.lessons[0].end
                    ? <time>- {group.lessons[0].end}</time> : <ClockAlert size={14} aria-label="Время уточняется" />}
                </small>}
              </button>
            ))}
          </div>
        </section>
      </div>

      <section className="week-list">
        {groups.map((group) => (
          <article className="day-block" key={group.key}>
            <button className="day-title" type="button" onClick={() => onSelectDate(new Date(`${group.key}T12:00:00`))} aria-label={`Открыть день: ${group.title}`}>
              <h3>{group.title}</h3>
              <span>{formatLessonCount(group.lessons.length, countUnit)}</span>
            </button>
            {group.lessons.map((lesson) => {
              const lessonDate = lesson.date ? new Date(`${lesson.date}T00:00:00`) : new Date();
              const choice = getLessonChoice(lesson, "all");
              const view = lessonView(lesson, choice, "all");
              const linkedNotes = notesLinkedToLesson(lessonWithSelectedVariant(lesson, choice), notes, lessonDate, groupNrec);
              const expanded = expandedLessonId === lesson.id;
              return (
                <article className={`mini-lesson ${expanded ? "expanded" : ""}`} key={lesson.id}>
                  <button className="mini-lesson-main" type="button" onClick={() => setExpandedLessonId((value) => value === lesson.id ? null : lesson.id)} aria-expanded={expanded}>
                    <span className="mini-lesson-time" aria-label={lessonTimeLabel(lesson)}>
                      <time dateTime={lesson.start}>{lesson.start}</time>
                      {lesson.end ? <time dateTime={lesson.end}>{lesson.end}</time> : <ClockAlert size={14} aria-label="Время уточняется" />}
                    </span>
                    <strong>{view.subject}</strong>
                    <small className="mini-lesson-meta">
                      <span>{[view.room, view.kind].filter(Boolean).join(" · ") || "ВлГУ"}</span>
                      <span className="mini-lesson-teacher">{view.teacher || "Преподаватель не указан"}</span>
                      {lesson.timeStatus === "unconfirmed" && <span className="lesson-choice-hint">Время уточняется</span>}
                      {(lesson.variants?.length ?? 0) > 1 && <span className="lesson-choice-hint">{formatVariantCount(lesson.variants?.length ?? 0)} · выбрать</span>}
                    </small>
                    {linkedNotes.length > 0 && <span className="mini-note-badge"><BookCheck size={13} /> {linkedNotes.length}</span>}
                    <ChevronRight className="mini-lesson-chevron" size={18} aria-hidden="true" />
                  </button>
                  {expanded && (
                    <div className="mini-lesson-actions">
                      {(lesson.variants?.length ?? 0) > 1 && <LessonVariantPicker lesson={lesson} choice={choice} onChoose={(nextChoice) => onChooseLesson(lesson, "all", nextChoice)} />}
                      <button type="button" onClick={() => onCreateLessonNote(lesson, lessonDate, "note")}><NotebookPen size={15} /> Записка</button>
                      <button type="button" onClick={() => onCreateLessonNote(lesson, lessonDate, "homework")}><BookCheck size={15} /> Добавить ДЗ</button>
                      {linkedNotes.map((note) => (
                        <button className="mini-linked-note" key={note.id} type="button" onClick={() => onToggleNote(note.id)} aria-label={`Отметить выполненным: ${note.title}`}>
                          <CheckCircle2 size={14} /> <span>{note.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </article>
        ))}
      </section>
    </div>
  );
}

function WeekMap({ dayLoads, selectedDateKey, onSelectDate }: { dayLoads: WeekDayLoad[]; selectedDateKey: string; onSelectDate: (date: Date) => void }) {
  const maxCount = Math.max(1, ...dayLoads.map((day) => day.count));
  return (
    <section className="week-map week-rhythm" aria-label="Нагрузка по дням недели">
      <div className="week-rhythm-grid">
        {dayLoads.map((day) => {
          const dayKey = dateKeyFromDate(day.date);
          const active = dayKey === selectedDateKey;
          return (
          <button
            type="button"
            className={`week-rhythm-day ${active ? "active" : ""}`}
            key={day.dayName}
            data-date={dayKey}
            onClick={() => onSelectDate(day.date)}
            aria-label={`Открыть ${day.dayName}: ${day.count ? formatLessonCount(day.count) : day.outsidePeriod ? "нет данных" : "без пар"}`}
            aria-current={active ? "date" : undefined}
          >
            <span className="week-rhythm-meter" aria-hidden="true">
              <i style={{ height: day.count ? `${Math.max(16, Math.round((day.count / maxCount) * 100))}%` : "3px" }} />
              <b style={{ width: day.count ? `${Math.max(16, Math.round((day.count / maxCount) * 100))}%` : "3px" }} />
            </span>
            <strong>{day.short}</strong>
            <span className="week-rhythm-date">{WEEK_DATE_FORMATTER.format(day.date).replace(".", "")}</span>
            <small>{day.outsidePeriod ? "·" : day.count}</small>
          </button>
        );
        })}
      </div>
    </section>
  );
}

function personalBackupSignature({ notes, folders, events, drafts }: {
  notes: SmartNote[]; folders: NoteFolder[]; events: PersonalEvent[]; drafts: NoteDraft[];
}) {
  const byId = <T extends { id: string }>(items: T[]) => [...items].sort((a, b) => a.id.localeCompare(b.id));
  return backupSignature({ notes: byId(notes), folders: byId(folders.filter((folder) => !folder.system)), events: byId(events), drafts: byId(drafts) });
}

async function readPersonalBackup() {
  const [notes, folders, drafts] = await Promise.all([
    loadNotesWithStatus({ repairMirror: false }),
    loadFoldersWithStatus({ repairMirror: false }),
    loadDraftsWithStatus()
  ]);
  const calendar = readPersonalEventsWithStatus();
  return {
    data: { notes: notes.notes, folders: folders.folders, events: calendar.events, drafts: drafts.drafts },
    complete: [notes.status, folders.status, drafts.status].every((status) => status === "database") && calendar.complete
  };
}

function SettingsView({
  settings,
  notice,
  capability,
  busy,
  onEnable,
  onTest,
  onMinutes,
  schedule,
  themeId,
  customThemeName,
  onThemeOpen,
  notes,
  notesReady,
  notesStorageStatus,
  folderStorageStatus,
  folders,
  onImportNotes
}: {
  settings: ReminderSettings;
  notice: string;
  capability: NotificationCapability;
  busy: boolean;
  onEnable: () => void;
  onTest: () => void;
  onMinutes: (minutes: number) => void;
  schedule: ScheduleState | null;
  themeId: ThemeId;
  customThemeName: string;
  onThemeOpen: () => void;
  notes: SmartNote[];
  notesReady: boolean;
  notesStorageStatus: NotesLoadStatus;
  folderStorageStatus: NotesLoadStatus;
  folders: NoteFolder[];
  onImportNotes: (notes: SmartNote[], folders?: NoteFolder[]) => Promise<number>;
}) {
  const activeTheme = THEMES.find((theme) => theme.id === themeId) ?? THEMES[0];
  const activeThemeName = themeId === "custom" ? customThemeName || "Своя тема" : activeTheme.name;
  const importInputRef = useRef<HTMLInputElement>(null);
  const [backupNotice, setBackupNotice] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [pendingBackupSignature, setPendingBackupSignature] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<NoteDraft[]>([]);
  const [draftsStatus, setDraftsStatus] = useState<NotesLoadStatus | "loading">("loading");
  const personalEvents = usePersonalEvents();
  useEffect(() => {
    let active = true;
    void loadDraftsWithStatus().then((loaded) => {
      if (!active) return;
      setDrafts(loaded.drafts);
      setDraftsStatus(loaded.status);
    });
    return () => { active = false; };
  }, []);
  const currentBackupSignature = useMemo(
    () => personalBackupSignature({ notes, folders, events: personalEvents, drafts }),
    [notes, folders, personalEvents, drafts]
  );
  const backupLoading = !notesReady || draftsStatus === "loading";
  const canConfirmBackup = !backupLoading && notesStorageStatus === "database"
    && folderStorageStatus === "database" && draftsStatus === "database";
  const backupComplete = canConfirmBackup && readPersonalEventsWithStatus().complete;
  const backupMade = backupComplete && readBackupMade(currentBackupSignature);
  const [importBusy, setImportBusy] = useState(false);
  async function exportBackup() {
    setBackupBusy(true);
    setPendingBackupSignature(null);
    try {
      const { data, complete } = await readPersonalBackup();
      if (!data.notes.length && !data.events.length && !data.drafts.length && !data.folders.some((folder) => !folder.system)) {
        setBackupNotice(complete ? "Пока нечего экспортировать." : "Не удалось прочитать личные данные. Попробуй ещё раз.");
        return;
      }
      downloadNotesBackup(data.notes, data.folders, data.events, data.drafts, complete);
      setPendingBackupSignature(complete ? personalBackupSignature(data) : null);
      setBackupNotice(complete
        ? "Проверь, что файл сохранился в «Файлах» или загрузках, затем подтверди ниже."
        : "Скачана частичная копия: в неё вошли только доступные данные. Не удаляй приложение.");
    } catch {
      setBackupNotice("Не удалось начать экспорт. Попробуйте ещё раз.");
    } finally {
      setBackupBusy(false);
    }
  }

  async function confirmBackup(signature: string) {
    setBackupBusy(true);
    try {
      const { data, complete } = await readPersonalBackup();
      if (!complete || signature !== personalBackupSignature(data)) {
        setBackupNotice("Данные изменились или недоступны. Создай новую копию перед удалением приложения.");
        return;
      }
      setBackupNotice(markBackupMade(signature)
        ? "Копия подтверждена. Храните файл отдельно от приложения."
        : "Файл сохранён, но не удалось запомнить подтверждение.");
    } catch {
      setBackupNotice("Не удалось проверить личные данные. Не удаляй приложение.");
    } finally {
      setPendingBackupSignature(null);
      setBackupBusy(false);
    }
  }

  async function importBackup(file?: File) {
    if (!file || importBusy || backupBusy) return;
    setImportBusy(true);
    let archive: ReturnType<typeof parseNotesArchive>;
    try {
      archive = parseNotesArchive(await file.text());
    } catch {
      setBackupNotice("Не удалось прочитать копию. Выбери файл, сохранённый в «Лад».");
      setImportBusy(false);
      if (importInputRef.current) importInputRef.current.value = "";
      return;
    }
    try {
      const imported = await onImportNotes(archive.notes, archive.folders);
      const calendar = importPersonalEvents(archive.events);
      const restoredDrafts = archive.drafts.length ? await importDrafts(archive.drafts) : { added: 0, conflicts: 0 };
      const loaded = await loadDraftsWithStatus();
      setDrafts(loaded.drafts);
      setDraftsStatus(loaded.status);
      setBackupNotice(`${imported ? `Добавлено или обновлено записей: ${imported}.` : "Все записи уже актуальны."}${archive.folders.length ? " Папки восстановлены; существующие сохранены." : ""} Событий добавлено: ${calendar.added}. Черновиков восстановлено: ${restoredDrafts.added}.${calendar.conflicts || restoredDrafts.conflicts ? " Разные версии сохранены отдельно." : ""}`);
    } catch {
      setBackupNotice("Импорт не завершён: устройству не удалось сохранить данные. Часть копии могла восстановиться. Сохраните исходный файл и повторите импорт после освобождения места.");
    } finally {
      setImportBusy(false);
      if (importInputRef.current) importInputRef.current.value = "";
    }
  }

  return (
    <div className="view-stack settings-view">
      <section className="settings-hero">
        <div className="settings-hero-copy">
          <div className="settings-hero-title">
            <Settings size={34} aria-hidden="true" />
            <div>
              <span className="settings-eyebrow">ЛАД ВлГУ</span>
              <h2>Настройки</h2>
            </div>
          </div>
          <p>Оформление, напоминания и управление личными данными на этом устройстве.</p>
        </div>
        <div className="settings-overview" aria-label="Состояние приложения">
          <div><Palette size={20} aria-hidden="true" /><span><small>Оформление</small><strong>{activeThemeName}</strong></span></div>
          <div><BellRing size={20} aria-hidden="true" /><span><small>Уведомления</small><strong>{capability.title}</strong></span></div>
          <div><CalendarDays size={20} aria-hidden="true" /><span><small>Расписание</small><strong>{schedule ? "Доступно офлайн" : "Нет копии"}</strong></span></div>
        </div>
      </section>

      <div className="settings-panels">
        <section className="settings-panel">
          <div className="setting-row appearance-row">
            <div>
              <span>Оформление</span>
              <strong>{activeThemeName}</strong>
            </div>
            <button type="button" className="theme-settings-button" onClick={onThemeOpen}>
              <Palette size={18} />
              Сменить
            </button>
          </div>

          <header className="settings-section-heading">
            <BellRing size={20} aria-hidden="true" />
            <div><span>УВЕДОМЛЕНИЯ</span><h3>Напоминания о парах</h3></div>
          </header>

          <div className={`capability-card ${capability.status}`}>
            <div>
              {capability.status === "available" ? <CheckCircle2 size={24} /> : capability.status === "denied" ? <ShieldAlert size={24} /> : <Info size={24} />}
            </div>
            <div>
              <span>Статус уведомлений</span>
              <strong>{capability.title}</strong>
              <p>{capability.detail}</p>
            </div>
          </div>

          <div className="setting-row">
            <div>
              <span>Напоминать за</span>
              <strong>{settings.minutesBefore} минут</strong>
            </div>
            <button type="button" onClick={onEnable} disabled={!capability.canRequestPermission && capability.status !== "available"} className="primary-action">
              <Bell size={18} />
              Включить
            </button>
          </div>

          <div className="reminder-options" aria-label="За сколько минут напоминать">
            {REMINDER_OPTIONS.map((minutes) => (
              <button
                key={minutes}
                className={settings.minutesBefore === minutes ? "active" : ""}
                type="button"
                onClick={() => onMinutes(minutes)}
              >
                {minutes} мин
              </button>
            ))}
          </div>

          <button type="button" className="test-action" onClick={onTest} disabled={busy || capability.status === "install-required" || capability.status === "unsupported" || capability.status === "denied"}>
            <Send size={18} />
            {busy ? "Отправляем..." : "Проверить уведомление"}
          </button>

          <div className="setting-row subtle">
            <div>
              <span>Расписание без интернета</span>
              <strong>{schedule ? `Сохранено ${formatUpdatedAt(schedule.fetchedAt)}` : "Пока не сохранено"}</strong>
              <small>{schedule ? "Откроется и без интернета" : "Появится после первой загрузки"}</small>
            </div>
            {schedule ? <CheckCircle2 size={24} /> : <CloudOff size={24} />}
          </div>

          {notice && <p className="notice">{notice}</p>}
        </section>

        <section className="settings-panel personal-data-panel">
          <header className="personal-data-head">
            <span className="personal-data-icon"><HardDrive size={21} /></span>
            <div>
              <span>Личное пространство</span>
              <strong>{formatNoteCount(notes.length)}</strong>
            </div>
          </header>
          <p>Записи хранятся на этом устройстве. Сохрани копию, чтобы перенести их на другой телефон или восстановить позже.</p>
          <details className="privacy-details">
            <summary>Не вижу прежние записи</summary>
            <p>Записи остаются в том приложении и браузере, где ты их создал. При смене адреса они не переносятся автоматически.</p>
            <p>Открой прежнее приложение, выбери «Настройки → Экспорт» и импортируй сохранённый файл здесь. До сохранения копии не удаляй прежнее приложение.</p>
            <p>Копия содержит сохранённые записи, фотографии и свои папки. Несохранённый текст в неё не входит.</p>
          </details>
          <div className="privacy-map" aria-label="Как приложение работает с данными">
            <div>
              <ShieldCheck size={18} />
              <span><strong>Только на устройстве</strong><small>Записи, фотографии и личные настройки.</small></span>
            </div>
            <div>
              <CloudOff size={18} />
              <span><strong>Без слежения</strong><small>Нет аккаунта, рекламы и аналитики.</small></span>
            </div>
            <div>
              <Smartphone size={18} />
              <span><strong>Работает без сети</strong><small>Ранее открытое расписание остаётся доступным.</small></span>
            </div>
          </div>
          <details className="privacy-details">
            <summary>О приложении и данных</summary>
            <p>«Лад ВлГУ» - независимое приложение для студентов. Сверяй важные изменения с официальным расписанием ВлГУ.</p>
            <p>Личные записи и фотографии не отправляются на сервер. Для их переноса сохрани копию.</p>
          </details>
          {!backupLoading && (!backupComplete || ((notes.length > 0 || personalEvents.length > 0 || drafts.length > 0 || folders.some((folder) => !folder.system)) && !backupMade)) && (
            <p className="backup-warning" role="status">
              <TriangleAlert size={14} aria-hidden="true" />
              <span>
                {backupComplete
                  ? "Нет подтверждённой копии текущих записей. Если удалить приложение, изменения без копии могут исчезнуть."
                  : "Часть личных данных не удалось проверить. Не удаляй приложение до создания полной копии."}
              </span>
            </p>
          )}
          <div className="backup-actions">
            <button type="button" onClick={() => void exportBackup()} disabled={importBusy || backupBusy || backupLoading}>
              <Download size={17} /> Экспорт
            </button>
            <button type="button" disabled={importBusy || backupBusy} onClick={() => importInputRef.current?.click()}>
              <Upload size={17} /> Импорт
            </button>
          </div>
          {pendingBackupSignature && (
            <button className="backup-confirm" type="button" disabled={backupBusy || importBusy} onClick={() => void confirmBackup(pendingBackupSignature)}>
              <CheckCircle2 size={17} /> Файл сохранён
            </button>
          )}
          <p className="backup-notice">Копия содержит записи, черновики, папки и личные события календаря.</p>
          <input
            ref={importInputRef}
            className="visually-hidden"
            type="file"
            accept="application/json,.json"
            onChange={(event) => void importBackup(event.target.files?.[0])}
            aria-label="Импортировать резервную копию записей"
          />
          {backupNotice && <p className="backup-notice" role="status">{backupNotice}</p>}
        </section>
      </div>
    </div>
  );
}

function SkeletonView({ light }: { light: boolean }) {
  return (
    <div className="view-stack" aria-label="Загрузка расписания">
      <section className={`hero-card skeleton-hero ${light ? "light-hero" : ""}`}>
        <div className="skeleton-line short" />
        <div className="skeleton-line title" />
        <div className="skeleton-line title second" />
        <div className="skeleton-line meta" />
        <div className="skeleton-line progress" />
      </section>
      <section className="timeline-card skeleton-list">
        <div className="skeleton-row" />
        <div className="skeleton-row" />
        <div className="skeleton-row" />
      </section>
    </div>
  );
}

function BottomNav({ activeTab, navPulseKey, onTabChange, sidebarCollapsed }: { activeTab: AppTab; navPulseKey: number; onTabChange: (tab: AppTab) => void; sidebarCollapsed: boolean }) {
  const navRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (navPulseKey === 0) return;
    const nav = navRef.current;
    if (!nav) return;
    nav.dataset.navReplay = String(navPulseKey);
    nav.classList.remove("nav-retap");
    void nav.offsetWidth;
    nav.classList.add("nav-retap");
  }, [navPulseKey]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const retapAnimationNames = new Set([
      "lg-nav-pill-retap",
      "lg-nav-icon-retap",
      "lg-nav-rail-retap",
      "nav-retap-pill",
      "nav-retap-icon",
      "nav-retap-rail",
      "nav-selection-prism"
    ]);
    const onAnimationEnd = (event: AnimationEvent) => {
      if (!nav.classList.contains("nav-retap")) return;
      if (!nav.contains(event.target as Node)) return;
      if (!retapAnimationNames.has(event.animationName)) return;
      nav.classList.remove("nav-retap");
    };
    nav.addEventListener("animationend", onAnimationEnd);
    return () => nav.removeEventListener("animationend", onAnimationEnd);
  }, []);

  const items = [
    { tab: "today" as const, label: "Сегодня", icon: CalendarDays },
    { tab: "week" as const, label: "Неделя", icon: Grid2X2 },
    { tab: "notes" as const, label: "Записи", icon: NotebookPen },
    { tab: "settings" as const, label: "Настройки", icon: Settings }
  ];
  const activeIndex = items.findIndex((item) => item.tab === activeTab);

  return (
    <nav
      ref={navRef}
      className="bottom-nav"
      aria-label="Основная навигация"
      data-active-index={activeIndex}
      data-nav-replay={navPulseKey || undefined}
    >
      <span className="nav-selection" aria-hidden="true">
        <i key={`${activeTab}-${navPulseKey}`} />
      </span>
      {items.map(({ tab, label, icon: Icon }) => (
        <button
          key={tab}
          className={activeTab === tab ? "active" : ""}
          data-nav-retap={activeTab === tab && navPulseKey ? String(navPulseKey) : undefined}
          type="button"
          aria-label={label}
          title={sidebarCollapsed ? label : undefined}
          onPointerDown={() => {
            if (tab === "notes") void loadNotesView().catch(() => undefined);
          }}
          onPointerEnter={() => {
            if (tab === "notes") void loadNotesView().catch(() => undefined);
          }}
          onFocus={(event) => {
            if (tab === "notes" && event.currentTarget.matches(":focus-visible")) void loadNotesView().catch(() => undefined);
          }}
          onClick={(event) => {
            event.currentTarget.blur();
            onTabChange(tab);
          }}
          aria-current={activeTab === tab ? "page" : undefined}
        >
          <span className="nav-icon" aria-hidden="true"><Icon size={23} /></span>
          <span className="nav-label">{label}</span>
        </button>
      ))}
    </nav>
  );
}

function ScheduleAvailabilityView({ checking, scheduleBusy, groupNrec, selectedDateKey, onRetry, onGroupOpen, onRestore, onOpenPeriodDate }: { checking: boolean; scheduleBusy: boolean; groupNrec?: string; selectedDateKey: string; onRetry: () => void; onGroupOpen: () => void; onRestore?: () => void; onOpenPeriodDate: (date: string) => void }) {
  return (
    <div className="view-stack unavailable-view">
    <section className="schedule-unavailable" role="status" aria-live="polite">
      <span className="schedule-unavailable-icon" aria-hidden="true">{checking ? <CalendarDays size={27} /> : <CalendarX2 size={27} />}</span>
      <span className="schedule-unavailable-copy">
        <small>{checking ? "Получаем данные ВлГУ" : "Данных для группы пока нет"}</small>
        <strong>{checking ? "Проверяем расписание" : "Расписание не получено"}</strong>
        <p>{checking ? "Предметы и время занятий появятся после получения данных." : "Для этой группы пока нет доступного расписания. Попробуй обновить данные или проверь официальный источник."}</p>
      </span>
      {onRestore && <button type="button" onClick={onRestore}>Вернуться к прошлой группе</button>}
      <button type="button" onClick={onRetry} disabled={checking}>
        <RefreshCw size={17} />
        {checking ? "Проверяем" : "Повторить"}
      </button>
      <button type="button" className="secondary" onClick={onGroupOpen}>Выбрать другую группу</button>
      <a href="https://www.vlsu.ru/studentu/raspisanie-zanjatii/" target="_blank" rel="noopener noreferrer">
        <ExternalLink size={17} /> Расписание на сайте ВлГУ
      </a>
    </section>
    <StudyCalendarPanel groupNrec={groupNrec} selectedDateKey={selectedDateKey} onOpenDate={onOpenPeriodDate} actionsDisabled={checking || scheduleBusy} />
    </div>
  );
}
