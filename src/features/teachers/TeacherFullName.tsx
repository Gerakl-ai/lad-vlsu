import { useEffect, useState } from "react";
import { resolveTeacherFullName } from "../../lib/teacherApi";
import "./teachers.css";

interface Props {
  label?: string;
  active: boolean;
  onOpen?: (query: string) => void;
}

/** При раскрытии пары подтягивает полное ФИО по инициалам; само ФИО открывает расписание преподавателя. */
export function TeacherFullName({ label, active, onOpen }: Props) {
  const [fullName, setFullName] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!active || !label) {
      setFullName(null);
      setFailed(false);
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
    if (!onOpen) return <span className="mini-lesson-teacher-full">{fullName}</span>;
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
  if (failed) return <span className="mini-lesson-teacher-full">Полное ФИО не найдено в каталоге</span>;
  return <span className="mini-lesson-teacher-full">Раскрываем ФИО…</span>;
}
