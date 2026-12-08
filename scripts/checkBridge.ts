// Checks the bridge (parser output → confirm card) and the deal calculator
// on real capstone labels and worked examples.
//
// Run from the project folder:   npx tsx scripts/checkBridge.ts

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { basketTotal, lineTotal } from '../lib/dealCalculator';
import { fixReadings } from '../lib/labelParser/fromMlKit';
import { parseLabel, type OcrPiece } from '../lib/labelParser/parseLabel';
import { draftToBasketItem, toConfirmDraft } from '../lib/labelParser/toConfirmDraft';
import type { BasketItem } from '../types';
import { readCsv } from './csv';

const DATA = join(process.cwd(), 'parser-data');
const ocr: Record<string, OcrPiece[]> = JSON.parse(readFileSync(join(DATA, 'p2b_ocr_raw.json'), 'utf-8'));
const truth = readCsv(join(DATA, 'ground_truth.csv'));

let failures = 0;
function expect(what: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✘'} ${what}${ok ? '' : `\n     got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
}
const draft = (image: string, store: string) => toConfirmDraft(parseLabel(ocr[`${image}.jpg`], store), store);

// ---- 1. Real labels through parser + bridge (store names as the app spells them) ----
console.log('Real labels\n');
const tesco005 = draft('Tesco_005', 'Tesco');
expect('Tesco_005 "Any 2 for €5" is a 2 for €5 deal', [tesco005.deal?.deal_type, tesco005.deal?.deal_qty, tesco005.deal?.deal_price], ['price', 2, 5]);
expect('Tesco_005 deal is Clubcard only', tesco005.deal?.club_only, true);
expect('Tesco_005 club card name comes from the store', tesco005.club_card_name, 'Tesco Clubcard');

const dunnes042 = draft('Dunnes_042', 'Dunnes Stores');
expect('Dunnes_042 "Cheapest Item Free" is 3 for 2', [dunnes042.deal?.deal_type, dunnes042.deal?.deal_qty, dunnes042.deal?.deal_pay_qty], ['qty', 3, 2]);
expect('Dunnes_042 deal is not club only (no club price on Dunnes labels)', dunnes042.deal?.club_only, false);

expect('Dunnes_018 "ONLY" price is €4', draft('Dunnes_018', 'Dunnes Stores').price, 4);

const lidl026 = draft('Lidl_026', 'Lidl');
expect('Lidl_026 loose plums are flagged as possibly weighed', lidl026.possiblyWeighed, true);
expect('Lidl_026 cannot go into the basket', draftToBasketItem(lidl026, 'x', 'scan'), null);

const lidl032 = draft('Lidl_032', 'Lidl');
expect('Lidl_032 "3 for" pre-fills quantity 3 and asks for the rest', [lidl032.deal?.deal_qty, lidl032.state.deal], [3, 'check']);
expect('Lidl_032 cannot go into the basket until the deal is completed', draftToBasketItem(lidl032, 'x', 'scan'), null);

const tesco001 = draft('Tesco_001', 'Tesco');
expect('Tesco_001 shelf 99c, Clubcard 69c', [tesco001.price, tesco001.club_card_price, tesco001.state.club_card_price], [0.99, 0.69, 'found']);

// ---- 1b. From the first fresh in-store test set (Dec 2026), as ML Kit read them ----
// [left, top, right, bottom, text] → an OCR piece
const piece = ([l, t, r, b, text]: [number, number, number, number, string]): OcrPiece =>
  [[[l, t], [r, t], [r, b], [l, b]], text, 1];
const shop = (store: string, rows: [number, number, number, number, string][]) =>
  toConfirmDraft(parseLabel(fixReadings(rows.map(piece)), store, { width: 1600, height: 900 }), store);

const peppers = shop('Lidl', [
  [253, 308, 415, 404, '0.79'], [92, 316, 242, 330, 'Without Lidl Plus'], [259, 441, 399, 463, 'With Lidl Plus'],
  [255, 468, 395, 515, '-25 %'], [254, 516, 481, 654, '0.59'], [129, 634, 249, 654, 'Max 15 units'],
]);
expect('Lidl red peppers: shelf €0.79, Lidl Plus €0.59 (not swapped)', [peppers.price, peppers.club_card_price], [0.79, 0.59]);

const courgettes = shop('Lidl', [
  [75, 219, 122, 240, '500g'], [235, 264, 368, 354, '1.59'], [86, 266, 225, 283, 'Without Lidl Plus'],
  [130, 330, 224, 351, '1 KG =3.18'], [237, 387, 366, 408, 'With Lidl Plus'], [233, 413, 354, 457, '-50%'],
  [230, 460, 435, 584, '0.79'], [123, 542, 219, 563, '1 KG =1.58 /'],
]);
expect('Lidl courgettes: Lidl Plus €0.79 found beside its "1 KG = 1.58"', [courgettes.price, courgettes.club_card_price], [1.59, 0.79]);

