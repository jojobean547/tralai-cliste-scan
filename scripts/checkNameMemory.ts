// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Checks names confirmed before (lib/nameMemory.ts) and the name on a scanned
// label's card (lib/labelScan.ts). No phone needed.
//   npx tsx scripts/checkNameMemory.ts

import { NAME_FROM_LABEL, scanToForm } from '../lib/labelScan';
import type { OcrPiece } from '../lib/labelParser/extractFromOcr';
import { readSavedNames, recallName, rememberName, rememberPhoto, type NameMemory } from '../lib/nameMemory';

let failures = 0;
function expect(what: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✘'} ${what}${ok ? '' : `\n     got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
}

const now = new Date('2026-12-08T12:00:00Z');
let mem: NameMemory = {};

// ─── By barcode ───
mem = rememberName(mem, { barcode: '5000157024671', store: 'Tesco', readName: 'Heinz Beanz 415g', name: 'Heinz Baked Beans 415g' }, now);
expect('same barcode, any store', recallName(mem, { barcode: '5000157024671', store: 'Lidl', readName: '' }), { name: 'Heinz Baked Beans 415g', by: 'barcode', imageUrl: null });
expect('spaces in the barcode don\'t matter', recallName(mem, { barcode: '5000 1570 24671', store: 'Tesco', readName: '' })?.name, 'Heinz Baked Beans 415g');
expect('another barcode: nothing', recallName(mem, { barcode: '5011069164584', store: 'Tesco', readName: '' }), null);

// A shop's own code only counts in that shop
mem = rememberName(mem, { barcode: '2058262000000', store: 'Centra', readName: '', name: 'Meadowfield Back Joint 1kg' }, now);
expect("shop's own code, same shop", recallName(mem, { barcode: '2058262000000', store: 'Centra', readName: '' })?.name, 'Meadowfield Back Joint 1kg');
expect("shop's own code, another shop: nothing", recallName(mem, { barcode: '2058262000000', store: 'SuperValu', readName: '' }), null);

// ─── By label (no barcode) ───
mem = rememberName(mem, { barcode: null, store: 'SuperValu', readName: 'Gnale Fresh Milk Plastic 2l', name: 'Golden Vale Fresh Milk 2l' }, now);
expect('same label read the same way, same store', recallName(mem, { barcode: null, store: 'SuperValu', readName: 'GNALE FRESH MILK PLASTIC 2L' }), { name: 'Golden Vale Fresh Milk 2l', by: 'label', imageUrl: null });
expect('same label, another store: nothing', recallName(mem, { barcode: null, store: 'Dunnes Stores', readName: 'Gnale Fresh Milk Plastic 2l' }), null);
expect('"Dunnes Stores" and "Dunnes" are the same store',
  recallName(rememberName({}, { barcode: null, store: 'Dunnes Stores', readName: 'Siucra Sugar 3kg', name: 'Siúcra Sugar 3kg' }, now), { barcode: null, store: 'Dunnes', readName: 'Siucra Sugar 3kg' })?.name, 'Siúcra Sugar 3kg');
expect('barcode wins over label', recallName(
  rememberName(mem, { barcode: null, store: 'Tesco', readName: 'Heinz Beanz 415g', name: 'Beans (label)' }, now),
  { barcode: '5000157024671', store: 'Tesco', readName: 'Heinz Beanz 415g' })?.by, 'barcode');

