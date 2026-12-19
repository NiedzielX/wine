/**
 * Engine calibration review (lesson 2026-10-14-engine-calibration-matrix):
 * prints the top wines for every demo dish, then the dishes for every active demo wine (reverse pairing, spec
 * 2026-11-04-guest-experience-completion F3: the sommelier's pairs of the demo marked with *, `x` after a rejected dish
 * count). Run after any change to the engine rules:
 *   npm run engine:matrix            (top 5)
 *   npm run engine:matrix -- 8       (top 8)
 */
import { buildDemoDataset } from '../src/demo/dataset';
import { DISHES, WINES } from '../src/demo/halka';
import { recommendDishesForWine } from '../src/engine/reverse';
import { pairingScore } from '../src/engine/scoring';

const top = Number(process.argv[2] ?? 5) || 5;
for (const d of DISHES) {
  const ranked = WINES.filter((w) => w.active)
    .map((w) => ({ w: `${w.producer} ${w.name}`, s: pairingScore(d, w).score }))
    .sort((a, b) => b.s - a.s || a.w.localeCompare(b.w))
    .slice(0, top);
  console.log(d.name.padEnd(28), ranked.map((x) => `${x.w}: ${x.s}`).join(' | '));
}

console.log('\nDishes for each wine (reverse pairing, published demo dishes, decided pairs):');
const demo = buildDemoDataset({ ids: 'raw' });
const decided = demo.pairings.filter((p) => p.status !== 'suggested');
const shown = demo.dishes.filter((d) => d.status === 'published');
for (const w of demo.wines.filter((x) => x.active)) {
  const { items } = recommendDishesForWine(w, shown, decided);
  const rejected = decided.filter((p) => p.wineId === w.id && p.status === 'rejected').length;
  const line = items.slice(0, top).map((i) => `${i.sommelier ? '*' : ''}${i.dish.name}: ${i.matchScore}`).join(' | ') || '(no dish)';
  console.log(`${w.producer} ${w.name}`.padEnd(44), `${line}${items.length > top ? ` (+${items.length - top})` : ''}${rejected ? ` x${rejected}` : ''}`);
}
