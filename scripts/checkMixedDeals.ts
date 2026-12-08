// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Checks deal groups and the till rules (lib/dealCalculator.ts) and the deal
// boxes on the Basket screen (lib/basketDisplay.ts). No phone needed.
//   npx tsx scripts/checkMixedDeals.ts

import { setQuantity } from '../lib/basket';
import { describeBasket, type BasketRow } from '../lib/basketDisplay';
import { priceBasket, type DealGroup } from '../lib/dealCalculator';
import { shopsFromBasket } from '../lib/history';
import type { BasketItem, DealInput } from '../types';

let failures = 0;
function expect(what: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✘'} ${what}${ok ? '' : `\n     got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
}

const item = (id: string, price: number, deal: DealInput | null, over: Partial<BasketItem> = {}): BasketItem => ({
  id, product_name: id, store_name: 'Dunnes Stores', price, club_card_price: null,
  club_card_name: 'VALUEclub', deal, quantity: 1, source: 'scan',
  barcode: null, image_url: null, category: null, ...over,
});
const noCard = () => false;
const hasCard = () => true;
const threeFor2: DealInput = { deal_type: 'qty', deal_qty: 3, deal_pay_qty: 2, deal_price: null, club_only: false };
const threeFor10: DealInput = { deal_type: 'price', deal_qty: 3, deal_price: 10, deal_pay_qty: null, club_only: false };

const groupsOf = (items: BasketItem[], card = noCard) => priceBasket(items, card).groups;
const firstDeal = (items: BasketItem[], card = noCard) => groupsOf(items, card).find((g): g is DealGroup => g.kind === 'deal')!;
const shares = (g: DealGroup) => g.lines.map((l) => [l.item.id, l.total]);
const box = (rows: BasketRow[], n = 0) => {
  const r = rows.filter((x) => x.kind === 'deal')[n];
  return r && r.kind === 'deal' ? r : null;
};

// ─── "3 for 2": dearest first, the cheapest in each three is free ───
const rolls = item('Duck spring rolls', 3, threeFor2, { quantity: 2 });
const bites = item('Jalapeño bites', 2.5, threeFor2);
const mixed = firstDeal([rolls, bites]);
expect('2 spring rolls €3.00 + 1 bites €2.50: one deal, €6.00', [mixed.lines.length, mixed.dealsApplied, mixed.total], [2, 1, 6]);
expect('the bites (cheapest) are free', shares(mixed), [['Duck spring rolls', 6], ['Jalapeño bites', 0]]);
expect('1 free, €2.50 saved', [mixed.freeCount, mixed.dealSaving], [1, 2.5]);

const four = firstDeal([item('a', 3, threeFor2), item('b', 3, threeFor2), item('c', 2.5, threeFor2), item('d', 2, threeFor2)]);
expect('€3.00, €3.00, €2.50, €2.00: €8.00', four.total, 8);
expect('€2.50 free; the €2.00 left over is paid in full', shares(four), [['a', 3], ['b', 3], ['c', 0], ['d', 2]]);
expect('one more for another deal', [four.dealsApplied, four.toNextDeal], [1, 2]);

const six = firstDeal([item('a', 4, threeFor2, { quantity: 3 }), item('b', 1, threeFor2, { quantity: 3 })]);
expect('3 × €4 + 3 × €1: dearest three (one €4 free), then the €1s (one €1 free) → €10', [six.total, six.dealsApplied, six.freeCount], [10, 2, 2]);

// ─── "3 for €10": cheapest first, leftovers are the dearest ───
const tens = firstDeal([item('a', 3, threeFor10), item('b', 3.5, threeFor10), item('c', 4, threeFor10), item('d', 4, threeFor10)]);
expect('€3.00, €3.50, €4.00, €4.00: €14.00', tens.total, 14);
expect('the dearest €4.00 (scanned last) is paid in full', shares(tens)[3], ['d', 4]);
expect('the €0.50 saving is shared out over the three in the deal', [tens.dealSaving, shares(tens).slice(0, 3).reduce((s, x) => s + (x[1] as number), 0)], [0.5, 10]);

const awkward = firstDeal([item('a', 1.99, { ...threeFor10, deal_price: 5 }, { quantity: 3 })]);
expect('3 × €1.99 for €5: shares add up to exactly €5.00', [awkward.total, awkward.dealSaving], [5, 0.97]);

const pricey = firstDeal([item('a', 1, threeFor10, { quantity: 3 })]);
expect('a "deal" dearer than the items on their own is not used', [pricey.total, pricey.dealsApplied], [3, 0]);

// ─── Which lines share a deal ───
expect('the same item enough times: deal satisfied', firstDeal([item('a', 2, threeFor2, { quantity: 3 })]).dealsApplied, 1);
expect('two scans of the same label count together', firstDeal([item('a', 2, threeFor2), item('a2', 2, threeFor2, { quantity: 2 })]).dealsApplied, 1);
expect('different terms stay apart', groupsOf([item('a', 2, threeFor2), item('b', 2, threeFor10)]).length, 2);
expect('"2 for €5" and "2 for €5.50" stay apart',
  groupsOf([item('a', 3, { ...threeFor10, deal_qty: 2, deal_price: 5 }), item('b', 3, { ...threeFor10, deal_qty: 2, deal_price: 5.5 })]).length, 2);
