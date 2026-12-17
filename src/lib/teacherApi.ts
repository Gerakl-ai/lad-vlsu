import { resolveVlsuApiBase, isCrossOriginApiUrl } from "./apiOrigins";
import type { ScheduleDayDto } from "./scheduleApi";
import { staticDataUrl } from "./staticData";

const REQUEST_TIMEOUT_MS = 8_000;
const PAIR_TIMES = [
  ["08:30", "10:00"],
  ["10:20", "11:50"],
  ["12:10", "13:40"],
  ["14:00", "15:30"],
  ["15:50", "17:20"],
  ["17:40", "19:10"],
  ["19:20", "20:50"]
] as const;

export interface TeacherHit {
  nrec: string;
  fio: string;
}

export interface TeacherLesson {
  id: string;
  dayName: string;
  dayIndex: number;
  pair: number;
  start: string;
  end: string;
  weekMode: "numerator" | "denominator";
  kind?: string;
  room?: string;
  groupName?: string;
  subject: string;
  rawText: string;
}

export interface TeacherSchedule {
  teacher: TeacherHit;
  weekType: 1 | 2 | null;
  lessons: TeacherLesson[];
}

interface EmployeeDto {
  Nrec?: string;
  FIO?: string;
}

interface CurrentInfoDto {
  CurrentLesson?: string;
  CurrentWeekType?: 1 | 2;
  Name?: string;
}

const DAY_INDEX: Record<string, number> = {
  понедельник: 1,
  вторник: 2,
  среда: 3,
  четверг: 4,
  пятница: 5,
  суббота: 6,
  воскресенье: 7
};

const fioCache = new Map<string, string | null>();

interface StaticTeacherEntry extends TeacherHit {
  labels?: string[];
}

interface StaticTeacherIndex {
  schemaVersion: number;
  teachers: StaticTeacherEntry[];
}

interface StaticTeacherSnapshot {
  schemaVersion: number;
  teacher: TeacherHit;
  schedule: ScheduleDayDto[];
  currentInfo?: CurrentInfoDto | null;
}

let staticIndexPromise: Promise<StaticTeacherIndex | null> | null = null;

