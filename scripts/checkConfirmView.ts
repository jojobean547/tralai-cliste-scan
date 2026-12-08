// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Checks which confirm card is shown and what it says (lib/confirmView.ts).
//   npx tsx scripts/checkConfirmView.ts                 the rules
//   npx tsx scripts/checkConfirmView.ts <scans folder>  also: how many scans of a
//        test-mode export would get the quick card, and whether any of those
//        had a wrong price (a quick card the shopper would have to catch by eye)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { clubCardFor } from '../constants/stores';
import { emptyForm } from '../lib/confirmForm';
import { addedLine, cardSummary, planCard, planFromErrors } from '../lib/confirmView';
import type { OcrPiece } from '../lib/labelParser/extractFromOcr';
import { fixReadings } from '../lib/labelParser/fromMlKit';
import { scanToForm } from '../lib/labelScan';
import { OLD_SCAN_FRAME, readRecord } from '../lib/scanLog';

let failures = 0;
function expect(what: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✘'} ${what}${ok ? '' : `\n     got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
}

const tesco = clubCardFor('Tesco');
const aldi = clubCardFor('Aldi');
const dunnes = clubCardFor('Dunnes Stores');

// ─── Which card ───
expect('typed in: check card, price and name open', planCard(null, tesco), { mode: 'check', open: ['price', 'name'] });
expect('all read cleanly: quick card', planCard({ price: 'found', club_card_price: 'found', deal: 'none' }, tesco), { mode: 'quick', open: [] });
expect('nothing on the label but the price: quick card', planCard({ price: 'found', club_card_price: 'none', deal: 'none' }, aldi), { mode: 'quick', open: [] });
expect('price to check: check card, price open', planCard({ price: 'check', club_card_price: 'none', deal: 'none' }, aldi), { mode: 'check', open: ['price'] });
expect('price missing: check card', planCard({ price: 'missing', club_card_price: 'none', deal: 'none' }, aldi).mode, 'check');
expect('club price unread on a Tesco label: club open', planCard({ price: 'found', club_card_price: 'missing', deal: 'none' }, tesco), { mode: 'check', open: ['club'] });
expect('Dunnes has no club price on labels: club state ignored', planCard({ price: 'found', club_card_price: 'missing', deal: 'none' }, dunnes).mode, 'quick');
expect('half-read deal: deal open', planCard({ price: 'found', club_card_price: 'none', deal: 'check' }, aldi), { mode: 'check', open: ['deal'] });
expect('Add with something missing: check card, those parts open',
  planFromErrors({ mode: 'quick', open: [] }, { price: 'x', dealPay: 'y', barcode: 'z' }), { mode: 'check', open: ['price', 'deal', 'more'] });
expect('already open parts stay open', planFromErrors({ mode: 'check', open: ['name'] }, { price: 'x' }).open, ['name', 'price']);

// ─── What the cards say ───
const form = { ...emptyForm(), priceText: '7.5', name: 'Clonakilty GF Kitchen Apple Tart 650g' };
expect('price, no deal', cardSummary(form, aldi), { price: '€7.50', deal: 'No deal', club: null, extras: null, name: 'Clonakilty GF Kitchen Apple Tart 650g' });
const sv = clubCardFor('SuperValu');
const dealForm = { ...form, dealChoice: 'price' as const, dealQtyText: '3', dealPriceText: '10', clubPriceText: '6' };
expect('deal and club price in the line under the price', cardSummary(dealForm, sv).extras, '3 for €10.00 · Real Rewards €6.00');
expect('club-only deal', cardSummary({ ...dealForm, clubOnly: true, clubPriceText: '' }, sv).deal, '3 for €10.00 · Real Rewards only');
expect('3 for 2', cardSummary({ ...form, dealChoice: 'qty', dealQtyText: '3', dealPayText: '2' }, aldi).deal, '3 for 2');
expect('half-filled deal', cardSummary({ ...form, dealChoice: 'price', dealQtyText: '2' }, aldi).deal, '2 for …');
expect('no club price on a Tesco label', cardSummary(form, tesco).club, 'No Tesco Clubcard price');
expect('nothing typed yet', [cardSummary(emptyForm(), aldi).price, cardSummary(emptyForm(), aldi).name], ['No price yet', 'No name']);
expect('comma as the decimal point', cardSummary({ ...form, priceText: '2,49' }, aldi).price, '€2.49');
expect('camera note after adding', [addedLine('Heinz Beanz 415g', 1.29, 1), addedLine('', 2, 3)], ['✓ Heinz Beanz 415g, €1.29', '✓ Item, €2.00 × 3']);

// ─── A scans folder: how often the quick card, and wrong prices on it ───
const folder = process.argv[2];
if (folder) {
  const raw = JSON.parse(readFileSync(join(folder, 'scans.json'), 'utf-8')) as unknown[];
  let quick = 0;
  let total = 0;
  const wrongOnQuick: string[] = [];
  const wrongOnCheck: string[] = [];
  for (const r of raw) {
    const rec = readRecord(JSON.stringify(r));
    if (!rec) continue;
    total++;
    const scan = scanToForm(fixReadings(rec.ocr as OcrPiece[]), rec.store, rec.frame ?? OLD_SCAN_FRAME);
    const plan = planCard(scan.state, clubCardFor(rec.store));
    const price = scan.form.priceText === '' ? null : Number(scan.form.priceText);
    const right = price !== null && rec.confirmed.price !== null && Math.abs(price - rec.confirmed.price) < 0.005;
    if (plan.mode === 'quick') quick++;
    if (!right) (plan.mode === 'quick' ? wrongOnQuick : wrongOnCheck).push(`${rec.id} read ${price ?? '–'}, right ${rec.confirmed.price}`);
  }
  console.log(`\n${folder}\n  Quick card: ${quick} of ${total} scans; check card: ${total - quick}`);
  console.log(`  Wrong or missing price on a quick card: ${wrongOnQuick.length}${wrongOnQuick.map((w) => `\n    ${w}`).join('')}`);
  console.log(`  Wrong or missing price on a check card (flagged): ${wrongOnCheck.length}${wrongOnCheck.map((w) => `\n    ${w}`).join('')}`);
}

console.log(failures === 0 ? '\nAll checks passed' : `\n${failures} check(s) failed`);
if (failures > 0) process.exit(1);
