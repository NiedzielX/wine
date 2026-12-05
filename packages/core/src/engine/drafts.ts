import type { DishCategory, DishProfile, Level, ProteinType, WineProfile, WineStyle } from '../domain/types';

/**
 * Import helpers. Deterministic keyword rules produce a FIRST DRAFT of a profile.
 * Drafts are always marked source = 'draft' and must be confirmed by staff.
 * An optional local LLM (see RECOMMENDATION_ENGINE.md, section 8) can replace this step
 * at import time only; it is never called per guest request.
 */

const clamp = (n: number): Level => Math.max(0, Math.min(5, Math.round(n))) as Level;

const PROTEIN_WORDS: Array<[ProteinType, RegExp]> = [
  ['vegetable', /\b(cauliflower|celeriac|cabbage|aubergine|eggplant|squash|beetroot|tofu|mushroom)\s+steak\b/i],
  ['dessert', /\b(tart|cake|sernik|cheesecake|chocolate|ice cream|sorbet|pudding|mousse|panna cotta|crumble)\b/i],
  ['shellfish', /\b(scallop|prawn|shrimp|lobster|crab|oyster|mussel|langoustine)s?\b/i],
  ['fish', /\b(fish|salmon|trout|cod|herring|pike|perch|tuna|halibut|sea bass|turbot|mackerel|zander|sandacz)\b/i],
  ['game', /\b(venison|deer|boar|hare|pheasant|partridge|game)\b/i],
  ['beef', /\b(beef|steak|ribeye|sirloin|tenderloin|tartare|veal|oxtail)\b/i],
  ['pork', /\b(pork|belly|ham|bacon|sausage|kie[lł]basa|schnitzel)\b/i],
  ['poultry', /\b(chicken|duck|goose|turkey|quail|guinea fowl)\b/i],
  ['mushroom', /\b(mushroom|porcini|chanterelle|truffle|morel)s?\b/i],
  ['dairy', /\b(burrata|cheese|ricotta|mozzarella|camembert|goat)\b/i]
];

export function draftDishProfile(name: string, description: string, category: DishCategory): DishProfile {
  const t = `${name} ${description}`.toLowerCase();
  const has = (re: RegExp) => re.test(t);
  let protein: ProteinType = 'vegetable';
  for (const [p, re] of PROTEIN_WORDS) if (has(re)) { protein = p; break; }
  if (category === 'Desserts') protein = protein === 'dairy' ? 'dairy' : 'dessert';

  const cooking: DishProfile['cooking'] =
    has(/\b(tartare|raw|carpaccio|crudo|ceviche)\b/) ? 'raw'
      : has(/\b(cured|smoked salmon|gravlax|pickled herring|herring)\b/) ? 'cured'
        : has(/\b(grill|grilled|charred|bbq|flame)\b/) ? 'grilled'
          : has(/\b(fried|crisp|crackling|schnitzel|pierogi)\b/) ? 'fried'
            : has(/\b(braised|stew|confit|risotto|slow)\b/) ? 'braised'
              : has(/\b(poached|steamed)\b/) ? 'poached'
                : has(/\b(seared|pan-fried)\b/) ? 'seared'
                  : has(/\b(roast|roasted)\b/) ? 'roasted'
                    : has(/\b(baked|tart|cake)\b/) ? 'baked' : 'none';

  const intensityBase: Record<ProteinType, number> = {
    beef: 4, game: 5, pork: 4, poultry: 3, fish: 2, shellfish: 2, mushroom: 3, vegetable: 2, dairy: 2, dessert: 3
  };
  let intensity = intensityBase[protein];
  if (cooking === 'grilled' || cooking === 'braised') intensity += 1;
  if (cooking === 'raw' || cooking === 'poached') intensity -= 1;

  return {
    intensity: clamp(intensity),
    fat: clamp(2 + (has(/\b(butter|cream|belly|marrow|confit|duck|goose|cheese|burrata|aioli|mayo)\b/) ? 2 : 0) + (has(/\bfried|crackling\b/) ? 1 : 0)),
    salt: clamp(2 + (has(/\b(cured|caviar|anchovy|capers|miso|soy|parmesan|aged|bacon|cheese)\b/) ? 2 : 0)),
    sweetness: clamp((protein === 'dessert' ? 4 : 0) + (has(/\b(honey|glaze|cherry|apple|pumpkin|beetroot|quince|plum|caramel)\b/) ? 2 : 0)),
    acidity: clamp(1 + (has(/\b(pickled|lemon|vinegar|sour|citrus|buckthorn|rhubarb|cherry)\b/) ? 2 : 0)),
    spice: clamp(has(/\b(chili|chilli|gochujang|harissa|jalape|curry|sriracha|pepper sauce)\b/) ? 3 : has(/\b(mustard|horseradish|pepper)\b/) ? 1 : 0),
    umami: clamp(1 + (has(/\b(mushroom|porcini|miso|parmesan|aged|soy|dry-aged|tomato|anchovy|jus)\b/) ? 3 : 0)),
    smoke: clamp(has(/\b(smoked|charred|grill|grilled|bbq)\b/) ? 3 : 0),
    creaminess: clamp(has(/\b(cream|creamy|risotto|butter|burrata|purée|puree|beurre)\b/) ? 3 : 1),
    protein,
    cooking,
    source: 'draft'
  };
}