async function requestJson<T>(path: string, body: unknown): Promise<T> {
  const apiBase = resolveVlsuApiBase();
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort("timeout"), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${apiBase}${path}`, {
      method: "POST",
      signal: controller.signal,
      credentials: isCrossOriginApiUrl(apiBase) ? "omit" : "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!response.ok) {
      const error = new Error(`VLSU teacher API ${path} → ${response.status}`);
      (error as Error & { status?: number }).status = response.status;
      throw error;
    }
    return await response.json() as T;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

function unwrapEmployees(payload: unknown): EmployeeDto[] {
  if (Array.isArray(payload)) return payload as EmployeeDto[];
  if (payload && typeof payload === "object" && "value" in payload && Array.isArray((payload as { value: unknown }).value)) {
    return (payload as { value: EmployeeDto[] }).value;
  }
  return [];
}

async function loadStaticTeacherIndex(): Promise<StaticTeacherIndex | null> {
  staticIndexPromise ??= fetch(staticDataUrl("teachers/index.json"), { credentials: "same-origin" })
    .then(async (response) => {
      if (!response.ok) return null;
      const payload = await response.json() as StaticTeacherIndex;
      if (!payload || payload.schemaVersion !== 1 || !Array.isArray(payload.teachers)) return null;
      return payload;
    })
    .catch(() => null);
  return staticIndexPromise;
}

function filterStaticTeachers(index: StaticTeacherIndex, query: string): TeacherHit[] {
  const needle = query.trim().toLocaleLowerCase("ru-RU");
  return index.teachers
    .filter((teacher) => {
      if (teacher.fio.toLocaleLowerCase("ru-RU").includes(needle)) return true;
      return (teacher.labels ?? []).some((label) => label.toLocaleLowerCase("ru-RU").includes(needle));
    })
    .map((teacher) => ({ nrec: teacher.nrec, fio: teacher.fio }))
    .slice(0, 50);
}

async function searchTeachersLive(query: string): Promise<TeacherHit[]> {
  const payload = await requestJson<unknown>("/employee/GetEmployeesCollection", query);
  return unwrapEmployees(payload)
    .filter((item) => typeof item.Nrec === "string" && typeof item.FIO === "string" && item.Nrec && item.FIO)
    .map((item) => ({ nrec: item.Nrec!, fio: item.FIO!.trim() }));
}

/**
 * Поиск преподавателей.
 * На GitHub Pages основной источник — статический индекс из ветки data.
 * Live API используется только если статики нет (dev / Worker).
 */
export async function searchTeachers(query: string): Promise<TeacherHit[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  const index = await loadStaticTeacherIndex();
  if (index?.teachers.length) {
    const staticHits = filterStaticTeachers(index, trimmed);
    if (staticHits.length) return staticHits;
  }

  try {
    return await searchTeachersLive(trimmed);
  } catch (error) {
    if (index?.teachers.length) return filterStaticTeachers(index, trimmed);
    throw error;
  }
}

async function loadStaticTeacherSchedule(teacher: TeacherHit): Promise<TeacherSchedule | null> {
  try {
    const response = await fetch(staticDataUrl(`teachers/schedule/${encodeURIComponent(teacher.nrec)}.json`), {
      credentials: "same-origin"
    });
    if (!response.ok) return null;
    const payload = await response.json() as StaticTeacherSnapshot;
    if (!payload || payload.schemaVersion !== 1 || !Array.isArray(payload.schedule)) return null;
    return {
      teacher: payload.teacher?.nrec ? payload.teacher : teacher,
      weekType: payload.currentInfo?.CurrentWeekType === 1 || payload.currentInfo?.CurrentWeekType === 2
        ? payload.currentInfo.CurrentWeekType
        : null,
      lessons: lessonsFromScheduleDays(payload.schedule)
    };
  } catch {
    return null;
  }
}

/** Разбор ячейки расписания преподавателя: «лк, 119-3, ПИ-124, Базы данных». */
export function parseTeacherLessonText(rawText: string) {
  const normalized = rawText.replace(/\s+/g, " ").trim();
  const parts = normalized.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 4 && /^(?:лк|лб|пр|лекция|лабораторная|практика)\.?$/i.test(parts[0])) {
    return {
      kind: parts[0],
      room: parts[1] || undefined,
      groupName: parts[2] || undefined,
      subject: parts.slice(3).join(", ") || normalized
    };
  }
  if (parts.length >= 3 && /^(?:лк|лб|пр|лекция|лабораторная|практика)\.?$/i.test(parts[0])) {
    return {
      kind: parts[0],
      room: parts[1] || undefined,
      subject: parts.slice(2).join(", ") || normalized
    };
  }
  return { subject: normalized };
}

function lessonsFromScheduleDays(days: ScheduleDayDto[]): TeacherLesson[] {
  const lessons: TeacherLesson[] = [];
  days.forEach((day, index) => {
    if (day.type !== "Lessons") return;
    const dayIndex = DAY_INDEX[day.name.trim().toLocaleLowerCase("ru-RU")] ?? index + 1;
    for (let pair = 1; pair <= 7; pair += 1) {
      const start = PAIR_TIMES[pair - 1]?.[0] ?? "08:30";
      const end = PAIR_TIMES[pair - 1]?.[1] ?? "10:00";
      for (const [weekMode, key] of [["numerator", `n${pair}`], ["denominator", `z${pair}`]] as const) {
        const rawText = String(day[key] ?? "").trim();
        if (!rawText) continue;
        const parsed = parseTeacherLessonText(rawText);
        lessons.push({
          id: `${dayIndex}-${pair}-${weekMode}`,
          dayName: day.name,
          dayIndex,
          pair,
          start,
          end,
          weekMode,
          kind: parsed.kind,
          room: parsed.room,
          groupName: parsed.groupName,
          subject: parsed.subject,
          rawText
        });
      }
    }
  });
  return lessons;
}

export async function loadTeacherSchedule(teacher: TeacherHit): Promise<TeacherSchedule> {
  const fromStatic = await loadStaticTeacherSchedule(teacher);
  if (fromStatic) return fromStatic;

  const [schedulePayload, current] = await Promise.all([
    requestJson<unknown>("/employee/GetEmployeeSchedule", {
      Nrec: teacher.nrec,
      WeekType: 0,
      WeekDays: "1,2,3,4,5,6"
    }),
    requestJson<CurrentInfoDto>("/employee/GetCurrentInfo", teacher.nrec).catch(() => null)
  ]);
  const days = Array.isArray(schedulePayload) ? schedulePayload as ScheduleDayDto[] : [];
  return {
    teacher,
    weekType: current?.CurrentWeekType === 1 || current?.CurrentWeekType === 2 ? current.CurrentWeekType : null,
    lessons: lessonsFromScheduleDays(days)
  };
}

/** «Шутов А.В.» → фамилия + нормализованные инициалы для сопоставления с полным ФИО. */
export function parseTeacherInitials(label: string): { surname: string; initials: string } | null {
  const cleaned = label.replace(/\s+/g, " ").trim();
  const match = cleaned.match(/^([А-ЯЁA-Z][а-яёa-z'-]+)\s+((?:[А-ЯЁA-Z][а-яёa-z]*\.?\s*)+)$/u);
  if (!match) return null;
  const surname = match[1];
  const initials = match[2]
    .replace(/\s+/g, "")
    .replace(/\.+/g, ".")
    .replace(/([А-ЯЁA-Z])([а-яёa-z]*)\.?/giu, (_, letter: string) => `${letter.toLocaleUpperCase("ru-RU")}.`)
    .replace(/\.+$/, ".");
  if (!/^[А-ЯЁA-Z]\.([А-ЯЁA-Z]\.)+$/u.test(initials) && !/^[А-ЯЁA-Z][а-яёa-z]+\.[А-ЯЁA-Z]\.$/u.test(initials)) {
    // Допускаем «Ил.В.» и обычные «А.В.»
    if (!/^[А-ЯЁA-Z]/u.test(initials)) return null;
  }
  return { surname, initials };
}

export function initialsFromFullName(fio: string): string | null {
  const parts = fio.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 3) return null;
  const [, name, patronymic] = parts;
  const first = name[0]?.toLocaleUpperCase("ru-RU");
  const second = patronymic[0]?.toLocaleUpperCase("ru-RU");
  if (!first || !second) return null;
  return `${first}.${second}.`;
}

export function matchTeacherByInitials(label: string, hits: TeacherHit[]): TeacherHit[] {
  const parsed = parseTeacherInitials(label);
  if (!parsed) return [];
  const surname = parsed.surname.toLocaleLowerCase("ru-RU");
  return hits.filter((hit) => {
    const parts = hit.fio.trim().split(/\s+/);
    if (!parts.length || parts[0].toLocaleLowerCase("ru-RU") !== surname) return false;
    const fullInitials = initialsFromFullName(hit.fio);
    if (!fullInitials) return false;
    // «Ил.В.» из расписания vs «И.В.» из ФИО — сравниваем первые буквы сегментов.
    const want = parsed.initials.replace(/[^А-ЯЁA-Z]/giu, "").toLocaleUpperCase("ru-RU");
    const got = fullInitials.replace(/[^А-ЯЁA-Z]/giu, "").toLocaleUpperCase("ru-RU");
    const last = want[want.length - 1];
    return want === got || (want.length >= 2 && Boolean(last) && got.startsWith(want[0]!) && got.endsWith(last!));
  });
}

/** Синхронный взгляд в кэш: `undefined` — ещё не резолвили, `null` — нет в каталоге. */
export function peekTeacherFullName(label: string): string | null | undefined {
  const key = label.trim();
  if (!key) return undefined;
  if (!fioCache.has(key)) return undefined;
  return fioCache.get(key) ?? null;
}

/** Прогрев кэша ФИО для подписей на неделе — без ожидания раскрытия пары. */
export function prefetchTeacherFullNames(labels: Array<string | undefined | null>): void {
  for (const label of uniqueTeacherLabels(labels)) {
    if (fioCache.has(label)) continue;
    void resolveTeacherFullName(label);
  }
}

/** Раскрыть инициалы в полное ФИО; сначала статический индекс Pages, потом live. */
export async function resolveTeacherFullName(label: string): Promise<string | null> {
  const key = label.trim();
  if (!key) return null;
  if (fioCache.has(key)) return fioCache.get(key) ?? null;

  const index = await loadStaticTeacherIndex();
  if (index?.teachers.length) {
    const byLabel = index.teachers.find((teacher) => (teacher.labels ?? []).includes(key));
    if (byLabel) {
      fioCache.set(key, byLabel.fio);
      return byLabel.fio;
    }
    const matched = matchTeacherByInitials(key, index.teachers);
    if (matched.length === 1) {
      fioCache.set(key, matched[0]!.fio);
      return matched[0]!.fio;
    }
  }

  const parsed = parseTeacherInitials(key);
  if (!parsed) {
    fioCache.set(key, null);
    return null;
  }
  try {
    const hits = await searchTeachers(parsed.surname);
    const matched = matchTeacherByInitials(key, hits);
    const fio = matched.length === 1 ? matched[0]!.fio : null;
    fioCache.set(key, fio);
    return fio;
  } catch {
    fioCache.set(key, null);
    return null;
  }
}

/** Уникальные подписи преподавателей из текущей недели группы. */
export function uniqueTeacherLabels(labels: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of labels) {
    if (!raw) continue;
    for (const part of raw.split(" / ")) {
      const label = part.trim();
      if (!label || seen.has(label)) continue;
      seen.add(label);
      result.push(label);
    }
  }
  return result;
}
