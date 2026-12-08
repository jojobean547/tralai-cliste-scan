// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Rebuilding a shelf price from the small print: unit price x pack size.
// "€23.12 per kg" and "125g" give €2.89, even when the big price was never read.
// Plain functions, tested on the computer:
//   npx tsx scripts/checkUnitPrice.ts
//
// Unit prices are printed rounded, so every expected price comes with a tolerance:
// half of the last printed digit, times the pack size, plus one cent.
//
// The functions take the OCR pieces' texts one by one (not joined into one line),
// so a number from one piece is never glued to a unit from the next.

export type Per = 'kg' | 'litre' | 'each' | 'metre' | 'sheet';

export interface UnitPrice {
  valueEur: number;      // as printed: 0.77 in "100 sheets = 0.77"
  per: Per;
  perQuantity: number;   // 100 in "100 sheets = 0.77", 1 otherwise
  precisionEur: number;  // half of the last printed digit: €23.12 -> 0.005, 7.6c -> 0.0005
  text: string;          // the piece it came from
}

export interface PackSize {
  quantity: number;      // in kg, litres, items, metres or sheets
  unit: Per;
  text: string;
}

export interface ExpectedPrice {
  priceEur: number;      // unrounded
  toleranceEur: number;
  unitPrice: UnitPrice;
  pack: PackSize;
}

// ---- numbers ----

// "23.12", "23,12", "16.0", "120", "9 99" (OCR read the decimal point as a space)
// and "4. 88" (a space after the point)
const NUM = String.raw`\d{1,4}(?:[.,]\s?\d{1,2}|\s\d{2}(?!\d))?`;

function toNumber(raw: string): { value: number; decimals: number } {
  let s = raw.trim().replace(',', '.').replace(/\.\s+/, '.').replace(/\s+/, '.');
  // "€2405per ka", "€1664/LTR": four figures and no point is €24.05, €16.64 (ML Kit
  // missed the point). Three figures stay as they are: "€120 per litre" is real.
  if (/^\d{4}$/.test(s)) s = `${s.slice(0, 2)}.${s.slice(2)}`;
  const dot = s.indexOf('.');
  return { value: Number(s), decimals: dot < 0 ? 0 : s.length - dot - 1 };
}

// Half of the last printed digit, in euro.
const halfLastDigit = (decimals: number, inCents: boolean) =>
  (0.5 * 10 ** -decimals) / (inCents ? 100 : 1);

// ---- unit prices ----

// Unit words as printed, OCR slips included ("per ko", "per ka", "perk", "/KGM", "/MTK").
const PER_WORDS: [Per, string][] = [
  ['kg', String.raw`kgm|kg|k[oa]?(?![a-z])`],
  ['litre', String.raw`litres?|itre|ltre|ltr|lt|l(?![a-z])`],
  ['metre', String.raw`metres?|metr|mtrs?|mtk|m(?![a-z])`],
  ['each', String.raw`each|unit|piece`],
];
const PER_ALT = PER_WORDS.map(([, w]) => `(?:${w})`).join('|');
const perOf = (word: string): Per =>
  PER_WORDS.find(([, w]) => new RegExp(`^(?:${w})$`, 'i').test(word))![0];

// "€4.52 per litre", "€ 5.50per kg", "€3.18perk", "€11.87/KGM", "€0.53/MTK", "€ 9.99each"
const EURO_PER = new RegExp(
  String.raw`(?<![\d.,])€?\s*(${NUM})\s*(?:per\s*|\/\s*)(${PER_ALT})|(?<![\d.,])€\s*(${NUM})\s*(each)`,
  'gi',
);
// "32.3c Each", "99.9cEach", "81.7c per metr", "7.6c per metre"
const CENTS_PER = new RegExp(
  String.raw`(?<![\d.,])(\d{1,3}(?:[.,]\d{1,2})?)\s*c\s*(?:per\s*)?(${PER_ALT})`,
  'gi',
);
// "1KG=8.32", "1 KG = 6.74", "1L=13.83", "1 piece = 0.29", "100 sheets = 1.35",
// "1KG-4.20/3.50" (a range of pack sizes: both prices), "1 KG 8.32" (the "=" not read)
const EQUALS = new RegExp(
  String.raw`(?<![\d.,])(\d{1,3})\s*(kg|l|piece|sheets?)\s*[=-]?\s*(\d{1,4}[.,]\d{1,2})(?:\s*\/\s*(\d{1,4}[.,]\d{1,2}))?`,
  'gi',
);

