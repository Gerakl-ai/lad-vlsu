import type { SmartNote } from "./noteTypes";

/** Выполненные записи храним 48 ч, затем удаляем с устройства. */
export const DONE_NOTE_TTL_MS = 2 * 24 * 60 * 60 * 1000;

function doneAnchorMs(note: SmartNote) {
  const raw = note.completedAt ?? note.updatedAt ?? note.createdAt;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function isDoneNoteExpired(note: SmartNote, now = Date.now()) {
  if (note.status !== "done") return false;
  const anchor = doneAnchorMs(note);
  if (!Number.isFinite(anchor)) return false;
  return now - anchor >= DONE_NOTE_TTL_MS;
}

export function partitionExpiredDoneNotes(notes: SmartNote[], now = Date.now()) {
  const keep: SmartNote[] = [];
  const purge: SmartNote[] = [];
  for (const note of notes) {
    if (isDoneNoteExpired(note, now)) purge.push(note);
    else keep.push(note);
  }
  return { keep, purge };
}