/** Включён ли премиальный Liquid Glass (независимо от палитры темы). */
export const SURFACE_DESIGN_STORAGE_KEY = "lad.surface.design";
const LEGACY_EXPERIMENT_KEY = "lad.experiment.glass";

/** Миграция: старый пресет «NEW» в списке тем. */
export const LEGACY_GLASS_THEME_ID = "new";
export const MIGRATE_GLASS_THEME_TO: "midnight" = "midnight";

export type SurfaceDesign = "classic" | "glass-ios";
export type SurfaceUi = SurfaceDesign;

function urlGlassOverride(): SurfaceDesign | null {
  if (typeof window === "undefined") return null;
  try {
    const glassParam = new URLSearchParams(window.location.search).get("glass");
    if (glassParam === "1" || glassParam === "true") {
      saveSurfaceDesign("glass-ios");
      return "glass-ios";
    }
    if (glassParam === "0" || glassParam === "false") {
      saveSurfaceDesign("classic");
      return "classic";
    }
  } catch {
    // private mode
  }
  return null;
}

export function readSurfaceDesign(): SurfaceDesign {
  if (typeof window === "undefined") return "classic";
  const override = urlGlassOverride();
  if (override) return override;
  try {
    const stored = localStorage.getItem(SURFACE_DESIGN_STORAGE_KEY);
    if (stored === "glass-ios" || stored === "classic") return stored;
    if (localStorage.getItem(LEGACY_EXPERIMENT_KEY) === "1") {
      saveSurfaceDesign("glass-ios");
      localStorage.removeItem(LEGACY_EXPERIMENT_KEY);
      return "glass-ios";
    }
  } catch {
    // private mode
  }
  return "classic";
}

export function saveSurfaceDesign(design: SurfaceDesign) {
  try {
    localStorage.setItem(SURFACE_DESIGN_STORAGE_KEY, design);
  } catch {
    // session-only
  }
}

let glassStylesPromise: Promise<void> | null = null;

/** Подгружает ~65 КБ стилей Liquid Glass только когда режим реально включён. */
export function loadGlassSurfaceStyles(): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  glassStylesPromise ??= import("../styles/glass/index.css")
    .then(() => undefined)
    .catch((error) => {
      glassStylesPromise = null;
      throw error;
    });
  return glassStylesPromise;
}

export function applySurfaceDesign(design: SurfaceDesign = readSurfaceDesign()) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (design === "glass-ios") {
    void loadGlassSurfaceStyles().catch(() => undefined);
    root.dataset.surfaceUi = "glass-ios";
  } else {
    delete root.dataset.surfaceUi;
  }
}

/** Совместимость со старыми импортами. */
export function applyGlassExperiment(surface: SurfaceDesign = readSurfaceDesign()) {
  applySurfaceDesign(surface);
}

export function resolveGlassExperiment(): SurfaceDesign {
  return readSurfaceDesign();
}

export function syncGlassSurface() {
  applySurfaceDesign(readSurfaceDesign());
}

export function enablePremiumSurfaceDesign() {
  saveSurfaceDesign("glass-ios");
  applySurfaceDesign("glass-ios");
}