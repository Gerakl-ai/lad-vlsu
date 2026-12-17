import { useEffect, useState } from "react";
import { peekTeacherFullName, resolveTeacherFullName } from "../../lib/teacherApi";
import "./teachers.css";

interface Props {
  label?: string;
  active: boolean;
  onOpen?: (query: string) => void;
}

function initialFromCache(label?: string): { fullName: string | null; failed: boolean } {
  if (!label) return { fullName: null, failed: false };
  const cached = peekTeacherFullName(label);
  if (cached === undefined) return { fullName: null, failed: false };
  if (cached === null) return { fullName: null, failed: true };
  return { fullName: cached, failed: false };
}

/**
 * Слот ФИО при раскрытии пары: место появляется сразу (инициалы / кэш),
 * клик включается, когда подтянулось полное имя.
 */
export function TeacherFullName({ label, active, onOpen }: Props) {
  const [fullName, setFullName] = useState<string | null>(() => initialFromCache(label).fullName);
  const [failed, setFailed] = useState(() => initialFromCache(label).failed);

  useEffect(() => {
    if (!active || !label) return;
    const cached = peekTeacherFullName(label);
    if (cached !== undefined) {
      setFullName(cached);
      setFailed(cached === null);
      return;
    }
    let cancelled = false;
    setFailed(false);
    void resolveTeacherFullName(label).then((value) => {
      if (cancelled) return;
      setFullName(value);
      setFailed(!value);
    });
    return () => {
      cancelled = true;
    };
  }, [active, label]);

  if (!active || !label) return null;

  if (fullName) {
    if (!onOpen) {
      return <span className="mini-lesson-teacher-full">{fullName}</span>;
    }
    return (
      <button
        type="button"
        className="mini-lesson-teacher-full mini-lesson-teacher-full-button"
        onClick={() => onOpen(fullName)}
        aria-label={`Расписание преподавателя: ${fullName}`}
        title="Открыть расписание преподавателя"
      >
        {fullName}
      </button>
    );
  }

  if (failed) {
    return <span className="mini-lesson-teacher-full">{label}</span>;
  }

  // Сразу на месте: короткая подпись, пока полное ФИО грузится (неактивно).
  return (
    <span className="mini-lesson-teacher-full mini-lesson-teacher-full-pending" aria-live="polite">
      {label}
    </span>
  );
}