const EQUALS_PER: Record<string, Per> = { kg: 'kg', l: 'litre', piece: 'each', sheet: 'sheet', sheets: 'sheet' };

// The pieces' texts with every unit-price match blanked out, so "1KG=8.32" is never
// read again as a 1 kg pack.
function scanUnitPrices(texts: string[]): { found: UnitPrice[]; rest: string[] } {
  const found: UnitPrice[] = [];
  const rest = texts.map((text) => {
    let left = text;
    const blank = (m: RegExpMatchArray) => {
      left = left.replace(m[0], ' '.repeat(m[0].length));
    };
    for (const m of text.matchAll(EQUALS)) {
      const per = EQUALS_PER[m[2].toLowerCase()];
      for (const raw of [m[3], m[4]]) {
        if (!raw) continue;
        const n = toNumber(raw);
        found.push({ valueEur: n.value, per, perQuantity: Number(m[1]), precisionEur: halfLastDigit(n.decimals, false), text });
      }
      blank(m);
    }
    for (const m of left.matchAll(CENTS_PER)) {
      const n = toNumber(m[1]);
      found.push({ valueEur: n.value / 100, per: perOf(m[2]), perQuantity: 1, precisionEur: halfLastDigit(n.decimals, true), text });
      blank(m);
    }
    for (const m of left.matchAll(EURO_PER)) {
      const n = toNumber(m[1] ?? m[3]);
      found.push({ valueEur: n.value, per: perOf(m[2] ?? m[4]), perQuantity: 1, precisionEur: halfLastDigit(n.decimals, false), text });
      blank(m);
    }
    return left;
  });
  // the same unit price printed twice counts once
  const seen = new Set<string>();
  return {
    found: found.filter((u) => {
      const key = `${u.valueEur}/${u.perQuantity}${u.per}`;
      if (u.valueEur <= 0 || seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
    rest,
  };
}

// Every unit price on the label. Tesco and Lidl can print two (club and regular).
export function parseUnitPrices(texts: string[]): UnitPrice[] {
  return scanUnitPrices(texts).found;
}

// ---- pack sizes ----

const AMOUNT: [RegExp, Per, number][] = [
  [/^(?:kgs?)$/i, 'kg', 1],
  [/^(?:g|gm|gms|grm|grms)$/i, 'kg', 0.001],
  [/^(?:l|ltrs?|litres?)$/i, 'litre', 1],
  [/^(?:cl|cls)$/i, 'litre', 0.01],
  [/^(?:ml|mls|mi)$/i, 'litre', 0.001], // "75MI" is OCR for 75ml
];
const AMOUNT_WORD = String.raw`kgs?|grms?|gms?|g|mls?|mi|cls?|ltrs?|litres?|l`;
const amountOf = (n: number, word: string): [number, Per] | null => {
  const a = AMOUNT.find(([re]) => re.test(word));
  return a ? [n * a[2], a[1]] : null;
};

// "4PK34GRM", "5x24g", "6 x 400g"
const MULTI = new RegExp(String.raw`(?<![\d.,])(\d{1,2})\s*(?:x|pk)\s*(\d+(?:[.,]\d+)?)\s*(${AMOUNT_WORD})(?![a-z])`, 'gi');
// "12x330": a can multipack with the ml left off
const MULTI_CANS = /(?<![\d.,])(\d{1,2})\s*x\s*(\d{3})(?![\d.,a-z])/gi;
// "4 Rollsx60 Sheets" = 240 sheets
const ROLLS = /(?<![\d.,])(\d{1,2})\s*rolls?\s*x\s*(\d{2,4})\s*sheets?/gi;
// "330ml", "Pack400g", "500GM", "1 Litre", "1.5kg", "250g/300g"
const SINGLE = new RegExp(String.raw`(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(${AMOUNT_WORD})(?![a-z])`, 'gi');
// "25MTRS", "25M", "5M". Lidl prints a code like "1M" on most labels, which is why a
// metre pack only ever pairs with a price per metre (see expectedPrices).
const METRES = /(?<![\d.,])(\d{1,3})\s*(?:mtrs?|metres?|m)(?![a-z])/gi;
// "12's", "12S", "15EA", "2PK", "3 pack", "80's"
const COUNT = /(?<![\d.,])(\d{1,3})\s*(?:'s|’s|s|ea|pk|packs?|pcs|pieces?)(?![a-z])/gi;

// Every pack size on the label. More than one is normal ("80's/250g", "250g/300g",
// "400g drained weight 240g"), so all of them are returned.
export function parsePackSizes(texts: string[]): PackSize[] {
  const found: PackSize[] = [];
  const add = (quantity: number, unit: Per, text: string) => {
    if (quantity > 0 && !found.some((p) => p.unit === unit && Math.abs(p.quantity - quantity) < 1e-9)) {
      found.push({ quantity, unit, text });
    }
  };
  for (const text of scanUnitPrices(texts).rest) {
    let left = text;
    const take = (re: RegExp, onMatch: (m: RegExpMatchArray) => void) => {
      for (const m of left.matchAll(re)) {
        onMatch(m);
        left = left.replace(m[0], ' '.repeat(m[0].length));
      }
    };
    take(ROLLS, (m) => add(Number(m[1]) * Number(m[2]), 'sheet', text));
    take(MULTI, (m) => {
      const a = amountOf(Number(m[2].replace(',', '.')), m[3]);
      if (a) add(Number(m[1]) * a[0], a[1], text);
      add(Number(m[1]), 'each', text);
    });
    take(MULTI_CANS, (m) => add(Number(m[1]) * Number(m[2]) * 0.001, 'litre', text));
    take(SINGLE, (m) => {
      const a = amountOf(Number(m[1].replace(',', '.')), m[2]);
      if (a) add(a[0], a[1], text);
    });
    take(METRES, (m) => add(Number(m[1]), 'metre', text));
    take(COUNT, (m) => add(Number(m[1]), 'each', text));
  }
  // SuperValu prints "& VAN 4PK" and "115GRM" on separate lines: 4 x 115g (1.5.0).
  // Only a pack count ("4PK", "6 pack") with exactly one weight or volume.
  const counts = found.filter((p) => p.unit === 'each' && /\d\s*(?:pk|packs?)(?![a-z])/i.test(p.text));
  const amounts = found.filter((p) => p.unit === 'kg' || p.unit === 'litre');
  if (counts.length === 1 && amounts.length === 1 && counts[0].text !== amounts[0].text && counts[0].quantity > 1) {
    add(counts[0].quantity * amounts[0].quantity, amounts[0].unit, `${counts[0].text} + ${amounts[0].text}`);
  }
  return found;
}

// ---- putting them together ----

// Every price the unit prices and pack sizes agree on, where the units match.
export function expectedPrices(unitPrices: UnitPrice[], packs: PackSize[]): ExpectedPrice[] {
  const out: ExpectedPrice[] = [];
  for (const u of unitPrices) {
    for (const pack of packs) {
      if (pack.unit !== u.per) continue;
      const times = pack.quantity / u.perQuantity;
      const priceEur = u.valueEur * times;
      if (priceEur < 0.05 || priceEur > 500) continue; // nothing on a shelf label
      out.push({ priceEur, toleranceEur: u.precisionEur * times + 0.01, unitPrice: u, pack });
    }
  }
  return out;
}

export function expectedPricesFromText(texts: string[]): ExpectedPrice[] {
  return expectedPrices(parseUnitPrices(texts), parsePackSizes(texts));
}

// ML Kit often drops the point in the small unit price: "€778per ka" for €7.78 per kg,
// "€654/LTR" for €6.54, "€65/KGM" for €6.5 (1.5.0). A two- or three-figure unit price
// with no point might be one of these, so it is also tried with the point put back.
// These guesses are only good enough to CONFIRM a shelf price that was read; they are
// never used to rebuild one, because "€120 per litre" (toothpaste) is real.
export function pointGuessedPricesFromText(texts: string[]): ExpectedPrice[] {
  const guesses: UnitPrice[] = [];
  for (const u of parseUnitPrices(texts)) {
    if (u.perQuantity !== 1 || !Number.isInteger(u.valueEur) || u.valueEur < 10 || u.valueEur > 999) continue;
    if (/c\s*(?:per\s*)?[a-z]/i.test(u.text) && !/€/.test(u.text)) continue; // "32c each" is real cents
    guesses.push({ ...u, valueEur: u.valueEur / 10, precisionEur: 0.05 });
    guesses.push({ ...u, valueEur: u.valueEur / 100, precisionEur: 0.005 });
  }
  return expectedPrices(guesses, parsePackSizes(texts));
}

// Does a price fit what the small print says?
export const fitsExpected = (price: number, e: ExpectedPrice) =>
  Math.abs(price - e.priceEur) <= e.toleranceEur + 1e-9;
