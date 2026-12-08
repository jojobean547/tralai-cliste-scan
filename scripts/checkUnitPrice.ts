// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Checks rebuilding a shelf price from unit price x pack size (lib/labelParser/unitPrice.ts),
// and how the parser uses it (lib/labelParser/parseLabel.ts). No phone needed.
//   npx tsx scripts/checkUnitPrice.ts
//
// The label texts are copied from real labels: first as PaddleOCR read them (the
// capstone), then as ML Kit read the same photos on the phone.

import type { OcrPiece } from '../lib/labelParser/extractFromOcr';
import { parseLabel } from '../lib/labelParser/parseLabel';
import {
  expectedPrices, expectedPricesFromText, fitsExpected, parsePackSizes, parseUnitPrices, pointGuessedPricesFromText,
} from '../lib/labelParser/unitPrice';

let failures = 0;
function expect(what: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✘'} ${what}${ok ? '' : `\n     got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
}
const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;
const unit = (text: string) => parseUnitPrices([text]).map((u) => [round(u.valueEur), u.per, u.perQuantity, round(u.precisionEur, 5)]);
const pack2 = (texts: string[]) => parsePackSizes(texts).map((p) => [round(p.quantity), p.unit] as const);
const pack = (text: string) => parsePackSizes([text]).map((p) => [round(p.quantity), p.unit]);

// ─── Unit prices, in every form seen on the labels ───
expect('€4.52 per litre', unit('€4.52 per litre'), [[4.52, 'litre', 1, 0.005]]);
expect('€2.98 per kg', unit('€2.98 per kg'), [[2.98, 'kg', 1, 0.005]]);
expect('€ 5.50per kg', unit('€ 5.50per kg'), [[5.5, 'kg', 1, 0.005]]);
expect('€3.18perk (cut off)', unit('€3.18perk'), [[3.18, 'kg', 1, 0.005]]);
expect('€17.89per ko (OCR slip)', unit('€17.89per ko'), [[17.89, 'kg', 1, 0.005]]);
expect('€11.87/KGM', unit('€11.87/KGM'), [[11.87, 'kg', 1, 0.005]]);
expect('€0.53/MTK', unit('€0.53/MTK'), [[0.53, 'metre', 1, 0.005]]);
expect('€16.0/KGM: one decimal printed', unit('€16.0/KGM'), [[16, 'kg', 1, 0.05]]);
expect('€4. 88/KGM (ML Kit, space after the point)', unit('€4. 88/KGM'), [[4.88, 'kg', 1, 0.005]]);
expect('€ 9 99per kg (point read as a space)', unit('€ 9 99per kg'), [[9.99, 'kg', 1, 0.005]]);
expect('€60 per itre (ML Kit)', unit('€60 per itre'), [[60, 'litre', 1, 0.5]]);
expect('1KG=8.32', unit('1KG=8.32'), [[8.32, 'kg', 1, 0.005]]);
expect('1 KG 8.32 (ML Kit, "=" not read)', unit('1 KG 8.32'), [[8.32, 'kg', 1, 0.005]]);
expect('1L=13.83', unit('1L=13.83'), [[13.83, 'litre', 1, 0.005]]);
expect('1KG=8.33/Max6units', unit('1KG=8.33/Max6units'), [[8.33, 'kg', 1, 0.005]]);
expect('1KG-4.20/3.50: two pack sizes, two prices', unit('1KG-4.20/3.50'), [[4.2, 'kg', 1, 0.005], [3.5, 'kg', 1, 0.005]]);
expect('1 piece = 0.29', unit('1 piece = 0.29'), [[0.29, 'each', 1, 0.005]]);
expect('100 sheets = 1.35', unit('100 sheets = 1.35'), [[1.35, 'sheet', 100, 0.005]]);
expect('32.3c Each', unit('32.3c Each'), [[0.323, 'each', 1, 0.0005]]);
expect('99.9cEach', unit('99.9cEach'), [[0.999, 'each', 1, 0.0005]]);
expect('81.7c per metr', unit('81.7c per metr'), [[0.817, 'metre', 1, 0.0005]]);
expect('7.6c per metre', unit('7.6c per metre'), [[0.076, 'metre', 1, 0.0005]]);
expect('Tesco prints two (Clubcard and regular)', parseUnitPrices(['€60 per litre', '€120 per litre']).map((u) => u.valueEur), [60, 120]);
expect('a shelf price is not a unit price', unit('€2.49'), []);
expect('a deposit is not a unit price', unit('+ €0.15 Deposit'), []);

