import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Building2,
  Check,
  ChevronRight,
  RefreshCw,
  Search,
  Share2,
  Star,
  UsersRound,
  WifiOff,
  X
} from "lucide-react";
import { loadGroups, loadInstitutes, normalizeCachedSchedule } from "../../lib/scheduleApi";
import { catalogGroups, catalogInstitutes, fetchOcrScheduleCoverage, loadStaticCatalog, loadStaticCoverage, loadStaticQuality, type StaticCoverage, type StaticQuality } from "../../lib/staticData";
import { searchUniversityGroups } from "./groupSearch";
import { dateKeyFromDate } from "../../lib/time";
import {
  readFavoriteGroups,
  readGroupCatalog,
  readGroupScheduleCache,
  readInstituteCatalog,
  writeGroupCatalog,
  toggleFavoriteGroup,
  writeInstituteCatalog
} from "./groupStorage";
import { groupLinkUrl } from "./groupLinks";
import {
  studyFormLabel,
  toGroupProfile,
  type GroupOption,
  type GroupProfile,
  type InstituteOption
} from "./groupTypes";

interface GroupPickerSheetProps {
  open: boolean;
  selectedGroup: GroupProfile | null;
  onClose: () => void;
  onSelect: (group: GroupProfile) => void;
  purpose?: "comparison";
  excludedGroupNrec?: string;
}

type CatalogStatus = "idle" | "loading" | "ready" | "stale";

function normalizedSearch(value: string) {
  return value.trim().toLocaleLowerCase("ru-RU").replace(/ё/g, "е");
}

function matchesSearch(values: Array<string | undefined>, query: string) {
  const normalized = normalizedSearch(query);
  if (!normalized) return true;
  return values.some((value) => normalizedSearch(value ?? "").includes(normalized));
}

/** Автофокус поля поиска только на устройствах с точным указателем (без вызова клавиатуры на touch). */
export function shouldAutofocusGroupSearch() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

