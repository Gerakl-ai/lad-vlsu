import type { LessonSlot, LessonVariant, WeekMode } from "../types";
import { autumnTeachingWeekNumber, dateKeyFromDate, vlsuWeekModeForDate } from "./academicWeek";
import { lessonAppliesToWeek, parseLessonText } from "./scheduleApi";
import { appliesToTeachingWeek } from "./teachingWeeks";

// Расчёт учебной недели живёт в academicWeek.ts, чтобы его могли использовать
// и разбор расписания, и чтение статических снимков без цикла импортов.
export { dateKeyFromDate, vlsuWeekModeForDate };

const DAY_NAME_TO_INDEX: Record<string, number> = {
  "Понедельник": 1,
  "Вторник": 2,
  "Среда": 3,
  "Четверг": 4,
  "Пятница": 5,
  "Суббота": 6,
  "Воскресенье": 7
};

const WEEK_DAY_LABELS = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];

export interface NextStudyDay {
  date: Date;
  dayIndex: number;
  dayName: string;
  isToday: boolean;
  firstLesson: LessonSlot;
  lessons: LessonSlot[];
}

export function currentDayIndex(date = new Date()) {
  const day = date.getDay();
  return day === 0 ? 7 : day;
}

const RELATIVE_DAY_FORMATTER = new Intl.RelativeTimeFormat("ru-RU", { numeric: "auto" });

export function relativeDayLabel(date: Date, today = new Date()) {
  // Compare calendar dates, not elapsed hours (midnight and DST must not shift labels).
  const stamp = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  const distance = Math.round((stamp(date) - stamp(today)) / 86_400_000);
  const label = RELATIVE_DAY_FORMATTER.format(distance, "day");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  next.setDate(next.getDate() + days);
  return next;
}

/** Keep “today” aligned after resume when the student was still following the live calendar day. */
export function anchoredScheduleDayAfterClock(selectedDate: Date, anchored: boolean, now: Date): Date | null {
  if (!anchored) return null;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return dateKeyFromDate(selectedDate) === dateKeyFromDate(today) ? null : today;
}

export function dateForWeekDay(dayIndex: number, baseDate = new Date()) {
  const monday = addDays(baseDate, 1 - currentDayIndex(baseDate));
  return addDays(monday, dayIndex - 1);
}

export function weekModeForDate(date: Date, currentMode: WeekMode, baseDate = new Date()): WeekMode {
  if (currentMode === "all") return "all";
  const targetMonday = dateForWeekDay(1, date);
  const baseMonday = dateForWeekDay(1, baseDate);
  const weekDelta = Math.round((targetMonday.getTime() - baseMonday.getTime()) / 604_800_000);
  if (Math.abs(weekDelta) % 2 === 0) return currentMode;
  return currentMode === "numerator" ? "denominator" : "numerator";
}

export function weekModeFromSnapshot(currentMode: WeekMode, snapshotAt: string | undefined, targetDate = new Date()): WeekMode {
  if (!snapshotAt) return currentMode;
  const snapshotDate = new Date(snapshotAt);
  if (Number.isNaN(snapshotDate.getTime())) return currentMode;
  return weekModeForDate(targetDate, currentMode, snapshotDate);
}

export function selectedWeekModeForDate(
  date: Date,
  currentMode: WeekMode,
  override: WeekMode | "current",
  baseDate = new Date()
): WeekMode {
  return override === "current" ? weekModeForDate(date, currentMode, baseDate) : override;
}

export function hasDatedLessons(lessons: LessonSlot[]) {
  return lessons.some((lesson) => Boolean(lesson.date));
}

