// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Which confirm card to show, and what it says. Plain functions, tested on the
// computer:  npx tsx scripts/checkConfirmView.ts
//
//   quick   everything on the label was read cleanly: one screen, no scrolling.
//           The price big, the deal and club price in a line under it, the name
//           with a pencil to fix it, how many, and Add to basket.
//   check   something is unsure or missing, or the price is typed in: the unsure
//           fields come first, open, with their notes; the rest are one-line
//           summaries with "Change".
// Agreed with Jolyn (8 Dec 2026): quick when the price was read and nothing was
// flagged (option A). Whether it suits is decided by the next in-store test.

import type { ClubCardInfo } from '../constants/stores';
import type { ConfirmForm, FormErrors } from './confirmForm';
import type { FieldState } from './labelParser/toConfirmDraft';

export type CardMode = 'quick' | 'check';
// more: barcode, category and what the camera read, folded away at the bottom
export type CardField = 'price' | 'club' | 'deal' | 'name' | 'more';
export type CardPlan = { mode: CardMode; open: CardField[] };
export type ScanStates = { price: FieldState; club_card_price: FieldState; deal: FieldState };

const unsure = (s: FieldState) => s === 'check' || s === 'missing';

// scan: the field states of a scanned label, or null when the price is typed in
export function planCard(scan: ScanStates | null, clubCard: ClubCardInfo | null): CardPlan {
  if (!scan) return { mode: 'check', open: ['price', 'name'] };
  const open: CardField[] = [];
  if (unsure(scan.price)) open.push('price');
  if (clubCard?.priceOnLabel && unsure(scan.club_card_price)) open.push('club');
  if (unsure(scan.deal)) open.push('deal');
  return open.length === 0 ? { mode: 'quick', open } : { mode: 'check', open };
}

// After "Add" found something missing: the check card, with those fields open
export function planFromErrors(plan: CardPlan, errors: FormErrors): CardPlan {
  const open = new Set(plan.open);
  if (errors.price) open.add('price');
  if (errors.clubPrice) open.add('club');
  if (errors.dealQty || errors.dealPrice || errors.dealPay) open.add('deal');
  if (errors.barcode) open.add('more');
  return { mode: 'check', open: [...open] };
}

// ─── What the cards say ───

const money = (text: string): string | null => {
  const n = Number(text.trim().replace(',', '.').replace(/^€/, ''));
  return text.trim() !== '' && Number.isFinite(n) ? `€${n.toFixed(2)}` : null;
};

export type CardSummary = {
  price: string;          // "€7.50", or "No price yet"
  deal: string;           // "3 for €10.00 · Real Rewards only", or "No deal"
  club: string | null;    // "Real Rewards €6.00"; null when the store has no club price on labels
  extras: string | null;  // the quick card's line under the price: deal and club price
  name: string;           // the name, or "No name"
};

export function cardSummary(form: ConfirmForm, clubCard: ClubCardInfo | null): CardSummary {
  const clubOnLabel = Boolean(clubCard?.priceOnLabel);

  let deal = 'No deal';
  if (form.dealChoice === 'price' && form.dealQtyText) {
    const p = money(form.dealPriceText);
    deal = p ? `${form.dealQtyText} for ${p}` : `${form.dealQtyText} for …`;
  } else if (form.dealChoice === 'qty' && form.dealQtyText) {
    deal = `${form.dealQtyText} for ${form.dealPayText || '…'}`;
  }
  if (deal !== 'No deal' && clubOnLabel && form.clubOnly) deal += ` · ${clubCard!.name} only`;

  const clubPrice = money(form.clubPriceText);
  const club = clubOnLabel ? (clubPrice ? `${clubCard!.name} ${clubPrice}` : `No ${clubCard!.name} price`) : null;

  const extras = [deal !== 'No deal' ? deal : null, clubOnLabel && clubPrice ? `${clubCard!.name} ${clubPrice}` : null]
    .filter(Boolean).join(' · ') || null;

  return {
    price: money(form.priceText) ?? 'No price yet',
    deal,
    club,
    extras,
    name: form.name.trim() || 'No name',
  };
}

// "✓ Heinz Beanz 415g, €1.29" on the camera, after adding, while the next label is lined up
export function addedLine(name: string, price: number, quantity: number): string {
  const what = name.trim() || 'Item';
  return `✓ ${what}, €${price.toFixed(2)}${quantity > 1 ? ` × ${quantity}` : ''}`;
}