export function snapshotLabel(coverage: StaticCoverage | null, nrec: string, ocrGroups: Record<string, { validFrom: string; validThrough: string }>, quality: StaticQuality | null, savedOffline = false) {
  const entry = coverage?.groups[nrec];
  const report = quality?.groups[nrec];
  const capturedAt = entry?.capturedAt;
  const ocr = ocrGroups[nrec];
  const validThrough = entry?.validThrough ?? report?.period?.validThrough ?? ocr?.validThrough;
  if (validThrough && validThrough < dateKeyFromDate()) {
    const date = new Date(`${validThrough}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
    return `${savedOffline ? "Сохранённый архив" : "Архив"} до ${date}`;
  }
  if (report?.category === "preliminary") return savedOffline ? "Сохранено здесь · предварительно" : "Предварительное расписание";
  if (report?.category === "reviewedDocument") return savedOffline ? "Сохранено здесь · сверено" : "Сверенное расписание";
  if (savedOffline) return "Сохранено здесь";
  if (capturedAt) return `Снимок от ${new Date(capturedAt).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}`;
  if (ocr) return "Есть расписание";
  return coverage || report ? "Нет сохранённого расписания" : null;
}

export function GroupPickerSheet({ open, selectedGroup, onClose, onSelect, purpose, excludedGroupNrec }: GroupPickerSheetProps) {
  const sheetRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [institutes, setInstitutes] = useState<InstituteOption[]>([]);
  const [groups, setGroups] = useState<GroupOption[]>([]);
  const [universityGroups, setUniversityGroups] = useState<GroupProfile[]>([]);
  const [activeInstitute, setActiveInstitute] = useState<InstituteOption | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<CatalogStatus>("idle");
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [favoriteGroups, setFavoriteGroups] = useState<GroupProfile[]>(() => readFavoriteGroups());
  const [shareState, setShareState] = useState<"idle" | "done" | "error">("idle");
  const [coverage, setCoverage] = useState<StaticCoverage | null>(null);
  const [quality, setQuality] = useState<StaticQuality | null>(null);
  const [ocrGroups, setOcrGroups] = useState<Record<string, { validFrom: string; validThrough: string }>>({});

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement;
    const sheet = sheetRef.current;
    if (shouldAutofocusGroupSearch()) {
      searchRef.current?.focus();
    } else if (selectedGroup) {
      closeButtonRef.current?.focus({ preventScroll: true });
    } else if (sheet) {
      sheet.tabIndex = -1;
      sheet.focus({ preventScroll: true });
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && selectedGroup) {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...(sheetRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      ) ?? [])].filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !sheetRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !sheetRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (sheet?.tabIndex === -1) sheet.removeAttribute("tabindex");
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [open, selectedGroup]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setQuery("");
    setActiveInstitute(null);
    setGroups([]);
    setFavoriteGroups(readFavoriteGroups());
    setShareState("idle");
    void loadStaticCoverage().then((result) => {
      if (!cancelled) setCoverage(result);
    }).catch(() => {
      if (!cancelled) setCoverage(null);
    });
    void loadStaticQuality().then((result) => {
      if (!cancelled) setQuality(result);
    }).catch(() => {
      if (!cancelled) setQuality(null);
    });
    void fetchOcrScheduleCoverage().then((result) => {
      if (!cancelled) setOcrGroups(result);
    }).catch(() => undefined);

    const cached = readInstituteCatalog();
    setUniversityGroups((cached?.items ?? []).flatMap((institute) =>
      (readGroupCatalog(institute.id)?.items ?? []).map((group) => toGroupProfile(institute, group))));
    void loadStaticCatalog().then((catalog) => {
      if (cancelled) return;
      const allInstitutes = catalogInstitutes(catalog);
      const profiles = allInstitutes.flatMap((institute) => {
        const items = catalogGroups(catalog, institute.id);
        writeGroupCatalog(institute.id, items);
        return items.map((group) => toGroupProfile(institute, group));
      });
      writeInstituteCatalog(allInstitutes);
      setUniversityGroups(profiles);
    }).catch(() => undefined);
    if (cached?.items.length) {
      setInstitutes(cached.items);
      setStatus("ready");
    } else {
      setStatus("loading");
    }

    void loadInstitutes()
      .then((items) => {
        if (cancelled || !items.length) return;
        setInstitutes(items);
        writeInstituteCatalog(items);
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("stale");
      });

    return () => {
      cancelled = true;
    };
  }, [open, catalogAttempt]);

  useEffect(() => {
    if (!open || !activeInstitute) return;
    let cancelled = false;
    const cached = readGroupCatalog(activeInstitute.id);
    setGroups(cached?.items ?? []);
    setStatus(cached?.items.length ? "ready" : "loading");

    void loadGroups(activeInstitute.id)
      .then((items) => {
        if (cancelled || !items.length) return;
        setGroups(items);
        writeGroupCatalog(activeInstitute.id, items);
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("stale");
      });

    return () => {
      cancelled = true;
    };
  }, [activeInstitute, open]);

  const filteredInstitutes = useMemo(
    () => institutes.filter((institute) => matchesSearch([institute.name, institute.shortName], query)),
    [institutes, query]
  );
  const filteredGroups = useMemo(
    () => groups.filter((group) => group.nrec !== excludedGroupNrec && matchesSearch([group.name, group.course], query)),
    [groups, query, excludedGroupNrec]
  );
  const globalResults = useMemo(() => activeInstitute ? [] : searchUniversityGroups(universityGroups.filter((group) => group.nrec !== excludedGroupNrec), query),
    [universityGroups, query, activeInstitute, excludedGroupNrec]);

  if (!open) return null;

  const chooseInstitute = (institute: InstituteOption) => {
    setQuery("");
    setActiveInstitute(institute);
  };

  const chooseGroup = (group: GroupOption) => {
    if (!activeInstitute) return;
    onSelect(toGroupProfile(activeInstitute, group));
  };

  const canClose = Boolean(selectedGroup);
  const resultCount = activeInstitute ? filteredGroups.length : filteredInstitutes.length + globalResults.length;
  const availableGroups = new Set([...Object.keys(coverage?.groups ?? {}), ...Object.keys(ocrGroups)]).size;
  const showCoverageWarning = Boolean(coverage && availableGroups < coverage.catalogGroups);

  const toggleFavorite = (event: React.MouseEvent, group: GroupProfile) => {
    event.stopPropagation();
    setFavoriteGroups(toggleFavoriteGroup(group));
  };

  const shareSelectedGroup = async () => {
    if (!selectedGroup) return;
    const url = groupLinkUrl(selectedGroup, window.location.href);
    try {
      if (navigator.share) await navigator.share({ title: `${selectedGroup.name} · Лад ВлГУ`, url });
      else await navigator.clipboard.writeText(url);
      setShareState("done");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareState("error");
    }
  };

  return (
    <div className="group-picker-backdrop" role="presentation" data-first-run={!selectedGroup}>
      <section ref={sheetRef} className={`group-picker-sheet${showCoverageWarning ? " has-coverage" : ""}`} role="dialog" aria-modal="true" aria-labelledby="group-picker-title">
        <header className="group-picker-header">
          {activeInstitute ? (
            <button type="button" className="group-picker-icon" onClick={() => { setActiveInstitute(null); setQuery(""); }} aria-label="Назад к институтам">
              <ArrowLeft size={20} />
            </button>
          ) : <span className="group-picker-logo"><Building2 size={20} /></span>}
          <div>
            <small>{activeInstitute ? activeInstitute.shortName : "Лад ВлГУ"}</small>
            <h2 id="group-picker-title">{activeInstitute ? "Выберите группу" : purpose === "comparison" ? "Вторая группа" : selectedGroup ? "Сменить институт" : "Найдите свою группу"}</h2>
          </div>
          {canClose ? (
            <button ref={closeButtonRef} type="button" className="group-picker-icon" onClick={onClose} aria-label="Закрыть выбор группы">
              <X size={20} />
            </button>
          ) : <span className="group-picker-icon-placeholder" />}
        </header>

        <label className="group-picker-search">
          <Search size={19} />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={activeInstitute ? "Название группы или курс" : "Группа или институт, например ПИ-124"}
            inputMode="search"
            autoComplete="off"
            autoCapitalize="characters"
          />
          {status === "loading" && <RefreshCw className="spin" size={17} aria-label="Загрузка каталога" />}
        </label>

        <div className="group-picker-context">
          <span>{activeInstitute ? activeInstitute.name : query ? "Поиск по всему ВлГУ" : "Институты ВлГУ"}</span>
          <strong>{resultCount}</strong>
        </div>
        {coverage && showCoverageWarning && (
          <p className="group-picker-coverage">
            Расписание доступно для {availableGroups} из {coverage.catalogGroups} групп. Для остальных попробуем получить данные ВлГУ при открытии.
          </p>
        )}

        <div className="group-picker-list" data-screen-swipe="ignore">
          {!activeInstitute && globalResults.length > 0 && (
            <section className="university-group-results" aria-label="Группы всех институтов">
              <strong className="favorite-groups-title">Группы</strong>
              {globalResults.map((group) => (
                <button key={group.nrec} type="button" className="group-picker-row group-row" onClick={() => onSelect(group)}>
                  <span className="institute-badge" data-visual={group.visualKey}>{group.instituteShortName}</span>
                  <span className="group-picker-copy">
                    <strong>{group.name}</strong>
                    <small>{[group.instituteShortName, group.course, studyFormLabel(group.forms)].filter(Boolean).join(" · ")}</small>
                    <span className="group-picker-availability">{snapshotLabel(coverage, group.nrec, ocrGroups, quality, Boolean(normalizeCachedSchedule(readGroupScheduleCache(group))))}</span>
                  </span>
                  {selectedGroup?.nrec === group.nrec ? <Check size={20} className="group-picker-check" /> : <ChevronRight size={20} />}
                </button>
              ))}
            </section>
          )}
          {!activeInstitute && !query && favoriteGroups.length > 0 && (
            <section className="favorite-groups" aria-label="Избранные группы">
              <strong className="favorite-groups-title"><Star size={13} fill="currentColor" /> Избранные</strong>
              {favoriteGroups.filter((group) => group.nrec !== excludedGroupNrec).map((group) => (
                <div className="group-picker-row-wrap" key={`favorite-${group.nrec}`}>
                  <button type="button" className="group-picker-row group-row" onClick={() => onSelect(group)}>
                    <span className="group-badge"><UsersRound size={19} /></span>
                    <span className="group-picker-copy">
                      <strong>{group.name}</strong>
                      <small>{[group.instituteShortName, group.course].filter(Boolean).join(" · ")}</small>
                      <span className="group-picker-availability">{snapshotLabel(coverage, group.nrec, ocrGroups, quality, Boolean(normalizeCachedSchedule(readGroupScheduleCache(group))))}</span>
                    </span>
                    {selectedGroup?.nrec === group.nrec ? <Check size={20} className="group-picker-check" /> : <ChevronRight size={20} />}
                  </button>
                  <button type="button" className="group-favorite-button active" onClick={(event) => toggleFavorite(event, group)} aria-label={`Убрать ${group.name} из избранного`} title="Убрать из избранного">
                    <Star size={18} fill="currentColor" />
                  </button>
                </div>
              ))}
            </section>
          )}

          {!activeInstitute && filteredInstitutes.map((institute) => (
            <button key={institute.id} type="button" className="group-picker-row" onClick={() => chooseInstitute(institute)}>
              <span className="institute-badge" data-visual={institute.visualKey}>{institute.shortName}</span>
              <span className="group-picker-copy"><strong>{institute.name}</strong></span>
              <ChevronRight size={20} />
            </button>
          ))}

          {activeInstitute && filteredGroups.map((group) => {
            const isCurrent = selectedGroup?.nrec === group.nrec;
            const profile = toGroupProfile(activeInstitute, group);
            const isFavorite = favoriteGroups.some((item) => item.nrec === group.nrec);
            const savedOffline = Boolean(normalizeCachedSchedule(readGroupScheduleCache(profile)));
            const availability = snapshotLabel(coverage, group.nrec, ocrGroups, quality, savedOffline);
            return (
              <div className="group-picker-row-wrap" key={group.nrec}>
                <button type="button" className="group-picker-row group-row" onClick={() => chooseGroup(group)}>
                  <span className="group-badge"><UsersRound size={19} /></span>
                  <span className="group-picker-copy">
                    <strong>{group.name}</strong>
                    <small>{[group.course ?? activeInstitute.shortName, studyFormLabel(group.forms)].filter(Boolean).join(" · ")}</small>
                    {availability && <span className="group-picker-availability">{availability}</span>}
                  </span>
                  {isCurrent ? <Check size={20} className="group-picker-check" /> : <ChevronRight size={20} />}
                </button>
                <button type="button" className={`group-favorite-button ${isFavorite ? "active" : ""}`} onClick={(event) => toggleFavorite(event, profile)} aria-label={`${isFavorite ? "Убрать" : "Добавить"} ${group.name} ${isFavorite ? "из" : "в"} избранное`} title={isFavorite ? "Убрать из избранного" : "Добавить в избранное"}>
                  <Star size={18} fill={isFavorite ? "currentColor" : "none"} />
                </button>
              </div>
            );
          })}

          {!resultCount && status !== "loading" && (
            <div className="group-picker-empty">
              <WifiOff size={24} />
              <strong>{query ? "Ничего не найдено" : "Каталог пока недоступен"}</strong>
              <p>{query ? "Проверьте название или вернитесь к выбору института." : "ВлГУ не ответил. Сохранённые варианты останутся доступны офлайн."}</p>
              {!query && !activeInstitute && (
                <button type="button" onClick={() => setCatalogAttempt((attempt) => attempt + 1)}>Повторить загрузку каталога</button>
              )}
            </div>
          )}
        </div>

        <footer className="group-picker-footer">
          <span className="group-picker-footer-status"><span className={`catalog-dot catalog-${status}`} />
            {shareState === "done" ? "Ссылка скопирована" : shareState === "error" ? "Не удалось поделиться" : status === "stale" ? "Показан сохранённый каталог" : status === "loading" ? "Загружаем каталог" : "Выбор сохранится на устройстве"}
          </span>
          {selectedGroup && purpose !== "comparison" && (
            <button type="button" className="group-share-button" onClick={shareSelectedGroup} aria-label={`Поделиться расписанием группы ${selectedGroup.name}`} title="Поделиться группой">
              <Share2 size={16} />
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}