/**
 * Grape defaults used when a wine list row has no tasting data: typical profiles of the grape as a varietal wine,
 * a starting point that staff confirm. Keys are normalised (lower case, no diacritics, see `grapeKey`).
 */
const GRAPE_DEFAULTS: Record<string, Partial<WineProfile>> = {
  // reds
  'pinot noir': { acidity: 4, tannin: 2, body: 2, fruitiness: 3, oak: 1, style: 'red' },
  gamay: { acidity: 4, tannin: 1, body: 2, fruitiness: 4, style: 'red' },
  syrah: { acidity: 3, tannin: 3, body: 4, fruitiness: 3, style: 'red' },
  'cabernet sauvignon': { acidity: 3, tannin: 4, body: 5, oak: 3, style: 'red' },
  'cabernet franc': { acidity: 4, tannin: 3, body: 3, fruitiness: 3, style: 'red' },
  merlot: { acidity: 3, tannin: 3, body: 4, fruitiness: 4, oak: 2, style: 'red' },
  nebbiolo: { acidity: 5, tannin: 5, body: 4, style: 'red' },
  sangiovese: { acidity: 4, tannin: 3, body: 3, style: 'red' },
  tempranillo: { acidity: 3, tannin: 3, body: 4, oak: 3, style: 'red' },
  negroamaro: { acidity: 3, tannin: 3, body: 4, fruitiness: 4, style: 'red' },
  primitivo: { acidity: 2, tannin: 3, body: 5, fruitiness: 5, oak: 1, style: 'red' },
  malbec: { acidity: 3, tannin: 4, body: 4, fruitiness: 5, oak: 2, style: 'red' },
  graciano: { acidity: 4, tannin: 4, body: 3, fruitiness: 3, style: 'red' },
  garnacha: { acidity: 3, tannin: 2, body: 4, fruitiness: 5, style: 'red' },
  canaiolo: { acidity: 3, tannin: 2, body: 2, fruitiness: 3, style: 'red' },
  montepulciano: { acidity: 3, tannin: 4, body: 4, fruitiness: 4, style: 'red' },
  "nero d'avola": { acidity: 3, tannin: 3, body: 4, fruitiness: 4, style: 'red' },
  barbera: { acidity: 5, tannin: 2, body: 3, fruitiness: 4, style: 'red' },
  aglianico: { acidity: 4, tannin: 5, body: 5, fruitiness: 3, style: 'red' },
  corvina: { acidity: 4, tannin: 2, body: 3, fruitiness: 4, style: 'red' },
  monastrell: { acidity: 3, tannin: 4, body: 5, fruitiness: 4, style: 'red' },
  dolcetto: { acidity: 3, tannin: 3, body: 3, fruitiness: 4, style: 'red' },
  lambrusco: { acidity: 4, tannin: 2, body: 2, fruitiness: 5, style: 'red' },
  'nerello mascalese': { acidity: 4, tannin: 3, body: 3, fruitiness: 3, style: 'red' },
  mencia: { acidity: 4, tannin: 3, body: 3, fruitiness: 4, style: 'red' },
  'pinot meunier': { acidity: 4, tannin: 1, body: 2, fruitiness: 4, style: 'red' },
  // whites
  chardonnay: { acidity: 4, body: 3, oak: 1, style: 'white' },
  riesling: { acidity: 5, body: 1, aromatic: 4, sweetness: 1, style: 'white' },
  'sauvignon blanc': { acidity: 5, body: 2, aromatic: 4, style: 'white' },
  'gruner veltliner': { acidity: 4, body: 2, aromatic: 3, style: 'white' },
  'chenin blanc': { acidity: 5, body: 3, aromatic: 3, style: 'white' },
  solaris: { acidity: 4, body: 2, aromatic: 4, style: 'white' },
  furmint: { acidity: 5, body: 3, style: 'white' },
  glera: { acidity: 3, body: 1, fruitiness: 4, aromatic: 4, sweetness: 1, style: 'white' },
  vermentino: { acidity: 4, body: 2, fruitiness: 3, aromatic: 3, style: 'white' },
  pecorino: { acidity: 4, body: 3, fruitiness: 3, aromatic: 2, style: 'white' },
  gewurztraminer: { acidity: 2, body: 3, fruitiness: 4, aromatic: 5, sweetness: 1, style: 'white' },
  viura: { acidity: 3, body: 2, fruitiness: 3, aromatic: 2, style: 'white' },
  trebbiano: { acidity: 4, body: 2, fruitiness: 2, aromatic: 2, style: 'white' },
  // Lugana's "Trebbiano di Lugana" (Turbiana) is genetically Verdicchio: fuller and crisper than Trebbiano Toscano
  verdicchio: { acidity: 4, body: 3, fruitiness: 3, aromatic: 3, style: 'white' },
  viognier: { acidity: 2, body: 4, fruitiness: 4, aromatic: 5, style: 'white' },
  'pinot grigio': { acidity: 3, body: 2, fruitiness: 3, aromatic: 2, style: 'white' },
  'pinot gris': { acidity: 3, body: 3, fruitiness: 3, aromatic: 3, sweetness: 1, style: 'white' },
  moscato: { acidity: 3, body: 1, fruitiness: 4, aromatic: 5, sweetness: 3, style: 'white' },
  fiano: { acidity: 3, body: 3, fruitiness: 4, aromatic: 4, style: 'white' },
  falanghina: { acidity: 4, body: 2, fruitiness: 3, aromatic: 3, style: 'white' },
  grillo: { acidity: 4, body: 2, fruitiness: 3, aromatic: 3, style: 'white' },
  'xarel-lo': { acidity: 4, body: 2, fruitiness: 2, aromatic: 2, style: 'white' },
  garganega: { acidity: 3, body: 2, fruitiness: 3, aromatic: 3, style: 'white' },
  albarino: { acidity: 5, body: 2, fruitiness: 3, aromatic: 4, style: 'white' },
  verdejo: { acidity: 4, body: 2, fruitiness: 3, aromatic: 4, style: 'white' }
};

