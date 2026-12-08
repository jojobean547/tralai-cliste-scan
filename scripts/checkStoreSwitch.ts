// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Checks the store-change rules (lib/storeSwitch.ts). No phone needed.
//   npx tsx scripts/checkStoreSwitch.ts

import {
  basketQuestion, basketStores, moveBasket, moveLine, planSwitch, scanQuestion, storeList,
} from '../lib/storeSwitch';
import type { BasketItem, DealInput } from '../types';

let failures = 0;
function expect(what: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? '✔' : '✘'} ${what}${ok ? '' : `\n     got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`}`);
}

const item = (id: string, over: Partial<BasketItem> = {}): BasketItem => ({
  id, product_name: '', store_name: 'Tesco', price: 2, club_card_price: null,
  club_card_name: 'Tesco Clubcard', deal: null, quantity: 1, source: 'scan',
  barcode: null, image_url: null, category: null, ...over,
});
const anyTwoFor5: DealInput = { deal_type: 'price', deal_qty: 2, deal_price: 5, deal_pay_qty: null, club_only: true };
const threeFor2: DealInput = { deal_type: 'qty', deal_qty: 3, deal_pay_qty: 2, deal_price: null, club_only: false };

// ─── Moving one line ───
const tescoClub = item('a', { club_card_price: 1.5, deal: anyTwoFor5, quantity: 2 });

const toLidl = moveLine(tescoClub, 'Lidl');
expect('to Lidl: store and card change', [toLidl.store_name, toLidl.club_card_name], ['Lidl', 'Lidl Plus']);
expect('to Lidl: club price and club-only deal kept (Lidl labels show them)', [toLidl.club_card_price, toLidl.deal?.club_only], [1.5, true]);
expect('to Lidl: price, quantity and deal unchanged', [toLidl.price, toLidl.quantity, toLidl.deal?.deal_price], [2, 2, 5]);
expect('to Lidl: same line id', toLidl.id, 'a');

const toSuperValu = moveLine(tescoClub, 'SuperValu');
expect('to SuperValu: Real Rewards, club price kept', [toSuperValu.club_card_name, toSuperValu.club_card_price], ['Real Rewards', 1.5]);

const toAldi = moveLine(tescoClub, 'Aldi');
expect('to Aldi: no club card', toAldi.club_card_name, null);
expect('to Aldi: club price removed', toAldi.club_card_price, null);
expect('to Aldi: deal kept, but for everyone', toAldi.deal, { ...anyTwoFor5, club_only: false });

const toDunnes = moveLine(tescoClub, 'Dunnes Stores');
expect('to Dunnes: VALUEclub (checkout only), as when scanned there', toDunnes.club_card_name, 'VALUEclub');
expect('to Dunnes: club price removed', toDunnes.club_card_price, null);

const plain = moveLine(item('b', { store_name: 'Aldi', club_card_name: null, deal: threeFor2 }), 'Tesco');
expect('Aldi to Tesco: Tesco Clubcard, nothing else changes', [plain.club_card_name, plain.club_card_price, plain.deal], ['Tesco Clubcard', null, threeFor2]);

// ─── Moving the basket ───
const basket = [
  item('a', { store_name: 'Dunnes Stores', club_card_name: 'VALUEclub' }),
  item('b', { store_name: 'Dunnes Stores', club_card_name: 'VALUEclub', quantity: 3 }),
];
const moved = moveBasket(basket, 'Lidl');
expect('whole basket moved to Lidl', moved.map((i) => i.store_name), ['Lidl', 'Lidl']);
expect('order and ids kept', moved.map((i) => i.id), ['a', 'b']);
expect('a line already in that store is left exactly as it is', moveBasket([tescoClub], 'Tesco')[0], tescoClub);

expect('stores in scanning order', basketStores([item('x', { store_name: 'Lidl' }), item('y'), item('z', { store_name: 'Lidl' })]), ['Lidl', 'Tesco']);
expect('empty basket: no store', basketStores([]), []);

// ─── What picking a store does ───
expect('empty basket, new store: just switch', planSwitch([], 'Tesco', 'Lidl'), { kind: 'switch' });
expect('empty basket, same store: stay', planSwitch([], 'Tesco', 'Tesco'), { kind: 'stay' });
expect('same store as the basket: stay', planSwitch(basket, 'Dunnes Stores', 'Dunnes Stores'), { kind: 'stay' });
expect('basket already in the picked store (store at the top was different): switch', planSwitch(basket, 'Tesco', 'Dunnes Stores'), { kind: 'switch' });
expect('basket from another store: ask, counting items not lines', planSwitch(basket, 'Dunnes Stores', 'Lidl'), { kind: 'ask', from: ['Dunnes Stores'], itemCount: 4, clubLost: 0 });
expect('club details that would be lost are counted per line',
  planSwitch([tescoClub, item('c', { deal: { ...threeFor2, club_only: true } }), item('d')], 'Tesco', 'Aldi'),
  { kind: 'ask', from: ['Tesco'], itemCount: 4, clubLost: 2 });
expect('older two-store basket: only the other store counted',
  planSwitch([item('x', { store_name: 'Lidl' }), item('y', { quantity: 2 })], 'Lidl', 'Lidl'),
  { kind: 'ask', from: ['Tesco'], itemCount: 2, clubLost: 0 });

// ─── The questions ───
expect('store list', [storeList(['Lidl']), storeList(['Lidl', 'Tesco']), storeList(['Aldi', 'Lidl', 'Tesco'])], ['Lidl', 'Lidl and Tesco', 'Aldi, Lidl and Tesco']);

const ask = planSwitch(basket, 'Dunnes Stores', 'Lidl');
if (ask.kind === 'ask') {
  const q = scanQuestion(ask, 'Lidl');
  expect('scan question', q, {
    title: 'Move your basket to Lidl?',
    message: "Your basket has 4 items from Dunnes Stores. If you scanned them in Lidl, move them. If you've finished in Dunnes Stores, finish that shop first.",
    move: 'Move to Lidl',
    finish: 'Finish Dunnes Stores shop',
  });
  expect('basket question', basketQuestion(ask, 'Lidl'), {
    title: 'Move your basket to Lidl?',
    message: '4 items from Dunnes Stores will be moved to Lidl.',
    move: 'Move to Lidl',
  });
}
const lossy = planSwitch([tescoClub], 'Tesco', 'Aldi');
if (lossy.kind === 'ask') {
  expect('club note when club details are removed', basketQuestion(lossy, 'Aldi').message,
    "2 items from Tesco will be moved to Aldi.\n\nClub card details on 1 item will be removed, because Aldi shelf labels don't show club prices.");
}
const two = planSwitch([item('x', { store_name: 'Lidl' }), item('y')], 'Lidl', 'Aldi');
if (two.kind === 'ask') expect('finish button for an older two-store basket', scanQuestion(two, 'Aldi').finish, 'Finish those shops');

console.log(failures === 0 ? '\nAll checks passed' : `\n${failures} check(s) failed`);
if (failures > 0) process.exit(1);
