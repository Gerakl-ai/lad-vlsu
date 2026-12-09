import { describe, expect, it } from "vitest";
import { isActiveTabRetap, LANDSCAPE_TAB_SCROLLER } from "./tabNavigation";

describe("isActiveTabRetap", () => {
  it("detects re-press of the current tab", () => {
    expect(isActiveTabRetap("today", "today")).toBe(true);
    expect(isActiveTabRetap("week", "notes")).toBe(false);
  });
});

describe("tabScrollContainer", () => {
  it("maps landscape inner scroll hosts per tab", () => {
    expect(LANDSCAPE_TAB_SCROLLER.notes).toBe(".notes-list");
    expect(LANDSCAPE_TAB_SCROLLER.settings).toBe(".settings-panels");
  });

});