import type { Dish, Pairing, PairingRole, Wine } from '../domain/types';
import type { Locale } from '../i18n/locale';
import { MIN_MODEL_SCORE } from './recommend';
import { pairingScore } from './scoring';

/**
 * Reverse pairing: the dishes for one wine (spec 2026-11-04-guest-experience-completion, F3, Q12, R8). A layer over
 * `pairingScore`, not a change of its rules: the same score, the same floor, the same sommelier tiers as
 * `recommendForDish`, so a dish appears here for a wine only on the terms on which the wine would appear for the dish.
 * `ENGINE_VERSION` does not change (Q18). Pure and deterministic: no clock, no randomness, ties broken by `dish.id`.
 *
 * Named rules (each has a test in `tests/engine.test.ts`, describe `reverse.*`):
 * - `reverse.inactive_wine`: an inactive wine has no dishes (the wine is off the list tonight).
 * - `reverse.rejected_excluded`: a dish whose pair with the wine the sommelier rejected is never listed.
 * - `reverse.min_score`: a dish without a sommelier pair is listed only from `MIN_MODEL_SCORE` (62) of the raw score.
 * - `reverse.sommelier_only`: with `showUnreviewed = false` only the sommelier's pairs are listed (the restaurant's
 *   setting, as on the dish list).
 * - `reverse.order`: the sommelier's pairs first (`primary`, then the other approved pairs by `rank`), then by the raw
 *   score descending, the dish's price ascending, `dish.id`.
 * - `reverse.raw_score`: the displayed `matchScore` is the raw `pairingScore`, never boosted; `sommelier` is set only
 *   for `approved` / `modified` pairs, so only those may carry the "Sommelier's pairing" seal.
 *
 * The restaurant's picks (spec 2026-11-18-restaurant-picks) order wines inside one dish's list; here the wine is fixed,
 * so the picks layer has nothing to order and is not applied: no pick label, and nothing ever stands above a
 * sommelier's pair.
 */

export interface ReverseItem {
  dish: Dish;
  /** displayed Match Score — always the raw engine score */
  matchScore: number;
  /** 0 = the sommelier's primary pair, 1 = another approved pair, 2 = the engine's suggestion */
  tier: 0 | 1 | 2;
  /** only for an `approved` / `modified` pair */
  sommelier: { role: PairingRole | null; comment: string | null; status: Pairing['status'] } | null;
  /** the sommelier's note, or the engine's reason */
  why: string;
}

export interface ReverseResult {
  items: ReverseItem[];
}

export interface ReverseOptions {
  /** false: only the sommelier's pairs (`reverse.sommelier_only`) */
  showUnreviewed?: boolean;
  /** language of the engine's `why`; the sommelier's note is shown as written */
  locale?: Locale;
}

const approved = (p: Pairing | undefined): p is Pairing => !!p && (p.status === 'approved' || p.status === 'modified');

function tierFor(p: Pairing | undefined): 0 | 1 | 2 {
  if (!approved(p)) return 2;
  return p.role === 'primary' ? 0 : 1;
}

export function recommendDishesForWine(wine: Wine, dishes: Dish[], pairings: Pairing[], options: ReverseOptions = {}): ReverseResult {
  const { showUnreviewed = true, locale = 'en' } = options;
  if (!wine.active) return { items: [] };
  const forWine = new Map(pairings.filter((p) => p.wineId === wine.id).map((p) => [p.dishId, p]));
  const out: Array<{ item: ReverseItem; rank: number }> = [];
  for (const dish of dishes) {
    const pairing = forWine.get(dish.id);
    if (pairing?.status === 'rejected') continue;
    const tier = tierFor(pairing);
    if (tier === 2 && !showUnreviewed) continue;
    const { score, why } = pairingScore(dish, wine, locale);
    if (tier === 2 && score < MIN_MODEL_SCORE) continue;
    out.push({
      rank: tier === 1 ? pairing?.rank ?? 99 : 99,
      item: {
        dish,
        matchScore: score,
        tier,
        sommelier: tier < 2 && pairing ? { role: pairing.role, comment: pairing.comment, status: pairing.status } : null,
        why: (tier < 2 ? pairing?.comment : null) ?? why
      }
    });
  }
  out.sort((a, b) =>
    a.item.tier - b.item.tier
    || a.rank - b.rank
    || b.item.matchScore - a.item.matchScore
    || a.item.dish.price - b.item.dish.price
    || a.item.dish.id.localeCompare(b.item.dish.id));
  return { items: out.map((x) => x.item) };
}
