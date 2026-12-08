// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Working out what the basket costs: club prices, deals, and deal groups.
// Plain functions, tested on the computer:
//   npx tsx scripts/checkMixedDeals.ts   (deal groups and the till rules)
//   npx tsx scripts/checkBridge.ts       (one line on its own)
//
// Deal groups: different products with exactly the same deal terms count
// together at the till (e.g. 2 duck spring rolls + 1 jalapeño bites under one
// "3 for 2"). Two scans of the same label count together the same way.
// The till rules, as confirmed by Jolyn:
//   "3 for 2"   items go dearest first, in threes; the cheapest in each three is
//               free. Leftovers (the cheapest) are paid in full.
//   "3 for €10" items go cheapest first, in threes; each three costs €10.
//               Leftovers (the dearest) are paid in full.
// Everything is worked out in whole cents, so totals never show €2.4000000001.

import type { BasketItem, DealInput } from '../types';

type HasClubCard = (cardName: string) => boolean;

const cents = (n: number) => Math.round(n * 100);
const euros = (c: number) => c / 100;

const shopperHasCard = (item: BasketItem, hasClubCard: HasClubCard) =>
  item.club_card_name !== null && hasClubCard(item.club_card_name);

// The price of one item: the club card price if the shopper has that card
export function unitPrice(item: BasketItem, hasClubCard: HasClubCard): number {
  if (item.club_card_price !== null && shopperHasCard(item, hasClubCard)) return item.club_card_price;
  return item.price;
}

// A deal the calculator can use: "N for €X" or "N for M" with all its numbers
export function isUsableDeal(deal: DealInput | null): deal is DealInput {
  if (!deal || !deal.deal_qty || deal.deal_qty < 2) return false;
  if (deal.deal_type === 'price') return deal.deal_price !== null && deal.deal_price > 0;
  if (deal.deal_type === 'qty') return deal.deal_pay_qty !== null && deal.deal_pay_qty >= 0 && deal.deal_pay_qty < deal.deal_qty;
  return false;
}

// Lines with the same key share one deal: same store and exactly the same terms.
// null when the line has no usable deal.
export function dealKey(item: BasketItem): string | null {
  const d = item.deal;
  if (!isUsableDeal(d)) return null;
  const terms = d.deal_type === 'price' ? `${d.deal_qty} for €${cents(d.deal_price!)}c` : `${d.deal_qty} for ${d.deal_pay_qty}`;
  return `${item.store_name}|${terms}|${d.club_only ? 'club' : 'all'}`;
}

// A club-only deal counts only for shoppers with that card
function dealApplies(item: BasketItem, hasClubCard: HasClubCard): boolean {
  return isUsableDeal(item.deal) && (!item.deal.club_only || shopperHasCard(item, hasClubCard));
}

// ─── The basket, priced ───

export type PricedLine = {
  item: BasketItem;
  unitPrice: number;   // club price if the shopper has the card
  fullTotal: number;   // unit price × quantity, before any deal
  total: number;       // its share of the total, deal applied (what History keeps)
  dealSaving: number;  // its share of the deal saving
};

export type DealGroup = {
  kind: 'deal';
  key: string;
  deal: DealInput;
  cardName: string | null;  // for "Lidl Plus only" and "Lidl Plus is off"
  applies: boolean;         // false: club-only and the card is off in Settings
  lines: PricedLine[];      // in scanning order
  itemCount: number;
  dealsApplied: number;     // full deals (threes, twos …) in the group
  freeCount: number;        // "3 for 2" only: items free
  toNextDeal: number;       // items to add for the next full deal (0 when exactly full)
  fullTotal: number;
  total: number;
  dealSaving: number;
};

export type BasketGroup = { kind: 'single'; line: PricedLine } | DealGroup;

export type PricedBasket = {
  groups: BasketGroup[];   // in scanning order; a deal group sits where its first item was scanned
  lines: PricedLine[];     // every line, in scanning order
  total: number;
  itemCount: number;
  saving: number;          // compared with every item at its regular shelf price (club prices and deals)
};

// Each single item in a group, for lining them up
type Unit = { line: number; order: number; price: number };

