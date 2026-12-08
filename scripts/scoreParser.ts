// Scores the app's parser against the ground truth, per store and per field,
// using the capstone's frozen scorer, and compares it with the capstone baseline.
//
// Run from the project folder:
//   npx tsx scripts/scoreParser.ts                   on ML Kit's text, as the phone reads
//   npx tsx scripts/scoreParser.ts Dunnes            also list every Dunnes label still wrong
//   npx tsx scripts/scoreParser.ts --paddle          on PaddleOCR's text instead, only to
//                                                    compare with the capstone
// It also sorts every shelf price the app parser got blank or wrong by cause
// (OCR or rules), and writes them to scripts/output/price_failures.csv
// (price_failures_paddle.csv with --paddle).
//
// The ML Kit text is parser-data/mlkit_ocr.json: the 207 cropped capstone photos read
// on the phone (Settings > Read a folder of label photos). It is ML Kit's own result,
// turned into pieces by lib/labelParser/fromMlKit.ts here, so a change there counts too.
// The scorer check at the top always uses PaddleOCR's text (p2b_ocr_raw.json), the
// text the capstone was scored on: it proves the scorer still matches the notebook.
//
// Since 1.4.0 it also compares with the previous parser version, from its saved results
// (parser-data/results_<version>.csv), and shows how the shelf price was checked
// against unit price x pack size, with the CONFIDENT WRONG list: wrong prices the
// check said were confirmed. The target there is 0.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { extractFromOcr, type OcrPiece, type ParsedLabel } from '../lib/labelParser/extractFromOcr';
import { mlKitToOcr, type MlText } from '../lib/labelParser/fromMlKit';
import { PARSER_VERSION, parseLabel, type ParseResult, type PhotoFrame } from '../lib/labelParser/parseLabel';
import { applyReread, type Reread } from '../lib/priceReread';
import { readCsv } from './csv';
import { fieldMatch } from './frozenScorer';

const DATA = join(process.cwd(), 'parser-data');

// The version to compare with, from parser-data/results_<version>.csv
const PREVIOUS_VERSION = '1.3.1';

// Labels left out of the app scores (never out of the scorer check), with the reason.
// ground_truth.csv itself is not changed.
const EXCLUDED: Record<string, string> = {
  'Lidl_026.jpg': 'plums sold loose by the kg: the shelf price is a price per kg, and the app does not handle weighed items yet',
};

const ALL_FIELDS = [
  'standard_price', 'clubcard_price', 'has_clubcard_price', 'deal_type', 'deal_qty',
  'deal_price', 'unit_price', 'unit', 'deposit_price', 'weight_volume', 'item_text',
];
const DEAL_FIELDS = ['deal_type', 'deal_qty', 'deal_price'];
const APP_FIELDS = ['standard_price', 'clubcard_price', ...DEAL_FIELDS];

const args = process.argv.slice(2);
const MLKIT = !args.includes('--paddle');
const SOURCE = MLKIT ? 'ML Kit' : 'PaddleOCR';

const paddleOcr: Record<string, OcrPiece[]> = JSON.parse(readFileSync(join(DATA, 'p2b_ocr_raw.json'), 'utf-8'));

// ML Kit's reading of each photo, and the size of the photo it read (for the
// photo-middle rule, as in the app)
// reread: the big price read a second time, when the folder reader did that (Dec 2026)
type MlReading = { frame: PhotoFrame; mlkit: MlText; reread?: Reread | null } | { error: string };
function loadMlKit(): { ocr: Record<string, OcrPiece[]>; frames: Record<string, PhotoFrame>; rereads: Record<string, Reread> } {
  const photos: Record<string, MlReading> = JSON.parse(readFileSync(join(DATA, 'mlkit_ocr.json'), 'utf-8')).photos;
  const ocr: Record<string, OcrPiece[]> = {};
  const frames: Record<string, PhotoFrame> = {};
  const rereads: Record<string, Reread> = {};
  for (const [name, r] of Object.entries(photos)) {
    if ('error' in r) continue; // scored as nothing read
    ocr[name] = mlKitToOcr(r.mlkit);
    frames[name] = r.frame;
    if (r.reread) rereads[name] = r.reread;
  }
  return { ocr, frames, rereads };
}
const { ocr, frames, rereads } = MLKIT ? loadMlKit() : { ocr: paddleOcr, frames: {} as Record<string, PhotoFrame>, rereads: {} as Record<string, Reread> };
const capstoneTruth = readCsv(join(DATA, 'ground_truth_capstone.csv')); // frozen, never edited
const truth = readCsv(join(DATA, 'ground_truth.csv')).filter((r) => !(r.image_filename in EXCLUDED)); // app copy, see ground_truth_changes.md

