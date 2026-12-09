import { describe, expect, it } from "vitest";
import { DONE_NOTE_TTL_MS, isDoneNoteExpired, partitionExpiredDoneNotes } from "./noteRetention";
import type { SmartNote } from "./noteTypes";

const base: SmartNote = {
  id: "n1",
  text: "тест",
  title: "тест",
  kind: "note",
  space: "Входящие",
  confidence: 1,
  status: "done",
  pinned: false,
  createdAt: "2026-07-01T10:00:00.000Z",
  updatedAt: "2026-07-01T10:00:00.000Z",
  classificationSource: "local"
};

describe("noteRetention", () => {
  const now = Date.parse("2026-07-05T12:00:00.000Z");

  it("keeps open notes regardless of age", () => {
    const note = { ...base, status: "open" as const, updatedAt: "2020-01-01T00:00:00.000Z" };
    expect(isDoneNoteExpired(note, now)).toBe(false);
  });

  it("purges done notes older than TTL using completedAt", () => {
    const fresh = { ...base, id: "fresh", completedAt: "2026-07-04T12:00:00.000Z" };
    const stale = { ...base, id: "stale", completedAt: "2026-07-02T11:59:59.000Z" };
    expect(isDoneNoteExpired(fresh, now)).toBe(false);
    expect(isDoneNoteExpired(stale, now)).toBe(true);
    expect(now - Date.parse(stale.completedAt!)).toBeGreaterThanOrEqual(DONE_NOTE_TTL_MS);
  });

  it("falls back to updatedAt when completedAt is missing", () => {
    const stale = {
      ...base,
      completedAt: undefined,
      updatedAt: new Date(now - DONE_NOTE_TTL_MS - 1).toISOString()
    };
    expect(isDoneNoteExpired(stale, now)).toBe(true);
  });

  it("partitions lists for batch purge", () => {
    const open = { ...base, id: "open", status: "open" as const };
    const keepDone = { ...base, id: "keep", completedAt: "2026-07-04T12:00:00.000Z" };
    const dropDone = { ...base, id: "drop", completedAt: "2026-07-01T12:00:00.000Z" };
    const { keep, purge } = partitionExpiredDoneNotes([open, keepDone, dropDone], now);
    expect(keep.map((n) => n.id)).toEqual(["open", "keep"]);
    expect(purge.map((n) => n.id)).toEqual(["drop"]);
  });
});