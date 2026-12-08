// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// The last price paid for the same product in the same store, offered on the check
// card when the shelf price couldn't be read (or needs checking): "Last time in
// Dunnes Stores: €2.99 (5 Dec)" with "Use €2.99". Never filled in by itself, and
// never from another store. Prices change, so the date is always shown.
// Where it comes from: the basket now and the shopping History, i.e. prices the
// shopper confirmed. The same product: the same barcode, or the same name.
// Plain functions, tested on the computer:  npx tsx scripts/checkLastPrice.ts

import type { BasketItem } from '../types';
import { euro } from './basketDisplay';
import type { Shop } from './history';

export type LastPrice = { price: number; at: string }; // at: ISO date and time

const squash = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
const storeKey = (store: string) => squash(store.split(/\s+/)[0] ?? store); // "Dunnes Stores" → "dunnes"
const digits = (s: string | null) => (s ?? '').replace(/\D/g, '').replace(/^0+/, '');

export type LastPriceLookup = {
  store: string;
  barcode: string | null;
  names: string[];   // the name on the card, the name remembered, the name as read
};

function sameProduct(item: BasketItem, q: LastPriceLookup): boolean {
  if (storeKey(item.store_name) !== storeKey(q.store)) return false;
  const code = digits(q.barcode);
  if (code.length >= 7 && digits(item.barcode) === code) return true;
  const name = squash(item.product_name);
  return name.length >= 3 && q.names.some((n) => squash(n) === name);
}

// The most recent price for the product in that store: the basket first (it's now),
// then the History, newest shop first. null when there isn't one.
export function findLastPrice(shops: Shop[], basket: BasketItem[], q: LastPriceLookup, now: Date): LastPrice | null {
  for (let i = basket.length - 1; i >= 0; i--) {
    if (sameProduct(basket[i], q)) return { price: basket[i].price, at: now.toISOString() };
  }
  const newestFirst = [...shops].sort((a, b) => b.finished_at.localeCompare(a.finished_at));
  for (const shop of newestFirst) {
    if (storeKey(shop.store) !== storeKey(q.store)) continue;
    const line = shop.lines.find((l) => sameProduct(l.item, q));
    if (line) return { price: line.item.price, at: shop.finished_at };
  }
  return null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// "today", "5 Dec", or "5 Dec 2025" for another year (the phone's own time zone)
export function whenText(at: string, now: Date): string {
  const d = new Date(at);
  if (sameDay(d, now)) return 'today';
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

// The line on the card, and the button
export function lastPriceText(last: LastPrice, store: string, now: Date): { line: string; button: string } {
  return {
    line: `Last time in ${store}: ${euro(last.price)} (${whenText(last.at, now)})`,
    button: `Use ${euro(last.price)}`,
  };
}