// ─── Pack sizes ───
expect('330ml', pack('Not from Concentrate 330ml'), [[0.33, 'litre']]);
expect('Pack400g', pack('Origin:See Pack400g'), [[0.4, 'kg']]);
expect('500GM', pack('500GM'), [[0.5, 'kg']]);
expect('450gm', pack('Pie 450gm'), [[0.45, 'kg']]);
expect('165GRM', pack('165GRM'), [[0.165, 'kg']]);
expect('250G RM (ML Kit)', pack('250G RM'), [[0.25, 'kg']]);
expect('1L', pack('Oat Drink 1L'), [[1, 'litre']]);
expect('1 Litre', pack('Drink 1 Litre'), [[1, 'litre']]);
expect('75MI and 75 MI (OCR for ml)', [pack('T/Paste 75MI'), pack('Blue 75 MI')], [[[0.075, 'litre']], [[0.075, 'litre']]]);
expect('15EA', pack('15EA'), [[15, 'each']]);
expect("12's, 12'S, 12S", [pack("12's"), pack("12'S"), pack('12S')], [[[12, 'each']], [[12, 'each']], [[12, 'each']]]);
expect('2PK, 3 pack', [pack('BAR 2PK'), pack('3 pack')], [[[2, 'each']], [[3, 'each']]]);
expect('25MTRS', pack('325MMX25MTRS'), [[25, 'metre']]);
expect('2 Rollsx100 Sheets = 200 sheets', pack('2 Rollsx100 Sheets'), [[200, 'sheet']]);
expect('4 Rollsx60 Sheets = 240 sheets', pack('4 Rollsx60 Sheets'), [[240, 'sheet']]);
expect("80's/250g: the count and the weight", pack("80's/250g"), [[0.25, 'kg'], [80, 'each']]);
expect('12x330 = 12 cans of 330ml', pack('12x330'), [[3.96, 'litre']]);
expect('4PK34GRM = 4 x 34g', pack('4PK34GRM'), [[0.136, 'kg'], [4, 'each']]);
expect('5x24g', pack('5x24g'), [[0.12, 'kg'], [5, 'each']]);
expect('250g/300g: both', pack('250g/300g'), [[0.25, 'kg'], [0.3, 'kg']]);
expect('"1KG=8.32" is a unit price, not a 1 kg pack', parsePackSizes(['1KG=8.32']), []);
expect("Lidl's code \"1M\" only counts as metres", pack('1M'), [[1, 'metre']]);

// ─── Expected prices on real labels ───
// [label, OCR texts, the true shelf price]
const LABELS: [string, string[], number][] = [
  // as PaddleOCR read them (the cases in the 1.4.0 plan)
  ['Aldi_002', ['Not from Concentrate 330ml', '€4.52 per litre'], 1.49],
  ['Aldi_007', ['Origin: See Pack 125g', '€23.12 per kg'], 2.89],
  ['Lidl_003', ['95g', '1KG=8.32'], 0.79],
  ['Lidl_019', ['4 Rollsx60 Sheets', '100 sheets = 0.77'], 1.85],
  ['SuperValu_016', ['€23.11/KGM', '454GRM'], 10.49],
  ['Dunnes_033', ["12'S", '35.0c each'], 4.2],
  ['Dunnes_035', ['325MMX25MTRS', '25M', '7.6c per metre'], 1.89],
  ['Tesco_018', ['T/Paste 75MI', '€60 per litre', '€120 per litre'], 9.0],
  ['Centra_021', ['250GRM', '€4.88/KGM'], 1.22],
  // as ML Kit read them on the phone
  ['Lidl_003 (ML Kit)', ['95g', '1 KG 8.32'], 0.79],
  ['Tesco_018 (ML Kit)', ['T/Paste 75MI', '€60 per itre', '€120 per litre 260727'], 9.0],
  ['Centra_021 (ML Kit)', ['250G RM', '€4. 88/KGM'], 1.22],
  ['Dunnes_010 (ML Kit)', ['12S', '44.2c each'], 5.3],
  ['Dunnes_031 (ML Kit)', ['F&F BAGS 15PK', '15 EA', '7.3c each'], 1.1],
  ['Centra_020 (ML Kit)', ['4PK 34GRM', '€18.38/KGM'], 2.5],
  ['Lidl_013 (ML Kit)', ['250g/300g', '1 KG= 3.96 / 3.30'], 0.99],
];
for (const [label, texts, price] of LABELS) {
  const fits = expectedPricesFromText(texts).filter((e) => fitsExpected(price, e));
  expect(`${label}: €${price.toFixed(2)} fits unit price x pack size`, fits.length > 0, true);
}
const clingfilm = expectedPricesFromText(['25M', '7.6c per metre'])[0];
expect('Dunnes_035: 7.6c x 25m = €1.90, and €1.89 is within the rounding', [round(clingfilm.priceEur, 2), fitsExpected(1.89, clingfilm)], [1.9, true]);
expect('…but €1.85 is not', fitsExpected(1.85, clingfilm), false);
expect('a metre price never pairs with grams', expectedPrices(parseUnitPrices(['€0.53/MTK']), parsePackSizes(['400g'])), []);
expect("Lidl's \"1M\" code never pairs with a price per kg", expectedPricesFromText(['1M', '1KG=8.32']), []);

