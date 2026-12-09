import type { AppTab } from "../types";

export const LANDSCAPE_TAB_SCROLLER: Record<AppTab, string> = {
  today: ".today-detail-scroll",
  week: ".week-list",
  notes: ".notes-list",
  settings: ".settings-panels"
};

export function tabScrollContainer(tab: AppTab, outer: HTMLElement | null): HTMLElement | null {
  if (!outer || !window.matchMedia("(orientation: landscape) and (max-height: 560px)").matches) return outer;
  return outer.querySelector<HTMLElement>(LANDSCAPE_TAB_SCROLLER[tab]) ?? outer;
}

export function isActiveTabRetap(activeTab: AppTab, nextTab: AppTab): boolean {
  return activeTab === nextTab;
}

export function scrollBehaviorForTabRetap(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

/** Повторное нажатие активной вкладки: прокрутка основного скролла вкладки в начало. */
export function scrollTabToTop(tab: AppTab, container: HTMLElement | null, behavior: ScrollBehavior = scrollBehaviorForTabRetap()): void {
  if (!container) return;
  container.scrollTo({ top: 0, left: 0, behavior });
  const inner = tabScrollContainer(tab, container);
  if (inner && inner !== container) inner.scrollTo({ top: 0, left: 0, behavior });
}