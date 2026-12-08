// What the Basket screen shows for each line and each deal box, worked out here
// so it can be tested on the computer:
//   npx tsx scripts/checkBasket.ts
//   npx tsx scripts/checkMixedDeals.ts
// The screen and components only lay this text out.

import { categoryIcon } from '../constants/categories';
import type { BasketItem, DealInput } from '../types';
import { priceBasket, unitPrice, type DealGroup } from './dealCalculator';

type HasClubCard = (cardName: string) => boolean;

export const euro = (n: number) => `€${n.toFixed(2)}`;

export function describeDeal(deal: DealInput | null): string | null {
  if (!deal || deal.deal_type === null || !deal.deal_qty) return null;
  if (deal.deal_type === 'price' && deal.deal_price !== null) return `${deal.deal_qty} for ${euro(deal.deal_price)}`;
  if (deal.deal_type === 'qty' && deal.deal_pay_qty !== null) return `${deal.deal_qty} for ${deal.deal_pay_qty}`;
  return null;
}

export type LineIcon = { kind: 'image'; uri: string } | { kind: 'category'; name: string };

// One product line. Inside a deal box the deal itself is shown once, on the box.
export type LineDisplay = {
  icon: LineIcon;             // product photo if there is one, otherwise the category icon
  title: string;              // product name, or "Item 3" when none was typed
  eachText: string;           // "€1.20 each"
  clubText: string | null;    // club price, applied or not
  totalText: string;          // price × quantity, before any deal
  savingText: string | null;  // what the club price saves on this line
};

export function describeLine(item: BasketItem, position: number, hasClubCard: HasClubCard): LineDisplay {
  const card = item.club_card_name;
  const hasCard = card !== null && hasClubCard(card);

  let clubText: string | null = null;
  if (item.club_card_price !== null && card) {
    clubText = hasCard
      ? `${card} price (regular ${euro(item.price)})`
      : `${euro(item.club_card_price)} with ${card}, off in Settings`;
  }

  const unit = unitPrice(item, hasClubCard);
  const clubSaving = Math.round((item.price - unit) * item.quantity * 100) / 100;
  return {
    icon: item.image_url ? { kind: 'image', uri: item.image_url } : { kind: 'category', name: categoryIcon(item.category) },
    title: item.product_name.trim() || `Item ${position}`,
    eachText: `${euro(unit)} each`,
    clubText,
    totalText: euro(Math.round(unit * item.quantity * 100) / 100),
    savingText: clubSaving > 0 ? `You save ${euro(clubSaving)}` : null,
  };
}

// ─── Deal boxes ───

export type DealBoxDisplay = {
  heading: string;            // "3 for 2", "2 for €5.00 · Tesco Clubcard only"
  status: string;             // "✓ Deal applied", "Add 1 more to get the deal" …
  done: boolean;              // at least one full deal counted (shown in green)
  footer: string | null;      // "1 free, you save €2.50"
  totalText: string;          // the box total, deal applied
};

const times = (n: number) => (n === 1 ? '' : n === 2 ? ' twice' : ` ${n} times`);
const more = (n: number) => `${n} more`;

export function describeDealBox(group: DealGroup): DealBoxDisplay {
  const deal = describeDeal(group.deal) ?? '';
  const card = group.deal.club_only ? group.cardName : null;
  const heading = card ? `${deal} · ${card} only` : deal;

  let status: string;
  if (!group.applies) {
    status = `Not counted: ${card} is off in Settings`;
  } else if (group.dealsApplied === 0 && group.toNextDeal === 0) {
    status = 'The deal costs more than these items at their own price';
  } else if (group.dealsApplied === 0) {
    status = `Add ${more(group.toNextDeal)} to get the deal`;
  } else if (group.toNextDeal === 0) {
    status = `✓ Deal applied${times(group.dealsApplied)}`;
  } else {
    status = `✓ Deal applied${times(group.dealsApplied)} · add ${more(group.toNextDeal)} for another`;
  }

  let footer: string | null = null;
  if (group.dealSaving > 0) {
    footer = group.freeCount > 0
      ? `${group.freeCount} free, you save ${euro(group.dealSaving)}`
      : `You save ${euro(group.dealSaving)}`;
  }

  return { heading, status, done: group.applies && group.dealsApplied > 0, footer, totalText: euro(group.total) };
}

// ─── The whole Basket screen ───

export type BasketRowLine = { id: string; quantity: number; line: LineDisplay };

export type BasketRow =
  | { kind: 'single'; id: string; item: BasketRowLine }
  | { kind: 'deal'; id: string; box: DealBoxDisplay; items: BasketRowLine[] };

// The basket as the screen lists it: single lines, and deal boxes holding every
// line on the same deal. A box sits where its first item was scanned.
export function describeBasket(items: BasketItem[], hasClubCard: HasClubCard): BasketRow[] {
  const position = new Map(items.map((item, i) => [item.id, i + 1]));
  const row = (item: BasketItem): BasketRowLine => ({
    id: item.id,
    quantity: item.quantity,
    line: describeLine(item, position.get(item.id) ?? 1, hasClubCard),
  });
  return priceBasket(items, hasClubCard).groups.map((g): BasketRow =>
    g.kind === 'single'
      ? { kind: 'single', id: g.line.item.id, item: row(g.line.item) }
      : { kind: 'deal', id: g.key, box: describeDealBox(g), items: g.lines.map((l) => row(l.item)) },
  );
}

// Club cards that would lower this basket but are switched off in Settings
export function cardsWorthSwitchingOn(items: BasketItem[], hasClubCard: HasClubCard): string[] {
  const names = new Set<string>();
  for (const item of items) {
    const card = item.club_card_name;
    if (!card || hasClubCard(card)) continue;
    if (item.club_card_price !== null || item.deal?.club_only) names.add(card);
  }
  return [...names];
}
