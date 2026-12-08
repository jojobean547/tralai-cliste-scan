// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Checks reading the big price a second time (lib/priceReread.ts). No phone needed:
// the second reading's text is given here as ML Kit might return it.
//   npx tsx scripts/checkPriceReread.ts

import type { OcrPiece } from '../lib/labelParser/extractFromOcr';
import { PRICE_REREAD, scanToForm } from '../lib/labelScan';
import { applyReread, centsFound, priceFromReread, rereadBox } from '../lib/priceReread';

let failures = 0;
function expect(what: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✘'} ${what}${ok ? '' : `\n     got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
}

// x, y, width, height, as in the oat drink scans
const p = (text: string, x: number, y: number, w: number, h: number): OcrPiece => [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]], text, 1];
const frame = { width: 1600, height: 622 };

// Dunnes, Flahavan's Vitamin Rich Oat Drink €2.99: the big 2 read as "()"
const oat = [
  p('FLAHAVANS', 96, 102, 358, 44), p('.99', 1163, 114, 346, 183), p('VITAMiN RICH', 100, 172, 403, 47),
  p('OAT DRINK', 112, 245, 310, 42), p('1LTR', 124, 314, 138, 40), p('€', 832, 343, 49, 150),
  p('()', 753, 352, 89, 116), p('5099801006 39 2', 141, 423, 248, 34),
];
const box = rereadBox(oat, frame);
expect('oat drink: the price area, from the € to the cents', box, { x: 832, y: 68, width: 705, height: 486 });
expect('oat drink: cents', centsFound(oat), '99');

// What the second reading might say
expect('"€2.99"', priceFromReread('€2.99', '99'), 2.99);
expect('"2 .99"', priceFromReread('2 .99', '99'), 2.99);
expect('"Z.99" (Z read for 2)', priceFromReread('Z.99', '99'), 2.99);
expect('"2" alone', priceFromReread('2', '99'), 2.99);
expect('"l.69" (l read for 1)', priceFromReread('l.69', '69'), 1.69);
expect('other cents: not believed', priceFromReread('2.49', '99'), null);
expect('nothing read', priceFromReread('', '99'), null);
expect('words: nothing', priceFromReread('OAT DRINK', '99'), null);

// The card: the price only the second reading found is filled in, and must be checked
const filled = scanToForm(oat, 'Dunnes Stores', frame, [], { box: box!, text: '€2.99' });
expect('oat drink: €2.99 filled in', filled.form.priceText, '2.99');
expect('…and the card asks to check it', [filled.state.price, filled.notes.includes(PRICE_REREAD)], ['check', true]);
const without = scanToForm(oat, 'Dunnes Stores', frame);
expect('without a second reading: no price, as before', [without.form.priceText, without.state.price], ['', 'missing']);
const failed = scanToForm(oat, 'Dunnes Stores', frame, [], { box: box!, text: '' });
expect('second reading found nothing: as before', [failed.form.priceText, failed.state.price], ['', 'missing']);

// A price already read is never changed by the second reading
const broccoli = [
  p('.69', 990, 327, 200, 150), p('MY FAMILY', 157, 336, 300, 30), p('c1', 686, 340, 100, 263),
  p('FAVOURITES FRESH', 164, 389, 400, 32), p('BROCCOLI', 170, 444, 250, 30), p('500GM', 177, 495, 150, 29),
  p('€', 641, 510, 40, 93), p('€3.38per kg', 929, 610, 300, 34),
];
const bframe = { width: 1600, height: 720 };
const bbox = rereadBox(broccoli, bframe)!;
expect('broccoli: €1.69 worked out from €3.38 per kg × 500g', scanToForm(broccoli, 'Dunnes Stores', bframe).form.priceText, '1.69');
expect('broccoli: a second reading that agrees is used, no extra check',
  [applyReread(broccoli, 'Dunnes Stores', bframe, { box: bbox, text: '1.69' }).filled, scanToForm(broccoli, 'Dunnes Stores', bframe, [], { box: bbox, text: '1.69' }).state.price], [false, 'found']);
expect('broccoli: a second reading that disagrees is ignored',
  scanToForm(broccoli, 'Dunnes Stores', bframe, [], { box: bbox, text: '7.69' }).form.priceText, '1.69');

// Labels that read fine are never read again
expect('a price read whole: nothing to read again', rereadBox([p('€3.25', 400, 200, 300, 150), p('BEANS', 50, 50, 200, 40)], frame), null);
expect('small cents ("SAVE 45c" kind): not the price', rereadBox([p('€3.25', 400, 200, 300, 150), p('45', 900, 500, 40, 30)], frame), null);

console.log(failures === 0 ? '\nAll checks passed' : `\n${failures} check(s) failed`);
if (failures > 0) process.exit(1);
