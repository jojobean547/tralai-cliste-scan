// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Reading the big euro digit again. On Dunnes' white labels the euros are one giant
// digit ("€2.99" with a huge 2), and ML Kit often skips it or reads "()": it reads
// lines of text, and a single digit that big doesn't look like one. The cents
// (".99") and the "€" are read fine.
// So the price area (from the "€" to the cents) is cut out of the photo, shrunk so
// the price is the size of ordinary text, and read again (hooks/priceReread.ts).
// What that second reading gives is added to the label's pieces as one more piece,
// "€2.99", over the price area, so the parser and every scorer see it like any
// other reading, and it's saved with test scans.
// Plain functions, tested on the computer:  npx tsx scripts/checkPriceReread.ts

import type { OcrPiece } from './labelParser/extractFromOcr';
import { parseLabel, type PhotoFrame } from './labelParser/parseLabel';

export type RereadBox = { x: number; y: number; width: number; height: number };
// What a second reading found: the area read again, and its text
export type Reread = { box: RereadBox; text: string };

type P = { text: string; x0: number; y0: number; x1: number; y1: number; h: number };
const toP = ([pts, text]: OcrPiece): P => {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { text: text.trim(), x0, y0, x1, y1, h: y1 - y0 };
};

const CENTS_ONLY = /^[.,·]?\s*(\d{2})$/;      // ".99", "99"
const FULL_PRICE = /\d\s*[.,]\s*\d{2}\b/;     // "2.99", "€ 3.25"
const EURO_SIGN = /^[€ceE]$/;                 // "€", sometimes read as "c" or "e"

// The cents piece: the tallest piece that is only cents, and as tall as anything
// with digits on the label (the big price's cents, not "SAVE 45c" or a unit price)
function centsPiece(ps: P[]): P | null {
  const cents = ps.filter((p) => CENTS_ONLY.test(p.text));
  if (cents.length === 0) return null;
  const best = cents.reduce((a, b) => (b.h > a.h ? b : a));
  const digitsMax = Math.max(...ps.filter((p) => /\d/.test(p.text)).map((p) => p.h));
  if (best.h < 0.5 * digitsMax) return null;
  // A whole price read as big as the cents: nothing is missing
  if (ps.some((p) => FULL_PRICE.test(p.text) && p.h >= 0.8 * best.h)) return null;
  return best;
}

// The area to read again, or null when nothing is missing. It takes in the "€", the
// space for the big digit, and the cents, so it reads as one line: "€2.99".
export function rereadBox(pieces: OcrPiece[], frame: { width: number; height: number }): RereadBox | null {
  const ps = pieces.map(toP).filter((p) => p.text !== '');
  const cents = centsPiece(ps);
  if (!cents) return null;
  const h = cents.h;
  // The "€" sits left of and below the cents, on the same label
  const euros = ps.filter((p) =>
    EURO_SIGN.test(p.text) && p.x1 <= cents.x0 + 0.2 * h && cents.x0 - p.x1 < 4 * h && p.y0 < cents.y1 + 2 * h && p.y1 > cents.y0);
  const euro = euros.length > 0 ? euros.reduce((a, b) => (b.x1 > a.x1 ? b : a)) : null;
  // The big digit is about twice the cents' height, from the cents' top down
  const left = euro ? euro.x0 : cents.x0 - 3 * h;
  const top = cents.y0 - 0.25 * h;
  const bottom = Math.max(cents.y0 + 2.4 * h, euro ? euro.y1 + 0.2 * h : 0);
  const right = cents.x1 + 0.15 * h;
  const x = Math.max(0, Math.floor(left));
  const y = Math.max(0, Math.floor(top));
  const width = Math.min(frame.width, Math.ceil(right)) - x;
  const height = Math.min(frame.height, Math.ceil(bottom)) - y;
  return width > 10 && height > 10 ? { x, y, width, height } : null;
}

// The cents the first reading found, e.g. "99"
export function centsFound(pieces: OcrPiece[]): string | null {
  const c = centsPiece(pieces.map(toP).filter((p) => p.text !== ''));
  return c ? CENTS_ONLY.exec(c.text)![1] : null;
}

// The price from the second reading: "€2.99", "2 .99", "2.99" with the same cents,
// or the euros on their own ("2"). Letters often read for digits are allowed
// ("Z" for 2, "l" for 1). null when it doesn't give a believable price.
export function priceFromReread(text: string, cents: string): number | null {
  const t = text.replace(/[Il|!]/g, '1').replace(/[Zz]/g, '2').replace(/[Oo]/g, '0').replace(/[Ss]/g, '5').replace(/\s+/g, ' ');
  const withCents = /(\d{1,2})\s*[.,·]?\s*(\d{2})\b/.exec(t);
  if (withCents && withCents[2] === cents) return Number(`${withCents[1]}.${cents}`);
  const euros = /^\D*(\d{1,2})\D*$/.exec(t.trim());
  if (euros) return Number(`${euros[1]}.${cents}`);
  return null;
}

// The second reading as one more piece for the parser, or null when it gave nothing usable
export function rereadPiece(pieces: OcrPiece[], reread: Reread): OcrPiece | null {
  const cents = centsFound(pieces);
  if (!cents) return null;
  const price = priceFromReread(reread.text, cents);
  if (price === null || price <= 0 || price >= 100) return null;
  const { x, y, width, height } = reread.box;
  return [[[x, y], [x + width, y], [x + width, y + height], [x, y + height]], `€${price.toFixed(2)}`, 0.5];
}

// The label's pieces with the second reading added (unchanged when it gave nothing)
export function withReread(pieces: OcrPiece[], reread: Reread | null | undefined): OcrPiece[] {
  if (!reread) return pieces;
  const extra = rereadPiece(pieces, reread);
  return extra ? [...pieces, extra] : pieces;
}

// Whether to use the second reading. It may only fill in a missing shelf price:
//   - no price before, a price with it:   used (filled: the card asks to check it)
//   - the same price both ways:            used (it only confirms)
//   - a different price, or none:          not used: a price already read stands
export function applyReread(
  pieces: OcrPiece[], store: string, frame: PhotoFrame | undefined, reread: Reread | null | undefined,
): { pieces: OcrPiece[]; filled: boolean } {
  const more = withReread(pieces, reread);
  if (more === pieces) return { pieces, filled: false };
  const before = parseLabel(pieces, store, frame).standard_price;
  const after = parseLabel(more, store, frame).standard_price;
  if (before === null && after !== null) return { pieces: more, filled: true };
  if (before !== null && after !== null && Math.abs(before - after) < 0.005) return { pieces: more, filled: false };
  return { pieces, filled: false };
}
