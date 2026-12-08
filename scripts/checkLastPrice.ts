// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Checks the last price offered on the check card (lib/lastPrice.ts).
//   npx tsx scripts/checkLastPrice.ts

import type { Shop } from '../lib/history';
import { findLastPrice, lastPriceText, whenText } from '../lib/lastPrice';
import type { BasketItem } from '../types';

let failures = 0;
function expect(what: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✘'} ${what}${ok ? '' : `\n     got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
}

const item = (over: Partial<BasketItem>): BasketItem => ({
  id: 'x', product_name: '', store_name: 'Dunnes Stores', price: 1, club_card_price: null, club_card_name: 'VALUEclub',
  deal: null, quantity: 1, source: 'scan', barcode: null, image_url: null, category: null, ...over,
});
const shop = (store: string, at: string, items: BasketItem[]): Shop => ({
  id: at, store, finished_at: at, lines: items.map((i) => ({ item: i, total: i.price })), total: 0, item_count: 0, saving: 0,
});
const now = new Date(2026, 11, 8, 14, 0);
const oat = { product_name: 'Flahavans Vitamin Rich Oat Drink 1l', barcode: '5099801006392' };

const history = [
  shop('Dunnes Stores', new Date(2026, 11, 5, 12, 0).toISOString(), [item({ ...oat, price: 2.99 })]),
  shop('Dunnes Stores', new Date(2026, 10, 23, 15, 0).toISOString(), [item({ ...oat, price: 2.79 })]),
  shop('Tesco', new Date(2026, 11, 7, 10, 0).toISOString(), [item({ ...oat, store_name: 'Tesco', price: 2.5 })]),
];

expect('by barcode: the newest Dunnes price', findLastPrice(history, [], { store: 'Dunnes Stores', barcode: '5099801006392', names: [] }, now)?.price, 2.99);
expect('by name, no barcode', findLastPrice(history, [], { store: 'Dunnes Stores', barcode: null, names: ['FLAHAVANS VITAMIN RICH OAT DRINK 1L'] }, now)?.price, 2.99);
expect('never from another store', findLastPrice(history, [], { store: 'Lidl', barcode: '5099801006392', names: [] }, now), null);
expect('Tesco price only in Tesco', findLastPrice(history, [], { store: 'Tesco', barcode: '5099801006392', names: [] }, now)?.price, 2.5);
expect('another product: nothing', findLastPrice(history, [], { store: 'Dunnes Stores', barcode: '5011056021913', names: ['Golden Vale Milk'] }, now), null);
expect('in the basket now: that first', findLastPrice(history, [item({ ...oat, price: 3.09 })], { store: 'Dunnes Stores', barcode: '5099801006392', names: [] }, now)?.price, 3.09);
expect('leading zeros in a barcode don\'t matter',
  findLastPrice([shop('Aldi', now.toISOString(), [item({ store_name: 'Aldi', barcode: '0089870293781', price: 1.49 })])], [], { store: 'Aldi', barcode: '89870293781', names: [] }, now)?.price, 1.49);
expect('a very short name doesn\'t match', findLastPrice([shop('Lidl', now.toISOString(), [item({ store_name: 'Lidl', product_name: 'Ab', price: 1 })])], [], { store: 'Lidl', barcode: null, names: ['ab'] }, now), null);

expect('when: today / this year / another year',
  [whenText(now.toISOString(), now), whenText(new Date(2026, 11, 5).toISOString(), now), whenText(new Date(2025, 11, 5).toISOString(), now)],
  ['today', '5 Dec', '5 Dec 2025']);
expect('the line and the button', lastPriceText({ price: 2.99, at: new Date(2026, 11, 5, 12).toISOString() }, 'Dunnes Stores', now),
  { line: 'Last time in Dunnes Stores: €2.99 (5 Dec)', button: 'Use €2.99' });

console.log(failures === 0 ? '\nAll checks passed' : `\n${failures} check(s) failed`);
if (failures > 0) process.exit(1);
