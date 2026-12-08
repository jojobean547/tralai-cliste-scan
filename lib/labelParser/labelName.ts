// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// The product name printed on a shelf label: brand + name + size, e.g.
// "Clonakilty GF Kitchen Apple Tart 650g". Read from the same ML Kit pieces
// as the price. Scored on the development labels with:
//   npx tsx scripts/scoreNames.ts
//
// How it works:
//   1. Drop every piece that isn't part of a name: prices, codes and barcodes,
//      dates, unit prices, deal and club card words, "Origin: see pack",
//      "Class 1", allergens, promotions ("NEW LOW PRICE", "SAVE 25%") …
//   2. The name is a block of lines one under the other: it starts at the
//      first line left over (the top of the label) and takes each line below
//      that sits in the same column, until a gap or the size line.
//   3. The size is moved to the end and tidied ("650GRM" → "650g"),
//      ALL-CAPITALS lines become normal capitals ("APPLE TART" → "Apple Tart",
//      short words like "GF" stay as they are).
// Abbreviations are left as printed: "Hon Rst Ham" is understandable.

import type { OcrPiece } from './extractFromOcr';
import type { PriceBox } from './parseLabel';

export type Line = { text: string; top: number; bottom: number; left: number; right: number; height: number };

function toLine([points, text]: OcrPiece): Line {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  return { text: text.trim(), top, bottom, left: Math.min(...xs), right: Math.max(...xs), height: bottom - top };
}

// ─── 1. What isn't a name ───

// Whole pieces that are never part of a name
const NOISE: RegExp[] = [
  /€/,                                             // prices, unit prices, deposits
  /\d+[.,]\d{2}\b/,                                // a price without the euro sign
  /^\d+[.,]?\s*c?\.?$/i,                           // a bare number or "99c"
  /\d{1,2}[./]\d{1,2}[./]\d{2,4}/,                 // dates
  /\b(end|as at)\b/i,
  /\bper\s*(kg|k|litre|ltr|l|unit|100|metre)|\/\s*(kgm|ltr|mtk|kg)|\b1\s*(kg|l)\s*=|\bpiece\s*=/i,
  /\b(each|ach|gach|cach)\b/i,
  /^(only|save|half|price|new|low|super|cheaper|regular|total|deposit|plus|d|m|ie)\b/i,
  /\b(regular price|clubcard|lidl plus|real rewards|valueclub|price match|aldi price|match|multi-?buy|while|stocks last|mix\s*n\s*match|max\s*\d+\s*units)\b/i,
  /\b(any \d|\d+\s*for\b|for \d|for €|\dfor|\d\s*t[o0]r)/i,   // deals: "Any 2", "3 for", "for 2", "3tor2"
  /\bcheapest\b|\bfree\b\s*$/i,
  /^with(out)?\b.*\bplus\b|^with(out)?\s+lid/i,    // "With Lidl Plus", misread as "With HL Plus"
  /^selected\b/i,                                  // Tesco: "Selected Brady Family Ham" (the deal's range)
  /\ballergens?\b|\bcontains\b|\bgluten\)/i,
  /^-\d+\s*%|^\d+\s*%$/,                            // "-25%", "33%" (not "100% Peanut")
  /\b(rewards|drop)\b/i,                          // "Rewards Price", "PRICE DROP"
  /^plu\b/i,
  /^or\b|\bor\b.*\bor\b/i,                         // Tesco: "Muffins Or Pie Or Tarts …" (the deal's range)
  /^(\S+\s+){7,}\S+/,                            // a sentence describing the product, not its name
  /^(\S+\s+){3,}\S+\.$/,
];

// Parts cut out of a line that is otherwise kept
const CUT: RegExp[] = [
  /\b\d{5,}\b/g,                                  // codes and barcodes beside a name ("CENTRA BLACK 5099839727856")
  /\borigin\b\s*:?\s*see\s*pack/gi,                // not "Original"
  /\borigin\b\s*:?\s*[a-z ]+?(?=\s*\d|$)/gi,
  /\bdeposit\b.*$/gi,
  /\b\d+\s*EA\b/g,                                  // "15 EA" after a count
  /\bclass\s+(i|1)\b(?=\s*$)/gi,
  /\bnot from concentrate\b/gi,
];

