import { describe, expect, it } from "vitest";
import {
  initialsFromFullName,
  matchTeacherByInitials,
  parseTeacherInitials,
  parseTeacherLessonText,
  peekTeacherFullName,
  uniqueTeacherLabels
} from "./teacherApi";

describe("parseTeacherLessonText", () => {
  it("разбирает формат официального расписания преподавателя", () => {
    expect(parseTeacherLessonText("лк, 119-3, ПИ-124, Базы данных")).toEqual({
      kind: "лк",
      room: "119-3",
      groupName: "ПИ-124",
      subject: "Базы данных"
    });
  });

  it("не путает аудиторию с преподавателем", () => {
    const parsed = parseTeacherLessonText("пр, 120-3, ПИ-125, Дискретная математика");
    expect(parsed).toMatchObject({ room: "120-3", groupName: "ПИ-125" });
    expect(parsed).not.toHaveProperty("teacher");
  });
});

describe("teacher initials", () => {
  it("парсит фамилию и инициалы", () => {
    expect(parseTeacherInitials("Шутов А.В.")).toEqual({ surname: "Шутов", initials: "А.В." });
  });

  it("строит инициалы из полного ФИО", () => {
    expect(initialsFromFullName("Шутов Антон Владимирович")).toBe("А.В.");
  });

  it("сопоставляет инициалы с единственным попаданием", () => {
    const hits = [
      { nrec: "1", fio: "Шутов Антон Владимирович" },
      { nrec: "2", fio: "Шутова Наталья Евгеньевна" }
    ];
    expect(matchTeacherByInitials("Шутов А.В.", hits)).toEqual([hits[0]]);
  });
});

describe("uniqueTeacherLabels", () => {
  it("режет склейки вариантов и убирает дубли", () => {
    expect(uniqueTeacherLabels(["Шутов А.В. / Гундорова М.А.", "Шутов А.В.", null])).toEqual([
      "Шутов А.В.",
      "Гундорова М.А."
    ]);
  });
});

describe("peekTeacherFullName", () => {
  it("без кэша возвращает undefined", () => {
    expect(peekTeacherFullName("Неизвестный И.О.")).toBeUndefined();
  });
});

describe("pages-static teacher fixture contract", () => {
  it("fixture index matches schema used by teacherApi", async () => {
    const index = await import("../../public/data/teachers/index.json");
    expect(index.schemaVersion).toBe(1);
    expect(index.teachers[0]).toMatchObject({
      nrec: "0eeef7b62dc8bfa305aa10c115a91b0f",
      fio: "Шутов Антон Владимирович",
      labels: ["Шутов А.В."]
    });
  });
});