/** Other names of the same grape on wine lists. */
const GRAPE_ALIASES: Record<string, string> = {
  shiraz: 'syrah', 'pinot nero': 'pinot noir', 'spatburgunder': 'pinot noir', zinfandel: 'primitivo', grenache: 'garnacha',
  'canaiolo nero': 'canaiolo', 'cannonau': 'garnacha', 'tinto fino': 'tempranillo', mourvedre: 'monastrell', mataro: 'monastrell',
  traminer: 'gewurztraminer', 'traminer aromatico': 'gewurztraminer', savagnin: 'gewurztraminer', macabeo: 'viura', macabeu: 'viura',
  turbiana: 'verdicchio', 'trebbiano di lugana': 'verdicchio', grauburgunder: 'pinot gris', muscat: 'moscato', moscatel: 'moscato',
  'xarel.lo': 'xarel-lo', 'xarel·lo': 'xarel-lo', xarello: 'xarel-lo', meunier: 'pinot meunier', alvarinho: 'albarino', prosecco: 'glera'
};

const PROFILE_KEYS = ['sweetness', 'acidity', 'tannin', 'body', 'fruitiness', 'oak', 'aromatic'] as const;

/** Lower case, no diacritics or percentages, single spaces: "Gewürztraminer 15%" → "gewurztraminer". */
function grapeKey(raw: string): string {
  const words = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’`]/g, "'").split(/\s+/);
  // percentages ("15%", "15 %", "12,5%") dropped word by word: anchored patterns stay linear on long input
  const kept: string[] = [];
  for (const w of words) {
    if (w === '%' && kept.length > 0 && /^\d+(?:[.,]\d+)?$/.test(kept[kept.length - 1])) kept.pop();
    else if (w !== '' && !/^\d+(?:[.,]\d+)?%$/.test(w)) kept.push(w);
  }
  const k = kept.join(' ');
  return GRAPE_ALIASES[k] ?? k;
}

/**
 * The profile of a grape or a blend: known grapes of the list averaged, the first (dominant) one counted twice.
 * Unknown grapes are skipped; no known grape gives {} (the style decides alone, as before).
 */
function grapeBlend(grape: string): Partial<WineProfile> {
  const known = grape.split(/[,/;&+]|\s(?:and|i|e|y|und|et)\s/i).map(grapeKey).filter((k) => k in GRAPE_DEFAULTS).map((k) => GRAPE_DEFAULTS[k]);
  if (known.length === 0) return {};
  if (known.length === 1) return known[0];
  const weights = known.map((_, i) => (i === 0 ? 2 : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  const out: Partial<WineProfile> = { style: known.find((g) => g.style)?.style };
  for (const key of PROFILE_KEYS) {
    if (!known.some((g) => g[key] !== undefined)) continue;
    // a grape that does not set a level counts with the same default the profile uses below
    const fallback = key === 'sweetness' || key === 'oak' ? 0 : 3;
    out[key] = clamp(known.reduce((sum, g, i) => sum + (g[key] ?? fallback) * weights[i], 0) / total);
  }
  return out;
}

export interface WineDraftHints {
  /** The wine's name on the list, e.g. "Ice Extra", "Manzanos Crianza". */
  name?: string;
  region?: string;
}

/**
 * First draft of a wine profile from the grape(s), the style and, optionally, the name and region (spec 2026-12-05-wine-draft-profiles).
 * Pure and deterministic; without hints a single grape the table knew before gives the same profile as before.
 */
export function draftWineProfile(grape: string, styleHint: string, hints: WineDraftHints = {}): WineProfile {
  const g = grapeBlend(grape);
  const hint = styleHint.toLowerCase();
  const name = (hints.name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const region = (hints.region ?? '').toLowerCase();
  const isRoseName = /\bros[eé]\b/.test(name);
  const style: WineStyle =
    /spark|champ|cava|cr[eé]mant|prosecco|brut/.test(hint) ? 'sparkling'
      : /ros[eé]/.test(hint) ? 'rose'
        : /orange|amber|skin/.test(hint) ? 'orange'
          : /sweet|dessert|port|tokaj|sauternes|aszú/.test(hint) ? 'sweet'
            : !hint.trim() && isRoseName ? 'rose'
              : (g.style ?? (/red/.test(hint) ? 'red' : 'white'));
  const champagne = style === 'sparkling' && /champagne|szampan/.test(`${region} ${name}`);
  // Champagne (whatever the grapes): crisp, fuller, less aromatic; other sparkling without a known grape: crisp and light
  const base: Partial<WineProfile> = champagne ? { ...g, acidity: Math.max(g.acidity ?? 4, 4) as Level, body: 3, aromatic: 2 }
    : style === 'sparkling' && !Object.keys(g).length ? { acidity: 4, body: 2 }
      : g;
  let sweetness: number = style === 'sweet' ? 5 : base.sweetness ?? 0;
  // an off-dry style named on the label (Mumm "Ice Extra", "Demi-Sec"); word boundaries keep Dolcetto and Nice out
  const offDry = style !== 'sweet' && /\b(demi[- ]?sec|ice|doux|dolce|amabile)\b/.test(name);
  if (offDry) sweetness = Math.max(sweetness, 2);
  else if (style !== 'sweet' && /\bextra[- ]dry\b/.test(name)) sweetness = Math.max(sweetness, 1);
  let oak: number = base.oak ?? 0;
  if (/\b(reserva|riserva|barrique|gran reserva)\b/.test(name)) oak = Math.max(oak, 3);
  else if (/\bcrianza\b/.test(name)) oak = Math.max(oak, 2);
  // rosé and off-dry wines read fruitier and more aromatic than the dry white of the same grape or house
  const fruitiness = Math.min(5, (base.fruitiness ?? 3) + (isRoseName ? 1 : 0));
  const aromatic = Math.min(5, (base.aromatic ?? 3) + (isRoseName || offDry ? 1 : 0));
  return {
    sweetness: sweetness as Level,
    acidity: (base.acidity ?? 3) as Level,
    tannin: (style === 'red' ? base.tannin ?? 3 : style === 'orange' ? 2 : 0) as Level,
    body: (base.body ?? 3) as Level,
    alcohol: style === 'sweet' ? 12 : 13,
    fruitiness: fruitiness as Level,
    oak: oak as Level,
    aromatic: aromatic as Level,
    freshness: (style === 'sparkling' ? 5 : 3) as Level,
    style,
    adventurous: style === 'orange'
  };
}

/** Minimal RFC-4180-ish CSV parser (quotes, escaped quotes, commas or semicolons). */
export function parseCsv(text: string): string[][] {
  const first = text.split('\n')[0];
  const count = (c: string) => first.split(c).length - 1;
  // the delimiter is whichever of ; , tab appears most in the header line (comma wins ties)
  const delim = count(';') > count(',') && count(';') >= count('\t') ? ';' : count('\t') > count(',') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

export interface MenuRow { name: string; description: string; category: DishCategory; price: number | null; issues: string[] }
export interface WineRow { producer: string; name: string; vintage: string; region: string; grape: string; style: string; glassPrice: number | null; bottlePrice: number | null; issues: string[] }

const num = (s: string | undefined): number | null => {
  if (!s) return null;
  const n = Number(s.replace(/[^\d.,]/g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
};

function headerIndex(header: string[], ...names: string[]): number {
  const h = header.map((x) => x.toLowerCase());
  return h.findIndex((x) => names.some((n) => x.includes(n)));
}

export function rowsToMenu(rows: string[][]): MenuRow[] {
  const [header, ...data] = rows;
  const iName = headerIndex(header, 'name', 'dish', 'danie', 'nazwa');
  const iDesc = headerIndex(header, 'desc', 'opis');
  const iCat = headerIndex(header, 'categ', 'kategor', 'section');
  const iPrice = headerIndex(header, 'price', 'cena');
  return data.map((r) => {
    const issues: string[] = [];
    const name = r[iName] ?? '';
    const price = num(r[iPrice]);
    const rawCat = (r[iCat] ?? '').toLowerCase();
    const category: DishCategory = /dess|deser|sweet/.test(rawCat) ? 'Desserts' : /start|przyst|small/.test(rawCat) ? 'Starters' : 'Mains';
    if (!name) issues.push('Missing name');
    if (price === null) issues.push('Missing price');
    if (!rawCat) issues.push('No category, set to Mains');
    return { name, description: r[iDesc] ?? '', category, price, issues };
  });
}

export function rowsToWines(rows: string[][]): WineRow[] {
  const [header, ...data] = rows;
  const g = (r: string[], ...n: string[]) => { const i = headerIndex(header, ...n); return i >= 0 ? r[i] ?? '' : ''; };
  return data.map((r) => {
    const issues: string[] = [];
    const row: WineRow = {
      producer: g(r, 'producer', 'producent'), name: g(r, 'wine', 'name', 'nazwa'), vintage: g(r, 'vintage', 'rocznik'),
      region: g(r, 'region'), grape: g(r, 'grape', 'szczep', 'variety'), style: g(r, 'style', 'colour', 'color', 'typ'),
      glassPrice: num(g(r, 'glass', 'kieliszek')), bottlePrice: num(g(r, 'bottle', 'butelka')), issues
    };
    if (!row.producer) issues.push('Missing producer');
    if (row.bottlePrice === null) issues.push('Missing bottle price');
    if (!row.grape) issues.push('No grape, profile uses style defaults');
    return row;
  });
}

export const SAMPLE_MENU_CSV = `category,name,description,price
Starters,Smoked trout rillettes,"Smoked trout, horseradish cream, pickled cucumber",46
Mains,Roast chicken for two,"Free-range chicken, chanterelles, roasted garlic jus",158
Mains,Grilled cauliflower steak,"Charred cauliflower, tahini, chili, pomegranate",62
Desserts,Plum tart,"Baked plum tart, vanilla ice cream",36
Mains,Veal schnitzel,"Breaded veal, potato salad, lemon",`;

export const SAMPLE_WINES_CSV = `producer,wine,vintage,region,grape,style,glass price,bottle price
Weingut Keller,Riesling trocken,2022,Rheinhessen,Riesling,White,52,240
Domaine Huet,Le Haut-Lieu Sec,2021,Vouvray,Chenin Blanc,White,,310
Isole e Olena,Chianti Classico,2020,Tuscany,Sangiovese,Red,46,220
Winnica Srebrna Góra,Pinot Noir,2022,Małopolska,,Red,44,
Bérêche & Fils,Brut Réserve,NV,Champagne,Chardonnay,Sparkling,68,360`;