// ─── Corrections and limits ───
mem = rememberName(mem, { barcode: '5000157024671', store: 'Tesco', readName: '', name: 'Heinz Beanz 415g' }, now);
expect('a later name replaces the earlier one', recallName(mem, { barcode: '5000157024671', store: 'Tesco', readName: '' })?.name, 'Heinz Beanz 415g');
expect('an empty name is not remembered', rememberName({}, { barcode: '5000157024671', store: 'Tesco', readName: 'x', name: '  ' }, now), {});
expect('too short a label read is not remembered', Object.keys(rememberName({}, { barcode: null, store: 'Lidl', readName: 'ab', name: 'Apples' }, now)), []);
let many: NameMemory = {};
for (let i = 0; i < 5; i++) many = rememberName(many, { barcode: null, store: 'Lidl', readName: `item number ${i}`, name: `Item ${i}` }, new Date(now.getTime() + i * 1000), 3);
expect('only the most recent are kept', Object.values(many).map((e) => e.name).sort(), ['Item 2', 'Item 3', 'Item 4']);

// ─── Photos kept with the names ───
let pics: NameMemory = rememberName({}, { barcode: '5011069164584', store: 'Centra', readName: 'Galtee Value Smoke Rash', name: 'Galtee Rashers', imageUrl: 'https://img/a.jpg' }, now);
expect('photo comes back with the name', recallName(pics, { barcode: null, store: 'Centra', readName: 'Galtee Value Smoke Rash' })?.imageUrl, 'https://img/a.jpg');
pics = rememberName(pics, { barcode: '5011069164584', store: 'Centra', readName: 'Galtee Value Smoke Rash', name: 'Galtee Rashers 300g', imageUrl: null }, now);
expect('a photo remembered before is kept when there is none this time', recallName(pics, { barcode: '5011069164584', store: 'Centra', readName: '' }), { name: 'Galtee Rashers 300g', by: 'barcode', imageUrl: 'https://img/a.jpg' });
let later = rememberName({}, { barcode: null, store: 'Lidl', readName: 'Sunflower Seed Mix', name: 'Alesto Sunflower Seed Mix 250g' }, now);
later = rememberPhoto(later, { barcode: null, store: 'Lidl', readName: 'Sunflower Seed Mix', imageUrl: 'https://img/b.jpg' });
expect('a photo found later is added to the name remembered', recallName(later, { barcode: null, store: 'Lidl', readName: 'Sunflower Seed Mix' })?.imageUrl, 'https://img/b.jpg');
expect('a photo alone is not remembered without a name', rememberPhoto({}, { barcode: '5011069164584', store: 'Lidl', readName: 'x y z', imageUrl: 'https://img/c.jpg' }), {});

// ─── Saved on the phone ───
expect('reads back what was saved', readSavedNames(JSON.stringify(mem)), mem);
expect('damaged entries skipped', readSavedNames('{"a":{"name":"X","at":"2026"},"b":{"name":3},"c":null}'), { a: { name: 'X', at: '2026' } });
expect('photo read back', readSavedNames(JSON.stringify(pics)), pics);
expect('unreadable: empty', [readSavedNames('nope'), readSavedNames(null), readSavedNames('[1]')], [{}, {}, {}]);

// ─── The name on a scanned label's card ───
const piece = (text: string, x0: number, y0: number, x1: number, y1: number): OcrPiece =>
  [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]], text, 0.9];
const tesco = scanToForm([
  piece('Avonmore Soup', 208, 52, 600, 119), piece('Wholesome Chk', 204, 124, 560, 172), piece('& Vege 660G', 262, 180, 560, 252),
  piece('€3.89', 114, 316, 560, 524), piece('€5.89 per kg', 180, 581, 560, 631),
], 'Tesco');
expect('name read from the label, on the card', [tesco.readName, tesco.form.name], ['Avonmore Soup Wholesome Chk & Vege 660g', 'Avonmore Soup Wholesome Chk & Vege 660g']);
expect('note asks to check it', tesco.notes[0], NAME_FROM_LABEL);
const blank = scanToForm([piece('€3.89', 114, 316, 560, 524)], 'Tesco');
expect('no name read: empty, no note', [blank.form.name, blank.notes.includes(NAME_FROM_LABEL)], ['', false]);

console.log(failures === 0 ? '\nAll checks passed' : `\n${failures} check(s) failed`);
if (failures > 0) process.exit(1);