type Scored = { gt: Record<string, string>; res: Record<string, unknown>; ok: Record<string, boolean> };

function score(rows: Record<string, string>[], parse: (gt: Record<string, string>) => ParsedLabel): Scored[] {
  return rows.map((gt) => {
    const res = parse(gt) as unknown as Record<string, never>;
    const ok: Record<string, boolean> = {};
    for (const f of ALL_FIELDS) ok[f] = fieldMatch(gt, res, f);
    ok.deal = DEAL_FIELDS.every((f) => ok[f]);
    ok.whole = APP_FIELDS.every((f) => ok[f]);
    return { gt, res, ok };
  });
}

const baselineParse = (gt: Record<string, string>) => extractFromOcr(ocr[gt.image_filename] ?? []);
// As in the app: the second reading of the big price, if there is one, may fill a missing price
const appParse = (gt: Record<string, string>) => {
  const frame = frames[gt.image_filename];
  const { pieces } = applyReread(ocr[gt.image_filename] ?? [], gt.store, frame, rereads[gt.image_filename]);
  return parseLabel(pieces, gt.store, frame);
};

const share = (rows: Scored[], key: string) => (rows.length ? rows.filter((r) => r.ok[key]).length / rows.length : NaN);
const pct = (x: number) => (Number.isNaN(x) ? '  –  ' : `${(100 * x).toFixed(0).padStart(3)}%`);
const change = (before: number, after: number) => (Number.isNaN(after) ? '            ' : `${pct(before)} → ${pct(after)}`);

// ---- 1. Check the scorer still matches the capstone notebook ----
// (always on PaddleOCR's text, which the capstone was scored on)
const check = score(capstoneTruth, (gt) => extractFromOcr(paddleOcr[gt.image_filename] ?? []));
const allFields = (rows: Scored[]) =>
  (100 * rows.reduce((n, r) => n + ALL_FIELDS.filter((f) => r.ok[f]).length, 0)) / (rows.length * ALL_FIELDS.length);
const holdout = check.filter((r) => r.gt.dev_set.toUpperCase() !== 'TRUE');
console.log('Scorer check, capstone baseline (should be 85.9% and 85.4%)');
console.log(`  all 207 labels: ${allFields(check).toFixed(1)}%    181 holdout: ${allFields(holdout).toFixed(1)}%\n`);
for (const [label, reason] of Object.entries(EXCLUDED)) console.log(`Left out of the app scores: ${label}, ${reason}`);
console.log('');

// ---- 2. Baseline → app parser, per store ----
const before = score(truth, baselineParse);
const after = score(truth, appParse);
console.log(`App parser ${PARSER_VERSION} compared with the capstone baseline, both on ${SOURCE}'s text (${truth.length} labels)\n`);
console.log('Store       Labels   Price          Club price*     Deal**          Whole label');
const stores = [...new Set(truth.map((r) => r.store))].sort();
for (const store of [...stores, 'ALL']) {
  const pick = (rows: Scored[]) => (store === 'ALL' ? rows : rows.filter((r) => r.gt.store === store));
  const [b, a] = [pick(before), pick(after)];
  const club = (rows: Scored[]) => rows.filter((r) => r.gt.clubcard_price !== '');
  const deal = (rows: Scored[]) => rows.filter((r) => r.gt.deal_type !== '');
  if (store === 'ALL') console.log('-'.repeat(84));
  console.log(
    `${store.padEnd(11)} ${String(a.length).padStart(5)}   ` +
    `${change(share(b, 'standard_price'), share(a, 'standard_price'))}   ` +
    `${change(share(club(b), 'clubcard_price'), share(club(a), 'clubcard_price'))}    ` +
    `${change(share(deal(b), 'deal'), share(deal(a), 'deal'))}    ` +
    `${change(share(b, 'whole'), share(a, 'whole'))}`,
  );
}
console.log('\n*  only labels that have a club price   ** only labels that have a deal (type, qty and price all right)');

// How the shelf price goes wrong matters on the confirm card: a blank is
// obvious to the shopper, a wrong number has to be spotted.
const outcome = (rows: Scored[]) => {
  const right = rows.filter((r) => r.ok.standard_price).length;
  const blank = rows.filter((r) => !r.ok.standard_price && (r.res.standard_price ?? '') === '').length;
  return `${right} right, ${blank} left blank, ${rows.length - right - blank} wrong number`;
};
console.log(`\nShelf price, baseline:   ${outcome(before)}`);
console.log(`Shelf price, app parser: ${outcome(after)}`);

