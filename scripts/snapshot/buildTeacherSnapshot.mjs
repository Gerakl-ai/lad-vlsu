/**
 * Снимки преподавателей для GitHub Pages.
 *
 * Браузер на Pages не может ходить в API ВлГУ (CORS). Поэтому Actions заранее
 * собирает каталог и расписания преподавателей из всех групп, у которых в Ладе
 * уже есть снимок (schedule + ocr/reviewed), и кладёт в data/teachers/.
 * Отдельный фильтр «только ИИТЭ» не нужен: ИИТЭ входит в этот полный охват.
 *
 * Правило как у групп: пустой/битый ответ не затирает хороший файл.
 *
 *   node scripts/snapshot/buildTeacherSnapshot.mjs --data-dir data
 *     --concurrency 3 --delay 250 --dry-run
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import {
  UpstreamError,
  fetchEmployeeCurrentInfo,
  fetchEmployeeSchedule,
  fetchEmployeesCollection,
  runPolitely,
  sleep
} from "./vlsuClient.mjs";

const SCHEMA_VERSION = 1;
const TEACHER_LABEL_RE = /^[А-ЯЁA-Z][а-яёa-z'-]+\s+[А-ЯЁA-Z][а-яёa-z]*\.?\s*[А-ЯЁA-Z]/u;

function parseArgs(argv) {
  const args = {
    dataDir: "data",
    concurrency: 3,
    delay: 250,
    dryRun: false,
    limit: Infinity
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    switch (flag) {
      case "--data-dir": args.dataDir = value; i += 1; break;
      case "--concurrency": args.concurrency = Number(value); i += 1; break;
      case "--delay": args.delay = Number(value); i += 1; break;
      case "--limit": args.limit = Number(value); i += 1; break;
      case "--dry-run": args.dryRun = true; break;
      default: break;
    }
  }
  return args;
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return createHash("sha256").update(stableStringify(value)).digest("hex");
}

async function readJson(filePath) {
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch {
    return null;
  }
}

async function writeJson(filePath, value, dryRun) {
  const contents = `${JSON.stringify(value, null, 2)}\n`;
  if (dryRun) return;
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, contents, "utf8");
}

function extractLabelsFromScheduleDays(days) {
  const labels = new Set();
  if (!Array.isArray(days)) return labels;
  for (const day of days) {
    if (!day || typeof day !== "object") continue;
    for (const [key, raw] of Object.entries(day)) {
      if (!/^n\d+$|^z\d+$/.test(key) || typeof raw !== "string" || !raw.trim()) continue;
      for (const line of raw.split(/\r?\n+/)) {
        const parts = line.split(",").map((part) => part.trim()).filter(Boolean);
        if (parts.length < 4) continue;
        const candidate = parts[2];
        if (TEACHER_LABEL_RE.test(candidate)) labels.add(candidate.replace(/\s+/g, " "));
      }
    }
  }
  return labels;
}

function parseInitials(label) {
  const match = label.trim().match(/^([А-ЯЁA-Z][а-яёa-z'-]+)\s+(.+)$/u);
  if (!match) return null;
  return { surname: match[1], initials: match[2].replace(/\s+/g, "") };
}

function initialsFromFio(fio) {
  const parts = fio.trim().split(/\s+/);
  if (parts.length < 3) return null;
  const a = parts[1][0]?.toLocaleUpperCase("ru-RU");
  const b = parts[2][0]?.toLocaleUpperCase("ru-RU");
  return a && b ? `${a}.${b}.` : null;
}

function matchLabel(label, hits) {
  const parsed = parseInitials(label);
  if (!parsed) return [];
  const surname = parsed.surname.toLocaleLowerCase("ru-RU");
  const want = parsed.initials.replace(/[^А-ЯЁA-Z]/giu, "").toLocaleUpperCase("ru-RU");
  return hits.filter((hit) => {
    const parts = hit.fio.split(/\s+/);
    if (!parts.length || parts[0].toLocaleLowerCase("ru-RU") !== surname) return false;
    const got = (initialsFromFio(hit.fio) || "").replace(/[^А-ЯЁA-Z]/giu, "").toLocaleUpperCase("ru-RU");
    return want === got || (want.length >= 2 && got.startsWith(want[0]) && got.endsWith(want[want.length - 1]));
  });
}

async function collectLabelsFromGroupSnapshots(scheduleDirs) {
  const labels = new Set();
  for (const scheduleDir of scheduleDirs) {
    let files = [];
    try {
      files = (await readdir(scheduleDir)).filter((name) => name.endsWith(".json") && name !== "bundle.json" && name !== "index.json");
    } catch {
      continue;
    }
    for (const name of files) {
      const snapshot = await readJson(path.join(scheduleDir, name));
      if (!snapshot || !Array.isArray(snapshot.schedule)) continue;
      for (const label of extractLabelsFromScheduleDays(snapshot.schedule)) labels.add(label);
    }
  }
  return labels;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const teachersDir = path.join(args.dataDir, "teachers");
  const scheduleOutDir = path.join(teachersDir, "schedule");
  const indexPath = path.join(teachersDir, "index.json");
  // Все источники, из которых Лад уже отдаёт расписание групп: API-снимки + OCR/reviewed.
  const scheduleDirs = [
    path.join(args.dataDir, "schedule"),
    path.join(args.dataDir, "ocr-schedule"),
    path.join(args.dataDir, "reviewed-schedule"),
    path.resolve("public/data/ocr-schedule"),
    path.resolve("public/data/reviewed-schedule")
  ];

  const labels = [...await collectLabelsFromGroupSnapshots(scheduleDirs)].sort((a, b) => a.localeCompare(b, "ru"));
  const limited = labels.slice(0, Number.isFinite(args.limit) ? args.limit : labels.length);

  console.log(`Подписей преподавателей в снимках групп: ${labels.length}; к обработке: ${limited.length}`);
  console.log(`Источники: ${scheduleDirs.join(", ")}`);

  const byNrec = new Map();
  const unresolved = [];
  const surnameCache = new Map();

  for (const label of limited) {
    const parsed = parseInitials(label);
    if (!parsed) {
      unresolved.push({ label, reason: "bad-label" });
      continue;
    }
    let hits = surnameCache.get(parsed.surname);
    if (!hits) {
      try {
        hits = await fetchEmployeesCollection(parsed.surname, { timeoutMs: 15_000 });
        surnameCache.set(parsed.surname, hits);
        if (args.delay > 0) await sleep(args.delay);
      } catch (error) {
        unresolved.push({ label, reason: error instanceof UpstreamError ? error.message : String(error) });
        continue;
      }
    }
    const matched = matchLabel(label, hits);
    if (matched.length !== 1) {
      unresolved.push({ label, reason: matched.length ? `ambiguous:${matched.length}` : "no-match" });
      continue;
    }
    const hit = matched[0];
    const entry = byNrec.get(hit.nrec) || { nrec: hit.nrec, fio: hit.fio, labels: new Set() };
    entry.labels.add(label);
    byNrec.set(hit.nrec, entry);
  }

  const teachers = [...byNrec.values()].map((entry) => ({
    nrec: entry.nrec,
    fio: entry.fio,
    labels: [...entry.labels].sort((a, b) => a.localeCompare(b, "ru"))
  })).sort((a, b) => a.fio.localeCompare(b.fio, "ru"));

  console.log(`Уникальных Nrec: ${teachers.length}; не сопоставлено: ${unresolved.length}`);

  const results = await runPolitely(teachers, async (teacher) => {
    const outFile = path.join(scheduleOutDir, `${teacher.nrec}.json`);
    const previous = await readJson(outFile);
    try {
      const schedule = await fetchEmployeeSchedule(teacher.nrec, { timeoutMs: 15_000 });
      let currentInfo = null;
      try {
        currentInfo = await fetchEmployeeCurrentInfo(teacher.nrec, { timeoutMs: 10_000 });
      } catch {
        currentInfo = previous?.currentInfo ?? null;
      }
      const scheduleHash = sha256({ schedule });
      if (!Array.isArray(schedule) || schedule.length === 0) {
        if (previous?.schedule?.length) {
          return { nrec: teacher.nrec, status: "kept-previous-empty-upstream" };
        }
        return { nrec: teacher.nrec, status: "empty" };
      }
      const snapshot = {
        schemaVersion: SCHEMA_VERSION,
        teacher: { nrec: teacher.nrec, fio: teacher.fio },
        schedule,
        currentInfo,
        capturedAt: new Date().toISOString(),
        scheduleHash
      };
      if (previous?.scheduleHash === snapshot.scheduleHash) {
        return { nrec: teacher.nrec, status: "unchanged" };
      }
      await writeJson(outFile, snapshot, args.dryRun);
      return { nrec: teacher.nrec, status: "written" };
    } catch (error) {
      if (previous?.schedule?.length) {
        return { nrec: teacher.nrec, status: "kept-previous-error", reason: String(error.message || error) };
      }
      return { nrec: teacher.nrec, status: "failed", reason: String(error.message || error) };
    }
  }, { concurrency: args.concurrency, delayMs: args.delay });

  const index = {
    schemaVersion: SCHEMA_VERSION,
    capturedAt: new Date().toISOString(),
    teacherCount: teachers.length,
    labelCount: limited.length,
    unresolvedCount: unresolved.length,
    teachers,
    unresolved: unresolved.slice(0, 200)
  };
  await writeJson(indexPath, index, args.dryRun);

  const written = results.filter((item) => item?.status === "written").length;
  const kept = results.filter((item) => item?.status?.startsWith("kept")).length;
  const failed = results.filter((item) => item?.status === "failed" || item?.status === "empty").length;
  console.log(`Расписаний записано: ${written}, сохранено старых: ${kept}, сбоев/пустых: ${failed}`);
  console.log(`Индекс: ${indexPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
