import { useEffect, useState } from "react";
import { resolveTeacherFullName } from "../../lib/teacherApi";
import "./teachers.css";

interface Props {
  label?: string;
  active: boolean;
}

/** При раскрытии пары подтягивает полное ФИО по инициалам из каталога ВлГУ. */
export function TeacherFullName({ label, active }: Props) {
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
  if (fullName) return <span className="mini-lesson-teacher-full">{fullName}</span>;
  if (failed) return <span className="mini-lesson-teacher-full">Полное ФИО не найдено в каталоге</span>;
  return <span className="mini-lesson-teacher-full">Раскрываем ФИО…</span>;
}