function isNoise(text: string): boolean {
  if (text.replace(/[^A-Za-z0-9]/g, '').length < 2) return true; // stray letters and marks
  return NOISE.some((re) => re.test(text));
}

// ─── 3. Tidying ───

// The size: a weight or volume, or a multipack ("8x380ml"). It ends the name.
const SIZE = /(?<![\d€])(\d+(?:[.,]\d+)?)\s*(kgm|kgs?|grms?|grh|grih|gms?|g|mls?|mi|cls?|ltrs?|litres?|l)\b|\b(\d{1,2})\s*x\s*(\d+(?:[.,]\d+)?)\s*(kgs?|grms?|gms?|g|mls?|cls?|ltrs?|l|m)?\b/i;
// A count: "4PK", "8'S", "6 Pack", "1 Roll". Tidied but left in place; it only ends
// the name when there's no size on the label (checked when the block stops).
const COUNT = /(?<![\d€])(\d+)\s*('?s|pk|packs?|rolls?)\b/i;

// A line that is only a size: "95g", "6 pack"
const SIZE_ONLY = /^\s*\d+(?:[.,]\d+)?\s*(kgm|kgs?|grms?|gms?|g|mls?|cls?|ltrs?|l|packs?|pk)\s*$/i;

const UNIT_NAMES: Record<string, string> = {
  kgm: 'kg', kg: 'kg', kgs: 'kg', grm: 'g', grms: 'g', grh: 'g', grih: 'g', gm: 'g', gms: 'g', g: 'g',
  ml: 'ml', mls: 'ml', mi: 'ml', m: 'ml', cl: 'cl', cls: 'cl', ltr: 'l', ltrs: 'l', litre: 'l', litres: 'l', l: 'l',
  pk: 'pk', pack: ' pack', packs: ' pack', roll: ' roll', rolls: ' roll',
};

// "650GRM" → "650g", "6 Pack" → "6 pack", "12 X100g" → "12x100g", "8'S" → "8's"
function tidySize(m: RegExpExecArray): string {
  if (m[3]) return `${m[3]}x${m[4]}${m[5] ? UNIT_NAMES[m[5].toLowerCase()] ?? m[5].toLowerCase() : ''}`;
  return `${m[1]}${UNIT_NAMES[m[2].toLowerCase()] ?? m[2].toLowerCase()}`;
}

// "4PK" → "4pk", "8'S" → "8's", "6 Pack" → "6 pack"
function tidyCount(m: RegExpExecArray): string {
  const unit = m[2].toLowerCase();
  if (unit === "'s" || unit === 's') return `${m[1]}'s`;
  return `${m[1]}${UNIT_NAMES[unit] ?? unit}`;
}

// Short words that stay in capitals ("GF", "SV", "KP"), unless they're ordinary words
const SMALL_WORDS = new Set(['of', 'in', 'on', 'to', 'by', 'an', 'or', 'at', 'is', 'it', 'no', 'my', 'mr', 'up', 'go']);

function niceCase(word: string): string {
  const letters = word.replace(/[^A-Za-z]/g, '');
  if (letters.length === 0 || letters !== letters.toUpperCase()) return word; // already mixed case
  if (letters.length <= 2 && !SMALL_WORDS.has(letters.toLowerCase())) return word;
  // "NATURE'S" → "Nature's", "PEP/M" → "Pep/M", "MADEIRA/CH" → "Madeira/Ch"
  return word.toLowerCase().replace(/(^|[^a-z'])([a-z])/g, (_, before, c) => before + c.toUpperCase());
}

// A block from candidates[s] down: each line below that sits in the same column,
// until a gap or the size line. The lines taken are marked as used.
function growBlock(candidates: Line[], s: number, used: Set<number>): Line[] {
  const block = [candidates[s]];
  used.add(s);
  let left = candidates[s].left;
  let right = candidates[s].right;
  let sizeFound = SIZE.test(candidates[s].text);
  for (let i = s + 1; i < candidates.length; i++) {
    const line = candidates[i];
    const last = block[block.length - 1];
    if (used.has(i) || line.top < last.top + last.height * 0.5) continue; // beside the last line, not under it
    if (!(line.left < right && line.right > left)) continue;              // another column
    const gap = line.top - last.bottom;
    // A size on its own may sit a little lower (Lidl: allergens in between)
    const limit = Math.max(last.height, line.height) * (SIZE_ONLY.test(line.text) ? 4 : 2.2);
    if (sizeFound) break;
    if (gap > limit) break;
    block.push(line);
    used.add(i);
    left = Math.min(left, line.left);
    right = Math.max(right, line.right);
    sizeFound = SIZE.test(line.text);
  }
  return block;
}

// ─── The same label as the price ───

// In price heights (h) from the middle of the price. Measured on the development
// labels and the early shop scans (12–14 Nov): names sit up to 4h above the price
// (Lidl, Tesco), up to 2h below it (Aldi), and up to 8h to the side (Dunnes, whose
// price is at the far right). Neighbouring labels and the packs' own print are
// further away; when two blocks are both close, the nearer one wins (NEAR_WEIGHT).
const SAME_LABEL_UP = 4.5;
const SAME_LABEL_DOWN = 2.5;
const SAME_LABEL_SIDE = 9;
const NEAR_WEIGHT = 6;
// Only Dunnes prints the name to the right of the price ("ONLY €6.50" on the left).
// Everywhere else, text starting right of the price is the next label along
// (Lidl's Alesto labels side by side).
const NAME_RIGHT_OF_PRICE = (store: string) => /dunnes/i.test(store);

// The label's scale: the price's height, or the biggest price close to it. SuperValu's
// deal and Real Rewards labels put the small "each" price at the bottom, under a big
// deal or Rewards price; measured by the small one, the name would look too far away.
const PRICE_LIKE = /^[€\s]*\d{1,3}([.,]\d{2})?\s*c?$/i;
function labelScale(lines: Line[], p: PriceBox): number {
  const h0 = p.y1 - p.y0;
  const cx = (p.x0 + p.x1) / 2;
  const cy = (p.y0 + p.y1) / 2;
  const near = lines.filter((l) =>
    PRICE_LIKE.test(l.text) &&
    Math.abs((l.left + l.right) / 2 - cx) <= 12 * h0 && Math.abs((l.top + l.bottom) / 2 - cy) <= 8 * h0);
  return Math.max(h0, ...near.map((l) => l.height));
}

function onSameLabel(l: Line, p: PriceBox, h: number, store: string): boolean {
  if (!NAME_RIGHT_OF_PRICE(store) && l.left > p.x1) return false;
  const cy = (p.y0 + p.y1) / 2;
  const cx = (p.x0 + p.x1) / 2;
  const ly = (l.top + l.bottom) / 2;
  const lx = (l.left + l.right) / 2;
  return ly >= cy - SAME_LABEL_UP * h && ly <= cy + SAME_LABEL_DOWN * h && Math.abs(lx - cx) <= SAME_LABEL_SIDE * h;
}

// How far the block is from the price: the nearest corner-to-corner gap, in price heights
function distanceInPriceHeights(block: Line[], p: PriceBox, h: number): number {
  const top = Math.min(...block.map((l) => l.top));
  const bottom = Math.max(...block.map((l) => l.bottom));
  const left = Math.min(...block.map((l) => l.left));
  const right = Math.max(...block.map((l) => l.right));
  const dx = Math.max(0, left - p.x1, p.x0 - right);
  const dy = Math.max(0, top - p.y1, p.y0 - bottom);
  return Math.hypot(dx, dy) / h;
}

const isPriceBox = (l: Line, p: PriceBox) => Math.abs(l.top - p.y0) < 2 && Math.abs(l.left - p.x0) < 2;

// A price of the same size directly under the block (within 2.5 price heights, under
// at least half of it): the block is that price's name, on the next label along.
function priceUnder(block: Line[], p: Line, h: number): boolean {
  const bottom = Math.max(...block.map((l) => l.bottom));
  const left = Math.min(...block.map((l) => l.left));
  const right = Math.max(...block.map((l) => l.right));
  const overlap = Math.min(right, p.right) - Math.max(left, p.left);
  return p.top > bottom && p.top - bottom < 2.5 * h && overlap >= 0.5 * (p.right - p.left);
}

// ─── The name ───

// The lines of the name. With the price's place in the photo, only lines on the same
// label count (shop photos take in neighbouring labels and the packs' own print).
export function nameBlock(pieces: OcrPiece[], priceBox: PriceBox | null = null, store = ''): Line[] {
  const lines = pieces.map(toLine).filter((l) => l.text !== '');
  if (lines.length === 0) return [];

  // Very tall pieces are prices, big promotion words or text running down the side
  const tallest = Math.max(...lines.map((l) => l.height));
  const h = priceBox ? labelScale(lines, priceBox) : 0;
  const candidates = lines
    .map((l) => ({ ...l, text: CUT.reduce((t, re) => t.replace(re, ' '), l.text).replace(/\s+/g, ' ').trim() }))
    .filter((l) => l.text !== '' && !isNoise(l.text) && l.height < tallest * 0.75 && l.height <= (l.right - l.left) * 1.5)
    .filter((l) => priceBox === null || onSameLabel(l, priceBox, h, store))
    .sort((a, b) => a.top - b.top || a.left - b.left);
  if (candidates.length === 0) return [];

  // 2. Name blocks: lines one under the other in the same column. Every line
  //    not yet in a block starts one; the strongest block is the name.
  const used = new Set<number>();
  let best: Line[] = [];
  let bestScore = -Infinity;
  // Other labels' prices: as big as this one and on the same shelf row
  const otherPrices = priceBox
    ? lines.filter((l) =>
        PRICE_LIKE.test(l.text) && !isPriceBox(l, priceBox) && l.height >= 0.9 * h &&
        Math.abs((l.top + l.bottom) / 2 - (priceBox.y0 + priceBox.y1) / 2) < h)
    : [];
  candidates.forEach((start, s) => {
    if (used.has(s)) return;
    const block = growBlock(candidates, s, used);
    if (otherPrices.some((p) => priceUnder(block, p, h))) return; // another label's name
    const letters = block.reduce((n, l) => n + l.text.replace(/[^A-Za-z]/g, '').length, 0);
    const near = priceBox ? NEAR_WEIGHT * distanceInPriceHeights(block, priceBox, h) : 0;
    const score = letters + (block.some((l) => SIZE.test(l.text)) ? 15 : 0) + (block.length - 1) * 5 - near;
    if (score > bestScore) { best = block; bestScore = score; }
  });
  return best;
}

export function labelName(pieces: OcrPiece[], priceBox: PriceBox | null = null, store = ''): string {
  const block = nameBlock(pieces, priceBox, store);

  // 3. Words in order, the size moved to the end, counts tidied where they are
  let size = '';
  const words: string[] = [];
  for (const line of block) {
    let text = line.text.replace(/["“”]/g, '');
    const m = SIZE.exec(text);
    if (m && !size) {
      size = tidySize(m);
      // Anything after the size on its line is stray marks and numbers ("75MI 2 /21")
      const after = text.slice(m.index + m[0].length).replace(/[\s/|\d.,-]+/g, ' ').trim();
      text = (text.slice(0, m.index) + ' ' + after).trim();
    }
    const c = COUNT.exec(text);
    if (c) text = text.slice(0, c.index) + tidyCount(c) + text.slice(c.index + c[0].length);
    for (const w of text.split(/\s+/)) if (w && /[A-Za-z0-9&]/.test(w)) words.push(/^\d+('s|pk| pack| roll)$/.test(w) ? w : niceCase(w));
  }
  return [...words, size].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}