export function minutesFromTime(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function nowMinutes(date = new Date()) {
  return date.getHours() * 60 + date.getMinutes();
}

export function hasConfirmedLessonTime(lesson: LessonSlot): lesson is LessonSlot & { end: string } {
  return lesson.timeStatus !== "unconfirmed" && Boolean(lesson.end);
}

export function lessonTimeLabel(lesson: Pick<LessonSlot, "start" | "end" | "timeStatus">) {
  return lesson.timeStatus === "unconfirmed" || !lesson.end
    ? `${lesson.start} · время уточняется`
    : `${lesson.start}-${lesson.end}`;
}

export function dayTimeLabel(lessons: LessonSlot[]) {
  if (!lessons.length) return "";
  return lessonTimeLabel({ start: lessons[0].start, end: lessons[lessons.length - 1].end,
    ...(lessons.some((lesson) => !hasConfirmedLessonTime(lesson)) ? { timeStatus: "unconfirmed" as const } : {}) });
}

export function lessonProgress(lesson: LessonSlot, date = new Date()) {
  if (!hasConfirmedLessonTime(lesson)) return 0;
  const start = minutesFromTime(lesson.start);
  const end = minutesFromTime(lesson.end);
  const now = nowMinutes(date);
  if (now <= start) return 0;
  if (now >= end) return 100;
  return Math.round(((now - start) / (end - start)) * 100);
}

export function minutesUntilEnd(lesson: LessonSlot, date = new Date()) {
  if (!hasConfirmedLessonTime(lesson)) return 0;
  return Math.max(0, minutesFromTime(lesson.end) - nowMinutes(date));
}

export function minutesUntilStart(lesson: LessonSlot, date = new Date()) {
  return Math.max(0, minutesFromTime(lesson.start) - nowMinutes(date));
}

export function lessonTimingState(lesson: LessonSlot, date = new Date()) {
  if (!hasConfirmedLessonTime(lesson)) return "unconfirmed";
  if (lesson.date) {
    const todayKey = dateKeyFromDate(date);
    if (lesson.date < todayKey) return "past";
    if (lesson.date > todayKey) return "future";
  }

  const today = currentDayIndex(date);
  if (!lesson.date && lesson.dayIndex < today) return "past";
  if (!lesson.date && lesson.dayIndex > today) return "future";

  const now = nowMinutes(date);
  if (now >= minutesFromTime(lesson.end)) return "past";
  if (now >= minutesFromTime(lesson.start)) return "current";
  return "future";
}

function variantAppliesToTeachingWeek(variant: LessonVariant, weekNumber: number) {
  return appliesToTeachingWeek(variant.rawText, weekNumber);
}

function lessonForTeachingWeek(lesson: LessonSlot, date: Date): LessonSlot | null {
  if (lesson.date) return lesson;
  const weekNumber = autumnTeachingWeekNumber(date);
  if (weekNumber === null) return lesson;
  const variants = lesson.variants ?? parseLessonText(lesson.rawText).variants;
  const active = variants.filter((variant) => variantAppliesToTeachingWeek(variant, weekNumber));
  if (!active.length) return null;
  if (active.length === variants.length) return lesson;
  return { ...lesson, ...parseLessonText(active.map((variant) => variant.rawText).join("\n")) };
}

export function selectDayLessons(lessons: LessonSlot[], dayIndex: number, weekMode: WeekMode, date = new Date()) {
  const targetDate = dateKeyFromDate(date);
  return lessons
    .filter((lesson) => {
      if (!lessonAppliesToWeek(lesson, weekMode)) return false;
      if (lesson.date) return lesson.date === targetDate;
      if (lesson.validFrom && targetDate < lesson.validFrom) return false;
      if (lesson.validThrough && targetDate > lesson.validThrough) return false;
      return lesson.dayIndex === dayIndex;
    })
    .map((lesson) => lessonForTeachingWeek(lesson, date))
    .filter((lesson): lesson is LessonSlot => lesson !== null)
    .sort((a, b) => a.start.localeCompare(b.start) || a.subject.localeCompare(b.subject, "ru"));
}

export function findCurrentAndNext(lessons: LessonSlot[], weekMode: WeekMode, date = new Date()) {
  const todayLessons = selectDayLessons(lessons, currentDayIndex(date), weekMode, date);
  const now = nowMinutes(date);
  const current = todayLessons.find((lesson) => hasConfirmedLessonTime(lesson) && minutesFromTime(lesson.start) <= now && now < minutesFromTime(lesson.end));
  const next = todayLessons.find((lesson) => minutesFromTime(lesson.start) > now);
  const unconfirmed = todayLessons.find((lesson) => !hasConfirmedLessonTime(lesson) && minutesFromTime(lesson.start) <= now);
  return { todayLessons, current, next, unconfirmed };
}

export function findNextStudyDay(lessons: LessonSlot[], weekMode: WeekMode, date: Date, now = new Date()): NextStudyDay | null {
  const isDated = hasDatedLessons(lessons);
  const selectedIsToday = dateKeyFromDate(date) === dateKeyFromDate(now);
  const currentMinutes = selectedIsToday ? nowMinutes(now) : -1;
  // A class that meets only every other week can next occur 14 days from today.
  const maxOffset = isDated ? 90 : 15;

  for (let offset = 0; offset < maxOffset; offset += 1) {
    const targetDate = addDays(date, offset);
    const dayIndex = currentDayIndex(targetDate);
    if (!isDated && dayIndex === 7) continue;
    const targetWeekMode = weekModeForDate(targetDate, weekMode, date);
    const dayLessons = selectDayLessons(lessons, dayIndex, targetWeekMode, targetDate);
    if (!dayLessons.length) continue;

    const firstLesson = offset === 0
      ? dayLessons.find((lesson) => minutesFromTime(lesson.start) > currentMinutes)
      : dayLessons[0];
    if (!firstLesson) continue;

    return {
      date: targetDate,
      dayIndex,
      dayName: firstLesson.dateLabel ?? WEEK_DAY_LABELS[dayIndex - 1],
      firstLesson,
      isToday: offset === 0 && selectedIsToday,
      lessons: dayLessons
    };
  }

  return null;
}

export function dayIndexFromName(dayName: string) {
  return DAY_NAME_TO_INDEX[dayName] ?? 1;
}

export function formatUpdatedAt(iso?: string) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(iso));
}

export function formatWeekMode(mode: WeekMode) {
  if (mode === "numerator") return "Числитель";
  if (mode === "denominator") return "Знаменатель";
  return "Все недели";
}
