// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Changing store: one basket is always one store. If the shopper forgot to pick
// the right store before scanning, the whole basket is moved to the new store.
// Plain functions, tested on the computer:
//   npx tsx scripts/checkStoreSwitch.ts
// hooks/useStoreSwitch.ts wires these up to the Scan and Basket screens.

import { clubCardFor } from '../constants/stores';
import type { BasketItem } from '../types';

// The stores in the basket, in the order they were scanned. Normally one,
// or none when the basket is empty. More than one only in a basket saved by
// an older version of the app.
export function basketStores(items: BasketItem[]): string[] {
  const stores: string[] = [];
  for (const i of items) if (!stores.includes(i.store_name)) stores.push(i.store_name);
  return stores;
}

// Would moving this line to the store lose its club price or club-only deal?
// Only stores that print club prices on their shelf labels keep them.
function losesClubDetails(item: BasketItem, store: string): boolean {
  if (clubCardFor(store)?.priceOnLabel) return false;
  return item.club_card_price !== null || item.deal?.club_only === true;
}

// One line moved to another store. The prices and deal the shopper confirmed
// stay as they are; only the store's club card changes with it.
export function moveLine(item: BasketItem, store: string): BasketItem {
  const card = clubCardFor(store);
  const keepsClub = Boolean(card?.priceOnLabel);
  return {
    ...item,
    store_name: store,
    club_card_name: card?.name ?? null,
    club_card_price: keepsClub ? item.club_card_price : null,
    deal: item.deal ? { ...item.deal, club_only: keepsClub && item.deal.club_only } : null,
  };
}

// The whole basket moved to one store
export function moveBasket(items: BasketItem[], store: string): BasketItem[] {
  return items.map((i) => (i.store_name === store ? i : moveLine(i, store)));
}

// What picking a store should do:
//   'stay'   it's the store you're already in, and the basket is all from it
//   'switch' nothing in the basket to worry about: just change store
//   'ask'    the basket has items from another store: move them, or finish that shop first
export type SwitchPlan =
  | { kind: 'stay' }
  | { kind: 'switch' }
  | { kind: 'ask'; from: string[]; itemCount: number; clubLost: number };

export function planSwitch(items: BasketItem[], current: string | null, to: string): SwitchPlan {
  const others = items.filter((i) => i.store_name !== to);
  if (others.length === 0) return to === current ? { kind: 'stay' } : { kind: 'switch' };
  return {
    kind: 'ask',
    from: basketStores(others),
    itemCount: others.reduce((n, i) => n + i.quantity, 0),
    clubLost: others.filter((i) => losesClubDetails(i, to)).length,
  };
}

// "Dunnes Stores" or "Dunnes Stores and Lidl"
export function storeList(stores: string[]): string {
  return stores.length <= 1 ? stores.join('') : `${stores.slice(0, -1).join(', ')} and ${stores[stores.length - 1]}`;
}

const items = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;

// The note added to the question when club details would be removed
export function clubLostNote(clubLost: number, to: string): string | null {
  if (clubLost === 0) return null;
  return `Club card details on ${items(clubLost)} will be removed, because ${to} shelf labels don't show club prices.`;
}

// The question on the Scan screen, after picking a store
export function scanQuestion(plan: Extract<SwitchPlan, { kind: 'ask' }>, to: string) {
  const from = storeList(plan.from);
  const note = clubLostNote(plan.clubLost, to);
  return {
    title: `Move your basket to ${to}?`,
    message:
      `Your basket has ${items(plan.itemCount)} from ${from}. ` +
      `If you scanned them in ${to}, move them. If you've finished in ${from}, finish that shop first.` +
      (note ? `\n\n${note}` : ''),
    move: `Move to ${to}`,
    finish: plan.from.length === 1 ? `Finish ${from} shop` : 'Finish those shops',
  };
}

// The question on the Basket screen, after picking a store
export function basketQuestion(plan: Extract<SwitchPlan, { kind: 'ask' }>, to: string) {
  const note = clubLostNote(plan.clubLost, to);
  return {
    title: `Move your basket to ${to}?`,
    message: `${items(plan.itemCount)} from ${storeList(plan.from)} will be moved to ${to}.` + (note ? `\n\n${note}` : ''),
    move: `Move to ${to}`,
  };
}