// ─── In the parser ───
const piece = (text: string, x: number, y: number, w: number, h: number): OcrPiece => [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]], text, 1];

// Dunnes_010 as ML Kit read it: only the cents of the big price
const eggs = [
  piece('DUNNES STORES', 20, 10, 300, 30), piece('30', 260, 60, 60, 50), piece('FREE RANGE EGGS', 20, 140, 300, 30),
  piece('12S', 20, 180, 60, 30), piece('€', 120, 70, 30, 40), piece('44.2c each', 20, 230, 150, 25),
];
const eggsRead = parseLabel(eggs, 'Dunnes');
expect('cents only, plus unit price: rebuilt with the cents', [eggsRead.standard_price, eggsRead.price_source, eggsRead.price_check], [5.3, 'rebuilt_with_cents', 'confirmed']);

// Unit price and pack size only
const raspberries = [piece('Raspberries', 20, 10, 200, 30), piece('Origin: See Pack 125g', 20, 50, 300, 25), piece('€23.12 per kg', 20, 90, 200, 25)];
const rasp = parseLabel(raspberries, 'Aldi');
expect('no price read: rebuilt from the unit price, to be checked', [rasp.standard_price, rasp.price_source, rasp.price_check], [2.89, 'rebuilt', 'not_checked']);

// Dunnes_012: half price, the old price is bigger
const pringles = [
  piece('Vinegar 165gm', 20, 10, 200, 25), piece('HALF', 20, 50, 80, 30), piece('€3.49', 200, 40, 150, 70),
  piece('€1.74', 200, 130, 120, 60), piece('€10.55per kg', 20, 220, 200, 25),
];
const half = parseLabel(pringles, 'Dunnes');
expect('a price the unit price disagrees with is swapped for one it agrees with', [half.standard_price, half.price_check], [1.74, 'confirmed']);

const confirmed = parseLabel([piece('€2.89', 100, 20, 150, 80), ...raspberries], 'Aldi');
expect('read and agrees: confirmed', [confirmed.standard_price, confirmed.price_source, confirmed.price_check], [2.89, 'read', 'confirmed']);
const wrong = parseLabel([piece('€3.89', 100, 20, 150, 80), ...raspberries], 'Aldi');
expect('read and disagrees, nothing better: kept, marked mismatch', [wrong.standard_price, wrong.price_check], [3.89, 'mismatch']);
const noUnit = parseLabel([piece('€2.49', 100, 20, 150, 80)], 'Aldi');
expect('no unit price: nothing to check', [noUnit.price_source, noUnit.price_check], ['read', 'no_unit_price']);

// Tesco_018: Clubcard €4.50 at €60 per litre, shelf €9 at €120 per litre
const toothpaste = [
  piece('T/Paste 75MI', 20, 10, 200, 25), piece('€9', 40, 60, 80, 70), piece('€4.50', 300, 60, 120, 70),
  piece('€60 per litre', 300, 140, 150, 20), piece('€120 per litre', 40, 140, 150, 20), piece('Clubcard', 300, 170, 100, 20), piece('Price', 300, 195, 60, 20),
];
const tesco = parseLabel(toothpaste, 'Tesco');
expect('the Clubcard unit price checks the Clubcard price, not the shelf price', [tesco.standard_price, tesco.clubcard_price, tesco.price_check], [9, 4.5, 'confirmed']);

// ─── Rules added in the same version (1.4.0), from the first run ───
const frame = { width: 1600, height: 1000 };