const lettuce = shop('Dunnes Stores', [
  [661, 208, 1334, 607, '€7.79'], [141, 303, 667, 350, 'LITTLE GEM LETTUCE'], [143, 368, 209, 404, '2:S'],
  [982, 573, 1235, 622, '89.5c each'],
]);
expect('Dunnes lettuce "€7.79" against 2 x 89.5c is shown for checking', lettuce.state.price, 'check');

const milk = shop('Dunnes Stores', [
  [214, 406, 535, 447, 'GOLDEN VALE'], [982, 435, 1305, 588, '.69'], [220, 520, 272, 553, '2L'],
  [1020, 713, 1297, 762, '€ 1.35per !itre'],
]);
expect('Dunnes milk ".69" with "€1.35 per !itre" x 2L → €2.69', [milk.price, milk.state.price], [2.69, 'found']);

const oatDrink = shop('Dunnes Stores', [[902, 116, 1421, 459, '2 .99'], [977, 138, 1096, 513, '2'], [796, 321, 842, 477, '€']]);
expect('Dunnes oat drink "2 .99" → €2.99', oatDrink.price, 2.99);

const clementines = shop('Aldi', [
  [88, 234, 572, 452, '2.49'], [921, 358, 1372, 425, 'MULTI-BUY'], [890, 508, 1384, 566, 'BUY 2 FOR EL.00'],
  [116, 532, 596, 586, 'Clementines 750g'], [127, 802, 352, 848, '€3.32 per kg'],
]);
expect('Aldi "BUY 2 FOR EL.00" asks for a 2-for deal', [clementines.price, clementines.deal?.deal_qty, clementines.state.deal], [2.49, 2, 'check']);

// ---- 2. Summary over all 207 labels ----
const states = { price: {} as Record<string, number>, club_card_price: {} as Record<string, number>, deal: {} as Record<string, number> };
let ready = 0;
for (const row of truth) {
  const d = toConfirmDraft(parseLabel(ocr[row.image_filename], row.store), row.store);
  for (const f of ['price', 'club_card_price', 'deal'] as const) states[f][d.state[f]] = (states[f][d.state[f]] ?? 0) + 1;
  if (draftToBasketItem(d, 'x', 'scan')) ready++;
}
console.log('\nConfirm card states over all 207 labels');
for (const f of ['price', 'club_card_price', 'deal'] as const) console.log(`  ${f.padEnd(16)} ${JSON.stringify(states[f])}`);
console.log(`  could be added straight away (before the shopper's check): ${ready} of ${truth.length}`);

// ---- 3. Deal calculator worked examples ----
console.log('\nDeal calculator\n');
const item = (over: Partial<BasketItem>): BasketItem => ({
  id: 't', product_name: 'Test', store_name: 'Tesco', price: 1.2, club_card_price: null,
  club_card_name: 'Tesco Clubcard', deal: null, quantity: 1, source: 'manual',
  barcode: null, image_url: null, category: null, ...over,
});
const noCard = () => false;
const hasCard = () => true;
const threeFor2 = { deal_type: 'qty' as const, deal_qty: 3, deal_pay_qty: 2, deal_price: null, club_only: false };

expect('€1.20, 3 for 2, quantity 4 → €3.60', lineTotal(item({ deal: threeFor2, quantity: 4 }), noCard), 3.6);
expect('€1.50, 3 for €4, quantity 4 → €5.50',
  lineTotal(item({ price: 1.5, quantity: 4, deal: { deal_type: 'price', deal_qty: 3, deal_price: 4, deal_pay_qty: null, club_only: false } }), noCard), 5.5);
expect('€1.20, Clubcard €1.00, quantity 2, with the card → €2.00', lineTotal(item({ club_card_price: 1, quantity: 2 }), hasCard), 2);
expect('same, without the card → €2.40', lineTotal(item({ club_card_price: 1, quantity: 2 }), noCard), 2.4);
const clubDeal = { deal_type: 'price' as const, deal_qty: 2, deal_price: 5, deal_pay_qty: null, club_only: true };
expect('€3.50, Clubcard-only 2 for €5, quantity 2, with the card → €5.00', lineTotal(item({ price: 3.5, quantity: 2, deal: clubDeal }), hasCard), 5);
expect('same, without the card → €7.00', lineTotal(item({ price: 3.5, quantity: 2, deal: clubDeal }), noCard), 7);
expect('basket of the two lines above, without the card → €10.60',
  basketTotal([item({ deal: threeFor2, quantity: 4 }), item({ price: 3.5, quantity: 2, deal: clubDeal })], noCard), 10.6);

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
if (failures) process.exitCode = 1;
