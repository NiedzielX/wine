import type { GuestPreferences, Wine, WineStyle } from '../domain/types';
import { passesHardFilters } from '../engine/recommend';
import { WINE_STYLES } from './prefs';

/**
 * The guest's wine list (G16, "list" state; spec 2026-11-04-guest-experience-completion, F3, Q13, R7): the visible,
 * active wines that pass the guest's style, serving and budget filters — the same `passesHardFilters` as the dish list
 * (G3), so one filter means one thing everywhere. No budget relaxation: the list is a list, not a recommendation, so an
 * empty result says so and offers to clear the filters. Pure and deterministic.
 */
export interface WineListSection {
  style: WineStyle;
  wines: Wine[];
}

export interface WineList {
  /** one section per style present, in the order of `WINE_STYLES` (sparkling to sweet) */
  sections: WineListSection[];
  /** wines shown */
  shown: number;
  /** active wines the filters left out */
  filteredOut: number;
}

/** By the number on the printed list (wines without one last), then by name and id. */
function byListOrder(a: Wine, b: Wine): number {
  const na = a.listNumber ?? Number.MAX_SAFE_INTEGER;
  const nb = b.listNumber ?? Number.MAX_SAFE_INTEGER;
  return na - nb || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

export function wineListForGuest(wines: Wine[], prefs: GuestPreferences): WineList {
  const active = wines.filter((w) => w.active);
  const shown = active.filter((w) => passesHardFilters(w, prefs));
  const sections = WINE_STYLES
    .map((style) => ({ style, wines: shown.filter((w) => w.profile.style === style).sort(byListOrder) }))
    .filter((s) => s.wines.length > 0);
  return { sections, shown: shown.length, filteredOut: active.length - shown.length };
}