// Neighbouring labels side by side (Lidl, batch 1): the one in the middle wins...
const shelf = [piece('1.49', 300, 450, 140, 80), piece('0.95', 760, 455, 140, 76), piece('1.99', 1200, 450, 140, 82)];
expect('labels side by side: the price in the middle of the photo', parseLabel(shelf, 'Lidl', frame).standard_price, 0.95);
// ...and the label next door's unit price can't swap it back
const shelfWithUnits = [...shelf, piece('200g', 300, 400, 60, 15), piece('1 KG=7.45', 320, 540, 80, 12)];
expect("…and the next label's unit price can't swap it back", parseLabel(shelfWithUnits, 'Lidl', frame).standard_price, 0.95);
// One label, old price beside the new one and smaller (Dunnes_013): the big one stays
const tea = [piece('Tea 80\'s', 700, 120, 250, 58), piece('€4.00', 750, 313, 274, 90), piece('3.00', 1090, 351, 383, 126), piece('3.7c each', 1190, 500, 230, 37)];
expect('old price beside the new one on the same label: the new one stays', parseLabel(tea, 'Dunnes', { width: 1600, height: 560 }).standard_price, 3);

// Dates are never prices
expect('"End 22.07 26" is a date', parseLabel([piece('€5.99', 100, 50, 200, 60), piece('End 22.07 26', 100, 300, 300, 70)], 'SuperValu', frame).standard_price, 5.99);

// A barcode after "3 FOR" in reading order is not a deal price; "5.00" is the deal total
const aero = [piece('3 FOR', 50, 20, 150, 60), piece('762220231', 300, 30, 400, 100), piece('5.00', 300, 150, 300, 150), piece('€2.25', 900, 200, 160, 60)];
const aeroRead = parseLabel(aero, 'SuperValu');
expect('"3 FOR … 5.00" beside "€2.25": a deal and the price for one', [aeroRead.standard_price, aeroRead.deal_type, aeroRead.deal_qty, aeroRead.deal_price], [2.25, 'price', 3, 5]);

// Centra: the price with "Each" under its right-hand end, even when read as the deal price
const drumsticks = [piece('3 For', 696, 182, 253, 111), piece('4.25', 88, 315, 544, 265), piece('10.00', 632, 315, 679, 265), piece('Each', 452, 538, 151, 59)];
const centra = parseLabel(drumsticks, 'Centra');
expect('Centra: "Each" marks the price for one; the other is the deal', [centra.standard_price, centra.deal_qty, centra.deal_price], [4.25, 3, 10]);

// Dunnes' big "€525" is €5.25; Tesco's "€118" toothbrush stays €118
expect('Dunnes "€525": the point was missed', parseLabel([piece('€525', 100, 50, 300, 120), piece('95g', 100, 200, 60, 20)], 'Dunnes').standard_price, 5.25);
expect('Tesco "€118" is €118', parseLabel([piece('€118', 100, 50, 300, 120), piece('Elec T/Brush', 100, 200, 200, 20)], 'Tesco').standard_price, 118);

// An extra digit read into the price, repaired only because the unit price says so
const gelato = [piece('350GM', 20, 260, 170, 40), piece('€59.99', 840, 70, 500, 380), piece('€17.11per kg', 980, 400, 340, 60)];
const gel = parseLabel(gelato, 'Dunnes');
expect('"€59.99" with €17.11/kg x 350g: €5.99', [gel.standard_price, gel.price_check], [5.99, 'confirmed']);
const noUnitGelato = parseLabel([piece('€59.99', 840, 70, 500, 380)], 'Dunnes');
expect('…without the unit price it stays as read', noUnitGelato.standard_price, 59.99);

// ---- 1.5.0, from the first fresh in-store test set ----
const guessFits = (texts: string[], price: number) => pointGuessedPricesFromText(texts).some((e) => fitsExpected(price, e));
expect('"€778per ka" x 500gm can confirm €3.89 (point dropped)', guessFits(['€778per ka', '500gm'], 3.89), true);
expect('"€654/LTR" x 520MLS can confirm €3.40', guessFits(['€654/LTR', '520MLS'], 3.4), true);
expect('"€65/KGM" x 4PK x 115GRM can confirm €2.99', guessFits(['€65/KGM', '& VAN 4PK', '115GRM'], 2.99), true);
expect('a point guess never confirms a random price', guessFits(['€778per ka', '500gm'], 2.5), false);
expect('"€120 per litre" is still €120 for rebuilding', round(expectedPricesFromText(['€120 per litre', '75MI'])[0].priceEur), 9);
expect('"& VAN 4PK" + "115GRM" is also a 460g pack', pack2(['& VAN 4PK', '115GRM']).some(([q, u]) => q === 0.46 && u === 'kg'), true);

console.log(failures === 0 ? '\nAll checks passed' : `\n${failures} check(s) failed`);
if (failures > 0) process.exit(1);