// ---- 2b. Previous version → this one, from its saved results ----
const previousFile = join(DATA, `results_${PREVIOUS_VERSION}.csv`);
if (existsSync(previousFile)) {
  const saved = new Map(
    readCsv(previousFile).filter((r) => r.ocr === (MLKIT ? 'mlkit' : 'paddle')).map((r) => [r.image_filename, r]),
  );
  const previous = score(truth, (gt) => (saved.get(gt.image_filename) ?? {}) as unknown as ParsedLabel);
  console.log(`\nParser ${PREVIOUS_VERSION} → ${PARSER_VERSION} on ${SOURCE}'s text\n`);
  console.log('Store       Labels   Price          Club price*     Deal**          Whole label');
  for (const store of [...stores, 'ALL']) {
    const pick = (rows: Scored[]) => (store === 'ALL' ? rows : rows.filter((r) => r.gt.store === store));
    const [b, a] = [pick(previous), pick(after)];
    const club = (rows: Scored[]) => rows.filter((r) => r.gt.clubcard_price !== '');
    const deal = (rows: Scored[]) => rows.filter((r) => r.gt.deal_type !== '');
    if (store === 'ALL') console.log('-'.repeat(84));
    console.log(
      `${store.padEnd(11)} ${String(a.length).padStart(5)}   ` +
      `${change(share(b, 'standard_price'), share(a, 'standard_price'))}   ` +
      `${change(share(club(b), 'clubcard_price'), share(club(a), 'clubcard_price'))}    ` +
      `${change(share(deal(b), 'deal'), share(deal(a), 'deal'))}    ` +
      `${change(share(b, 'whole'), share(a, 'whole'))}`,
    );
  }
  console.log(`\nShelf price, ${PREVIOUS_VERSION}: ${outcome(previous)}`);
  console.log(`Shelf price, ${PARSER_VERSION}: ${outcome(after)}`);
  const fixed = after.filter((r, i) => r.ok.standard_price && !previous[i].ok.standard_price).map((r) => r.gt.image_filename);
  const broken = after.filter((r, i) => !r.ok.standard_price && previous[i].ok.standard_price).map((r) => r.gt.image_filename);
  console.log(`  now right (${fixed.length}): ${fixed.join(', ') || '–'}`);
  console.log(`  now wrong (${broken.length}): ${broken.join(', ') || '–'}`);
}

// ---- 2c. How the shelf price was checked with unit price x pack size (1.4.0) ----
const tally = (key: 'price_source' | 'price_check') => {
  const counts = new Map<string, { all: number; right: number }>();
  for (const r of after) {
    const k = String((r.res as unknown as ParseResult)[key] ?? 'blank');
    const c = counts.get(k) ?? { all: 0, right: 0 };
    c.all++;
    if (r.ok.standard_price) c.right++;
    counts.set(k, c);
  }
  return [...counts].sort((a, b) => b[1].all - a[1].all).map(([k, c]) => `${k} ${c.all} (${c.right} right)`).join(', ');
};
console.log(`\nShelf price source: ${tally('price_source')}`);
console.log(`Shelf price check:  ${tally('price_check')}`);
const confidentWrong = after.filter((r) => !r.ok.standard_price && (r.res as unknown as ParseResult).price_check === 'confirmed');
console.log(`CONFIDENT WRONG (wrong, but the check said confirmed; target 0): ${confidentWrong.length}`);
for (const r of confidentWrong) {
  console.log(`  ${r.gt.image_filename}  read ${String(r.res.standard_price)}  true ${r.gt.standard_price}`);
}

// ---- 3. Optional: list one store's remaining failures ----
const listStore = args.find((a) => !a.startsWith('--'));
if (listStore) {
  const rows = after.filter((r) => r.gt.store.toLowerCase() === listStore.toLowerCase() && !r.ok.whole);
  console.log(`\n${listStore}: ${rows.length} label(s) with the price, club price or deal still wrong\n`);
  const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v));
  for (const r of rows) {
    console.log(r.gt.image_filename);
    for (const f of APP_FIELDS) {
      if (!r.ok[f]) console.log(`   ${f.padEnd(15)} read: ${show(r.res[f]).padEnd(8)} true: ${show(r.gt[f])}`);
    }
  }
}

// ---- 4. Why the shelf price is blank or wrong: the OCR, or the rules? ----
// Each failure goes in exactly one category:
//   OCR_MISSED          blank, and the right price isn't anywhere in the OCR text
//   RULES_MISSED        blank, but the right price is in the OCR text
//   RULES_PICKED_WRONG  wrong number, and the right price is in the OCR text
//   OCR_MISREAD         wrong number, and the right price isn't in the OCR text
// Every label in the ground truth has a shelf price (for weighed items too, though
// per kg and per item can be hard to tell apart). If one ever had none and the parser
// gave a number, it would count as RULES_PICKED_WRONG.

