import { describe, expect, it, vi } from "vitest";
import type { StaticCoverage, StaticQuality } from "../../lib/staticData";
import { shouldAutofocusGroupSearch, snapshotLabel } from "./GroupPickerSheet";

const nrec = "a".repeat(32);
const coverage: StaticCoverage = {
  checkedAt: "2026-10-06T00:00:00Z",
  catalogGroups: 2,
  available: 1,
  groups: {
    [nrec]: {
      capturedAt: "2026-10-05T00:00:00Z",
      semester: 5,
      scheduleHash: "b".repeat(64),
      validThrough: "2026-12-31"
    }
  }
};

describe("автофокус поиска в picker", () => {
  it("включает автофокус только при точном указателе", () => {
    expect(shouldAutofocusGroupSearch()).toBe(false);

    vi.stubGlobal("window", {
      matchMedia: vi.fn((query: string) => ({
        matches: query === "(hover: hover) and (pointer: fine)",
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false
      }))
    });
    expect(shouldAutofocusGroupSearch()).toBe(true);

    vi.stubGlobal("window", {
      matchMedia: vi.fn(() => ({
        matches: false,
        media: "",
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false
      }))
    });
    expect(shouldAutofocusGroupSearch()).toBe(false);
    vi.unstubAllGlobals();
  });
});

describe("подписи доступности группы", () => {
  it("отличает предварительный снимок от подтверждённого", () => {
    const quality: StaticQuality = {
      assessedAt: "2026-10-06T00:00:00Z",
      groups: { [nrec]: { category: "preliminary" } }
    };
    expect(snapshotLabel(coverage, nrec, {}, quality)).toBe("Предварительное расписание");
    expect(snapshotLabel(coverage, nrec, {}, quality, true)).toBe("Сохранено здесь · предварительно");
    quality.groups[nrec].category = "reviewedDocument";
    expect(snapshotLabel(coverage, nrec, {}, quality)).toBe("Сверенное расписание");
  });

  it("не выдаёт архив или отсутствующий снимок за актуальное расписание", () => {
    const expired: StaticCoverage = {
      ...coverage,
      groups: { [nrec]: { ...coverage.groups[nrec], validThrough: "2025-12-31" } }
    };
    expect(snapshotLabel(expired, nrec, {}, null)).toMatch(/^Архив до/);
    expect(snapshotLabel(expired, nrec, {}, null, true)).toMatch(/^Сохранённый архив до/);
    expect(snapshotLabel(coverage, "c".repeat(32), {}, null)).toBe("Нет сохранённого расписания");
    expect(snapshotLabel(coverage, nrec, {}, null)).toMatch(/^Снимок от/);
  });
});