expect('club-only and for-everyone stay apart', groupsOf([item('a', 2, threeFor2), item('b', 2, { ...threeFor2, club_only: true })]).length, 2);
expect('a half-filled deal ("3 for" with no price) is no deal', groupsOf([item('a', 2, { ...threeFor10, deal_price: null })]).map((g) => g.kind), ['single']);

// ─── Club cards ───
const lidl = (id: string, price: number, club: number | null, deal: DealInput) =>
  item(id, price, deal, { store_name: 'Lidl', club_card_name: 'Lidl Plus', club_card_price: club });
const clubThreeFor2 = { ...threeFor2, club_only: true };
const clubBasket = [lidl('a', 3, 2.5, clubThreeFor2), lidl('b', 2, null, clubThreeFor2), lidl('c', 2, null, clubThreeFor2)];
expect('club-only deal, card off: not counted, full price', [firstDeal(clubBasket).applies, firstDeal(clubBasket).total], [false, 7]);
expect('club-only deal, card on: club price used, one €2 free → €4.50', [firstDeal(clubBasket, hasCard).applies, firstDeal(clubBasket, hasCard).total], [true, 4.5]);

// ─── The basket total, saving and History ───
const basket = [item('milk', 1.29, null), rolls, item('bread', 2, null), bites];
const priced = priceBasket(basket, noCard);
expect('total: €1.29 + €6.00 + €2.00', priced.total, 9.29);
expect('saving: the free bites', priced.saving, 2.5);
expect('box sits where its first item was scanned', priced.groups.map((g) => (g.kind === 'deal' ? 'deal' : g.line.item.id)), ['milk', 'deal', 'bread']);
const [shop] = shopsFromBasket(basket, noCard, new Date(2026, 11, 8, 12), () => 'shop');
expect('History: same total and saving', [shop.total, shop.saving], [9.29, 2.5]);
expect('History: each line keeps its share, adding up to the total',
  [shop.lines.map((l) => l.total), Math.round(shop.lines.reduce((s, l) => s + l.total, 0) * 100) / 100], [[1.29, 6, 2, 0], 9.29]);

// ─── Deal boxes on the Basket screen ───
const rows = describeBasket(basket, noCard);
const b = box(rows);
expect('box heading and status', b && [b.box.heading, b.box.status, b.box.done], ['3 for 2', '✓ Deal applied', true]);
expect('box footer and total', b && [b.box.footer, b.box.totalText], ['1 free, you save €2.50', '€6.00']);
expect('lines in the box show their full price', b && b.items.map((r) => [r.line.title, r.line.totalText]), [['Duck spring rolls', '€6.00'], ['Jalapeño bites', '€2.50']]);

// Quantities change: the box follows
const fewer = setQuantity(basket, 'Duck spring rolls', 1);
const bf = box(describeBasket(fewer, noCard));
expect('one spring roll fewer: add 1 more', bf && [bf.box.status, bf.box.done, bf.box.footer, bf.box.totalText], ['Add 1 more to get the deal', false, null, '€5.50']);
const more = setQuantity(basket, 'Duck spring rolls', 4);
const bm = box(describeBasket(more, noCard));
expect('4 spring rolls + 1 bites: applied, 1 more for another', bm && bm.box.status, '✓ Deal applied · add 1 more for another');
const lots = setQuantity(basket, 'Duck spring rolls', 5);
const bl = box(describeBasket(lots, noCard));
expect('5 spring rolls + 1 bites: applied twice', bl && [bl.box.status, bl.box.footer], ['✓ Deal applied twice', '2 free, you save €5.50']);
const gone = setQuantity(basket, 'Jalapeño bites', 0);
const bg = box(describeBasket(gone, noCard));
expect('bites removed: the box keeps the spring rolls only', bg && bg.items.map((r) => r.id), ['Duck spring rolls']);
expect('spring rolls removed too: no box left', box(describeBasket(setQuantity(gone, 'Duck spring rolls', 0), noCard)), null);

const clubRows = describeBasket(clubBasket, noCard);
const bc = box(clubRows);
expect('club-only box with the card off', bc && [bc.box.heading, bc.box.status], ['3 for 2 · Lidl Plus only', 'Not counted: Lidl Plus is off in Settings']);
const bt = box(describeBasket([item('a', 4, threeFor10, { quantity: 4 })], noCard));
expect('"3 for €10" box: saving without "free"', bt && [bt.box.status, bt.box.footer, bt.box.totalText], ['✓ Deal applied · add 2 more for another', 'You save €2.00', '€14.00']);

console.log(failures === 0 ? '\nAll checks passed' : `\n${failures} check(s) failed`);
if (failures > 0) process.exit(1);