// Works out one group. Returns, for each line, the cents saved by the deal.
function applyDeal(deal: DealInput, unitCents: number[], quantities: number[]) {
  const units: Unit[] = [];
  let order = 0;
  quantities.forEach((qty, line) => {
    for (let k = 0; k < qty; k++) units.push({ line, order: order++, price: unitCents[line] });
  });
  const saved = quantities.map(() => 0);
  const n = deal.deal_qty!;
  const full = Math.floor(units.length / n);
  let freeCount = 0;
  let dealsApplied = 0;

  if (deal.deal_type === 'qty') {
    // Dearest first; in each full set, the cheapest (deal_qty − pay) are free
    units.sort((a, b) => b.price - a.price || a.order - b.order);
    const free = n - deal.deal_pay_qty!;
    for (let g = 0; g < full; g++) {
      const set = units.slice(g * n, g * n + n);
      for (const u of set.slice(n - free)) saved[u.line] += u.price;
      freeCount += free;
      dealsApplied++;
    }
  } else {
    // Cheapest first; each full set costs the deal price
    units.sort((a, b) => a.price - b.price || a.order - b.order);
    const dealCents = cents(deal.deal_price!);
    for (let g = 0; g < full; g++) {
      const set = units.slice(g * n, g * n + n);
      const setCents = set.reduce((s, u) => s + u.price, 0);
      const saving = setCents - dealCents;
      // A "deal" dearer than the items at their own price isn't one: the till charges less
      if (saving <= 0) continue;
      dealsApplied++;
      // The set's saving is shared out by price, whole cents; the last item takes any remainder
      let left = saving;
      set.forEach((u, i) => {
        const share = i === set.length - 1 ? left : Math.round((saving * u.price) / setCents);
        saved[u.line] += share;
        left -= share;
      });
    }
  }
  const remainder = units.length % n;
  return { saved, dealsApplied, freeCount, toNextDeal: remainder === 0 ? 0 : n - remainder };
}

export function priceBasket(items: BasketItem[], hasClubCard: HasClubCard): PricedBasket {
  const lines: PricedLine[] = items.map((item) => {
    const unit = unitPrice(item, hasClubCard);
    const full = euros(cents(unit) * item.quantity);
    return { item, unitPrice: unit, fullTotal: full, total: full, dealSaving: 0 };
  });

  // Group in scanning order
  const groups: BasketGroup[] = [];
  const byKey = new Map<string, number[]>();
  lines.forEach((line, i) => {
    const key = dealKey(line.item);
    if (key === null) {
      groups.push({ kind: 'single', line });
      return;
    }
    const members = byKey.get(key);
    if (members) {
      members.push(i);
      return;
    }
    byKey.set(key, [i]);
    groups.push({
      kind: 'deal', key, deal: line.item.deal!, cardName: line.item.club_card_name,
      applies: false, lines: [], itemCount: 0, dealsApplied: 0, freeCount: 0, toNextDeal: 0,
      fullTotal: 0, total: 0, dealSaving: 0,
    });
  });

  for (const group of groups) {
    if (group.kind !== 'deal') continue;
    const members = byKey.get(group.key)!.map((i) => lines[i]);
    const quantities = members.map((l) => l.item.quantity);
    const itemCount = quantities.reduce((a, b) => a + b, 0);
    const applies = dealApplies(members[0].item, hasClubCard);
    const result = applyDeal(group.deal, members.map((l) => cents(l.unitPrice)), quantities);
    members.forEach((line, i) => {
      const saved = applies ? result.saved[i] : 0;
      line.dealSaving = euros(saved);
      line.total = euros(cents(line.fullTotal) - saved);
    });
    Object.assign(group, {
      applies,
      lines: members,
      itemCount,
      dealsApplied: applies ? result.dealsApplied : 0,
      freeCount: applies ? result.freeCount : 0,
      toNextDeal: result.toNextDeal,
      fullTotal: euros(members.reduce((s, l) => s + cents(l.fullTotal), 0)),
      total: euros(members.reduce((s, l) => s + cents(l.total), 0)),
      dealSaving: euros(members.reduce((s, l) => s + cents(l.dealSaving), 0)),
    });
  }

  const totalCents = lines.reduce((s, l) => s + cents(l.total), 0);
  const regularCents = lines.reduce((s, l) => s + cents(l.item.price) * l.item.quantity, 0);
  return {
    groups,
    lines,
    total: euros(totalCents),
    itemCount: lines.reduce((n, l) => n + l.item.quantity, 0),
    saving: euros(regularCents - totalCents),
  };
}

// ─── Shortcuts ───

// One line on its own, as if nothing else in the basket shared its deal
export function lineTotal(item: BasketItem, hasClubCard: HasClubCard): number {
  return priceBasket([item], hasClubCard).total;
}

// The whole basket, deal groups included
export function basketTotal(items: BasketItem[], hasClubCard: HasClubCard): number {
  return priceBasket(items, hasClubCard).total;
}