type Category = 'OCR_MISSED' | 'RULES_MISSED' | 'RULES_PICKED_WRONG' | 'OCR_MISREAD';
const CATEGORIES: Category[] = ['OCR_MISSED', 'RULES_MISSED', 'RULES_PICKED_WRONG', 'OCR_MISREAD'];

// Does the price appear in what the OCR read, in any common form?
//   2.49  2,49  €2.49  249  "2 49" (superscript cents as separate text)
// and for prices under €1 also 99c and .99
function priceInOcr(price: number, pieces: OcrPiece[]): boolean {
  const [euros, cents] = price.toFixed(2).split('.');
  const texts = pieces.map((p) => p[1].trim());
  const joined = texts.join(' ');
  const forms = [
    new RegExp(String.raw`(?<![\d.,])${euros}[.,]${cents}(?!\d)`),     // 2.49, 2,49, €2.49
    new RegExp(String.raw`(?<![\d.,])${euros}${cents}(?![\d.,])`),      // 249
    new RegExp(String.raw`(?<![\d.,])${euros}\s+${cents}(?![\d.,])`),   // 2 49 in a row
  ];
  if (euros === '0') {
    forms.push(new RegExp(String.raw`(?<![\d.,])${cents}\s*c\b`, 'i')); // 99c
    forms.push(new RegExp(String.raw`(?<![\d])[.,]${cents}(?!\d)`));     // .99
  }
  if (forms.some((re) => re.test(joined))) return true;
  // "€2" and "49" read as separate pieces, not next to each other in reading order
  const hasEuros = texts.some((t) => new RegExp(String.raw`^€?\s*${euros}[.,]?$`).test(t));
  const hasCents = texts.some((t) => new RegExp(String.raw`^[.,]?${cents}$`).test(t));
  return hasEuros && hasCents;
}

const failures = after
  .filter((r) => !r.ok.standard_price)
  .map((r) => {
    const pieces = ocr[r.gt.image_filename] ?? [];
    const parsed = (r.res.standard_price ?? null) as number | null;
    const truePrice = r.gt.standard_price === '' ? null : Number(r.gt.standard_price);
    const inOcr = truePrice !== null && priceInOcr(truePrice, pieces);
    const category: Category =
      parsed === null
        ? (inOcr ? 'RULES_MISSED' : 'OCR_MISSED')
        : (inOcr || truePrice === null ? 'RULES_PICKED_WRONG' : 'OCR_MISREAD');
    return {
      label_id: r.gt.image_filename,
      store: r.gt.store,
      true_price: truePrice === null ? '' : truePrice.toFixed(2),
      parsed_price: parsed === null ? '' : parsed.toFixed(2),
      category,
      ocr_text: pieces.map((p) => p[1]).join(' | '),
    };
  });

console.log(`\nShelf price failures by cause, app parser ${PARSER_VERSION} on ${SOURCE}'s text (${failures.length} of ${after.length} labels)\n`);
const col = (t: string, w: number) => t.padStart(w);
console.log(`${'Store'.padEnd(11)}${CATEGORIES.map((c) => col(c, 20)).join('')}${col('Total', 8)}`);
for (const store of [...stores, 'ALL']) {
  const mine = store === 'ALL' ? failures : failures.filter((f) => f.store === store);
  if (store === 'ALL') console.log('-'.repeat(11 + 20 * CATEGORIES.length + 8));
  console.log(`${store.padEnd(11)}${CATEGORIES.map((c) => col(String(mine.filter((f) => f.category === c).length), 20)).join('')}${col(String(mine.length), 8)}`);
}
for (const c of CATEGORIES) {
  const ids = failures.filter((f) => f.category === c).map((f) => f.label_id);
  console.log(`\n${c} (${ids.length})`);
  if (ids.length) console.log(`  ${ids.join(', ')}`);
}

const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const CSV_COLUMNS = ['label_id', 'store', 'true_price', 'parsed_price', 'category', 'ocr_text'] as const;
const outDir = join(process.cwd(), 'scripts', 'output');
const outName = MLKIT ? 'price_failures.csv' : 'price_failures_paddle.csv';
mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, outName),
  [CSV_COLUMNS.join(','), ...failures.map((f) => CSV_COLUMNS.map((k) => csvCell(f[k])).join(','))].join('\n') + '\n',
  'utf-8',
);
console.log(`\nPer-label rows written to scripts/output/${outName}`);
