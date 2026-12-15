import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, GraduationCap, Search, X } from "lucide-react";
import {
  loadTeacherSchedule,
  matchTeacherByInitials,
  searchTeachers,
  type TeacherHit,
  type TeacherLesson,
  type TeacherSchedule
} from "../../lib/teacherApi";
import "./teachers.css";

interface Props {
  quickLabels: string[];
  initialQuery?: string;
  onClose: () => void;
}

const WEEK_LABEL = ["", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"] as const;

function statusMessage(error: unknown) {
  const status = (error as { status?: number } | null)?.status;
  const text = error instanceof Error ? error.message : String(error ?? "");
  if (status === 404 || status === 405 || /Failed to fetch|NetworkError|teacher API/i.test(text)) {
    return "Нет локального снимка этого преподавателя (data/teachers). На GitHub Pages он появится после snapshot; live API с Pages недоступен.";
  }
  if (!navigator.onLine) return "Нет сети — и статический индекс, и запасной API недоступны.";
  return "Не удалось получить расписание преподавателя.";
}

function LessonCard({ lesson }: { lesson: TeacherLesson }) {
  const week = lesson.weekMode === "numerator" ? "числ." : "знам.";
  return (
    <article className="teacher-lesson">
      <time>{lesson.start}–{lesson.end} · {week}</time>
      <strong>{lesson.subject}</strong>
      <small>{[lesson.kind, lesson.room, lesson.groupName].filter(Boolean).join(" · ")}</small>
    </article>
  );
}

function pickTeacherFromHits(query: string, found: TeacherHit[]): TeacherHit | null {
  const needle = query.trim().toLocaleLowerCase("ru-RU");
  if (!needle) return null;
  const exact = found.filter((hit) => hit.fio.toLocaleLowerCase("ru-RU") === needle);
  if (exact.length === 1) return exact[0]!;
  const byInitials = matchTeacherByInitials(query, found);
  if (byInitials.length === 1) return byInitials[0]!;
  if (found.length === 1) return found[0]!;
  return null;
}

export function TeacherScheduleSheet({ quickLabels, initialQuery = "", onClose }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [hits, setHits] = useState<TeacherHit[]>([]);
  const [selected, setSelected] = useState<TeacherHit | null>(null);
  const [schedule, setSchedule] = useState<TeacherSchedule | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [tone, setTone] = useState<"info" | "error">("info");
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  /** Первый запрос с недели: сразу открыть расписание, без второго клика по списку. */
  const autoOpenRef = useRef(initialQuery.trim().length >= 3);

  useEffect(() => {
    const previous = document.querySelector<HTMLButtonElement>(".week-teachers-button") ?? document.activeElement;
    const frame = window.requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLElement>("input,button")?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setHits([]);
      setStatus(trimmed ? "Введите ещё символы (минимум 3)." : null);
      setTone("info");
      return;
    }
    let cancelled = false;
    const openImmediately = autoOpenRef.current;
    setBusy(true);
    setStatus(openImmediately ? "Открываем расписание…" : "Ищем преподавателей…");
    setTone("info");
    const timer = window.setTimeout(() => {
      void searchTeachers(trimmed)
        .then((found) => {
          if (cancelled) return;
          if (openImmediately) {
            autoOpenRef.current = false;
            const pick = pickTeacherFromHits(trimmed, found);
            if (pick) {
              setSelected(pick);
              setHits([pick]);
              if (pick.fio.toLocaleLowerCase("ru-RU") !== trimmed.toLocaleLowerCase("ru-RU")) {
                setQuery(pick.fio);
              }
              setStatus(null);
              setTone("info");
              return;
            }
          }
          setHits(found);
          setStatus(found.length ? null : "Никого не нашлось. Попробуйте фамилию без инициалов.");
          setTone("info");
        })
        .catch((error) => {
          if (cancelled) return;
          if (openImmediately) autoOpenRef.current = false;
          setHits([]);
          setStatus(statusMessage(error));
          setTone("error");
        })
        .finally(() => {
          if (!cancelled) setBusy(false);
        });
    }, openImmediately ? 0 : 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    if (!selected) {
      setSchedule(null);
      return;
    }
    let cancelled = false;
    setBusy(true);
    setStatus("Загружаем расписание…");
    setTone("info");
    void loadTeacherSchedule(selected)
      .then((next) => {
        if (cancelled) return;
        setSchedule(next);
        setStatus(next.lessons.length ? null : "Расписание пустое на этой неделе.");
        setTone("info");
      })
      .catch((error) => {
        if (cancelled) return;
        setSchedule(null);
        setStatus(statusMessage(error));
        setTone("error");
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const days = useMemo(() => {
    const map = new Map<number, TeacherLesson[]>();
    for (const lesson of schedule?.lessons ?? []) {
      const list = map.get(lesson.dayIndex) ?? [];
      list.push(lesson);
      map.set(lesson.dayIndex, list);
    }
    return [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([dayIndex, lessons]) => ({
        dayIndex,
        title: WEEK_LABEL[dayIndex] || lessons[0]?.dayName || `День ${dayIndex}`,
        lessons
      }));
  }, [schedule]);

  async function pickQuickLabel(label: string) {
    setQuery(label);
    setBusy(true);
    setStatus("Уточняем преподавателя…");
    setTone("info");
    try {
      const surname = label.trim().split(/\s+/)[0] ?? label;
      const found = await searchTeachers(surname);
      const matched = matchTeacherByInitials(label, found);
      if (matched.length === 1) {
        setSelected(matched[0]!);
        setHits(matched);
        setStatus(null);
        return;
      }
      setSelected(null);
      setHits(matched.length ? matched : found);
      setStatus(matched.length || found.length
        ? "Выберите преподавателя из списка — совпадений по инициалам несколько или нет точного."
        : "Не нашли этого преподавателя в каталоге ВлГУ.");
      setTone(matched.length || found.length ? "info" : "error");
    } catch (error) {
      setStatus(statusMessage(error));
      setTone("error");
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="teacher-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="teacher-sheet" role="dialog" aria-modal="true" aria-label="Расписание преподавателя" ref={dialogRef}>
        <header className="teacher-header">
          <span className="teacher-icon" aria-hidden="true"><GraduationCap size={22} /></span>
          <div>
            <small>ВлГУ · из опубликованных расписаний</small>
            <h2>{selected?.fio || "Преподаватель"}</h2>
          </div>
          <button className="teacher-icon" type="button" onClick={onClose} aria-label="Закрыть">
            <X size={20} />
          </button>
        </header>

        <div className="teacher-controls">
          <label className="teacher-search">
            <Search size={18} aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => {
                setSelected(null);
                setQuery(event.target.value);
              }}
              placeholder="Фамилия или ФИО, минимум 3 символа"
              autoCapitalize="words"
              autoCorrect="off"
              spellCheck={false}
            />
          </label>
          {quickLabels.length > 0 && (
            <div className="teacher-quick" aria-label="Преподаватели из расписания группы">
              {quickLabels.map((label) => (
                <button key={label} type="button" onClick={() => void pickQuickLabel(label)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {hits.length > 0 && (
            <div className="teacher-quick" aria-label="Результаты поиска">
              {hits.map((hit) => (
                <button
                  key={hit.nrec}
                  className="teacher-hit"
                  type="button"
                  aria-pressed={selected?.nrec === hit.nrec}
                  onClick={() => setSelected(hit)}
                >
                  {hit.fio}
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
          {status && <p className="teacher-status" data-tone={tone}>{busy ? `${status}` : status}</p>}
        </div>

        <div className="teacher-scroll">
          {days.map((day) => (
            <section className="teacher-day" key={day.dayIndex}>
              <h3>{day.title}</h3>
              {day.lessons.map((lesson) => <LessonCard key={lesson.id} lesson={lesson} />)}
            </section>
          ))}
        </div>
      </section>
    </div>,
    document.body
  );
}
