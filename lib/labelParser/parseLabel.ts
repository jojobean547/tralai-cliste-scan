// The app's Irish shelf-label parser.
//
// Starts from the capstone rules (extractFromOcr.ts, which stays frozen as the
// baseline) and adds:
//   - shared fixes that apply to every store            (marked SHARED)
//   - store-specific rules, switched on in storeProfiles.ts  (marked PROFILE)
//
// Measure every change with:  npx tsx scripts/scoreParser.ts

import type { OcrPiece, ParsedLabel } from './extractFromOcr';
import { findAll, minBy, pyRound, search } from './pyCompat';
import { profileFor, type StoreProfile } from './storeProfiles';
import { expectedPricesFromText, fitsExpected, pointGuessedPricesFromText, type ExpectedPrice } from './unitPrice';

export type { OcrPiece, ParsedLabel };

// What the app gets back: the scored capstone fields, plus hints for the confirm card.
export type ParseResult = ParsedLabel & {
  // A deal was spotted ("3 for") but the rest couldn't be read: the quantity, for the
  // confirm card to pre-fill. Never guessed into the deal fields themselves (1.2.0).
  deal_qty_hint: number | null;
  // Where the shelf price came from (1.4.0):
  //   read                the price printed on the label
  //   rebuilt_with_cents  unit price x pack size, with the cents the OCR did catch
  //   rebuilt             unit price x pack size alone: the card should ask to check it
  price_source: PriceSource;
  // Whether unit price x pack size agrees with the shelf price (1.4.0):
  //   confirmed      it agrees (or, for a rebuilt price, the cents agree with it)
  //   mismatch       it disagrees, and no other price on the label agrees
  //   no_unit_price  nothing to check with: no unit price and pack size that go together
  //   not_checked    the price was rebuilt from the unit price alone, so nothing else
  //                  could check it
  price_check: PriceCheck;
  // Where the shelf price chosen sits in the photo (1.6.0), so the product name can be
  // read from the same label (lib/labelParser/labelName.ts). null when no price was read.
  price_box: PriceBox | null;
};

export type PriceBox = { x0: number; y0: number; x1: number; y1: number };

export type PriceSource = 'read' | 'rebuilt_with_cents' | 'rebuilt' | null;
export type PriceCheck = 'confirmed' | 'mismatch' | 'no_unit_price' | 'not_checked';

// Bump this whenever the rules change, so test-mode records say which rules produced them.
// 1.3.1: no rule change here; ML Kit reading fixes for Dunnes raised cents and
// SuperValu price pairs (lib/labelParser/fromMlKit.ts), so saved scans say which ran.
// 1.4.0: the shelf price is checked against unit price x pack size, and rebuilt from
// them when the big price wasn't read (lib/labelParser/unitPrice.ts). Dates are never
// prices; the photo-middle rule only picks a price on another line; Centra's "Each";
// "3 FOR … 5.00" is a deal total. More ML Kit reading fixes in fromMlKit.ts.
// 1.5.0: from the first fresh in-store test set: Lidl's Lidl Plus price is the one under
// "With Lidl Plus"; "BUY 2 FOR" with an unreadable price is passed on as "2 for"; a unit
// price with its point dropped ("€778per ka") can confirm a shelf price; "4PK" + "115GRM"
// on separate lines is a 460g pack. The confirm card now shows the unit-price check.
// ML Kit reading fixes for "2 .99", "per !itre" and "2:S" in fromMlKit.ts.
// 1.6.0: no price rule change; says where the chosen price sits (price_box), so the
// product name is read from the same label (labelName.ts). Saved scans keep the name read.
export const PARSER_VERSION = '1.6.0';

// The photo's size, when the label was photographed in the app (1.3.0). Photos taken in
// store often catch a second label, or a price on the packaging, above or below the one
// in the camera frame. The frame sits in the middle of the photo, so the price nearest
// the middle wins among the big ones. Not given for the development labels, which are
// cropped to one label, so their results are unchanged.
export type PhotoFrame = { width: number; height: number };

// A price at least this share of the biggest price's height still counts as "big"
const FRAME_BIG_SHARE = 0.4;

// 1.4.0: the price nearest the middle only wins when it is far enough from the biggest
// price to be on another label: this many of the biggest price's heights above or below
// it, or to the side (Lidl's labels sit side by side). To the side it must also be about
// as big: neighbouring labels' prices are the same size, but an old price beside the new
// one on the same label is clearly smaller (Dunnes' "€4.00" beside "3.00"), and is not
// a reason to switch.
const FRAME_OTHER_LABEL_UP_DOWN = 1.5;
const FRAME_OTHER_LABEL_SIDEWAYS = 3;
const FRAME_OTHER_LABEL_SIZE = 0.8;

type Piece = {
  text: string;
  height: number;
  cx: number;
  cy: number;
  w: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
};

function emptyOutput(): ParsedLabel {
  return {
    standard_price: null, clubcard_price: null, has_clubcard_price: false,
    deal_type: null, deal_qty: null, deal_price: null,
    unit_price: null, unit: null, brand: null, item_name: null,
    weight_volume: null, deposit_price: null,
  };
}

function toPiece(text: string, bbox: [number, number][]): Piece {
  const xs = bbox.map((pt) => pt[0]);
  const ys = bbox.map((pt) => pt[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { text, height: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, x0, x1, y0, y1 };
}

// ---------------------------------------------------------------
// Patterns (capstone originals unless marked)
// ---------------------------------------------------------------

const UNITS = '(kgm|kg|grm|g|litres?|ltre|ltr|l|mls?|each|unit|piece)';
const UNIT_PRICE_PATTERN = new RegExp(String.raw`€\s*(\d+[.,]?\d*)\s*(?:per\s+|\/)?\s*` + UNITS + String.raw`\b`, 'i');
const UNIT_PRICE_CENTS_PATTERN = new RegExp(String.raw`(\d+(?:\.\d+)?)\s*c\b\s*(?:per\s+|\/)?\s*` + UNITS, 'i');
const UNIT_PRICE_EQUALS_PATTERN = new RegExp(String.raw`1\s*` + UNITS + String.raw`\s*=\s*€?\s*(\d+[.,]\d{2})`, 'i');
const UNIT_PRICE_SLASH_PATTERN = new RegExp(String.raw`[€E6C0]?(\d{1,3}[.,]\d{1,2})\s*[\/f]\s*` + UNITS, 'i');
const UNIT_PRICE_PER_PATTERN = new RegExp(String.raw`[€E6C0]?(\d{1,3}(?:[.,]\d{1,2})?)\s*per\s+` + UNITS + String.raw`\b`, 'i');
const UNIT_CANONICAL: Record<string, string> = {
  kgm: 'kg', kg: 'kg', grm: 'g', g: 'g',
  ltre: 'l', ltr: 'l', l: 'l', litre: 'l', litres: 'l',
  ml: 'ml', mls: 'ml', each: 'unit', unit: 'unit', piece: 'unit',
};

// SHARED (G2): the quantity is 1–2 digits and can't sit inside another number,
// so "1.751 for €5" and "€3.50 for €5" no longer give quantities of 751 or 50.
// 1.4.0: and the price at most 3 figures, so "3 FOR" followed by a barcode in reading
// order ("3 for 762220231") isn't a deal.
const DEAL_PATTERN = /(?<![\d.,])(\d{1,2})\s*for\s*€?\s*(\d{1,3}(?:\.\d{1,2})?)(?![a-zA-Z0-9])/i;

const CLUBCARD_KEYWORDS = ['clubcard', 'club card', 'lidl plus', 'rewards'];
const PRICE_PATTERN = /€?\s*(?<![\d.])(\d{1,3}\.\d{2})\b(?!\.\d)/;
const CENTS_PRICE_PATTERN = /(?<![\d.,])(\d{1,2})\s*c\b/;
const WHOLE_EURO_PATTERN = /€\s*(\d{1,4})\b(?!\s*[.,])/;
const DEPOSIT_PATTERN = new RegExp(
  String.raw`(?:deposit|drs)\D{0,15}?(?:€\s*(\d+\.\d{2})|(\d{1,2})\s*c\b)` +
  String.raw`|(?:€?\s*(\d+\.\d{2})|(\d{1,2})\s*c\b)\s*(?:drs\s+)?(?:deposit|drs)`,
  'i',
);
const MULTIPACK_PATTERN = /(?<!€)\b(\d{1,2}\s*x\s*\d+(?:[.,]\d+)?\s*(?:kgs?|grms?|gms?|g|mls?|cls?|ltrs?|l|m)?)\b/i;
const WEIGHT_PATTERN = /(?<!€)(?<!€ )\b(\d+(?:[.,]\d+)?)\s*(kgs?|grms?|gms?|g|mls?|cls?|ltrs?|l|packs?)\b/i;

// SHARED (G1): a line that states a price per kg / litre / metre is a unit price,
// never the shelf price or the club price. Catches OCR variants like "€17.89per ko",
// and Lidl's "1KG = 8.32" and "100 sheets = 1.35" (1.1.0).
// 1.4.0: also "€0.53/MTK" (per metre) and "35.0c each".
const UNIT_LINE = /\d\s*per|\bper\b|kgm\b|ltr\b|mtk\b|\/\s*(?:kgm?|l|lt|m)\b|\d\s*c\s*each\b|=/i;
const isUnitLine = (text: string) => UNIT_LINE.test(text);

// SHARED (1.4.0): "End 15.07.26" and "End 22.07 26" (ML Kit) are dates, never prices.
const DATES = /\bend\s*\d{1,2}[.\/-]\s?\d{2}(?:[.\/\-\s]\s?\d{2,4})?|\b\d{1,2}[.\/]\d{2}[.\/]\d{2,4}\b/gi;
const withoutDates = (text: string) => text.replace(DATES, ' ');

// The cents the OCR caught when it missed the big euros: ".30", "|.20", "49.", "30"
const CENTS_FRAGMENT = /^[|€]?\s*[.,]?(\d{2})[.,]?$/;

// SHARED (G4): Irish shelves only use "cheapest free" for 3 for 2.
const CHEAPEST_FREE = /cheapest\s+(?:item|product)\s+free/i;

// PROFILE (Dunnes): "SAVE €1.50" or "SAVE 50c"
const SAVE_AMOUNT = /\bsave\s*(?:€\s*(\d{1,3}(?:\.\d{2})?)|(\d{1,2})\s*c\b)/i;

// PROFILE (Tesco): "Any 2" above "for €5"
const ANY_N = /^any\s*(\d{1,2})?$/i;
const FOR_EURO = /^for\s*€\s*(\d{1,3}(?:\.\d{2})?)$/i;

function classifyDeal(qtyStr: string, valueStr: string): ['price' | 'qty', number, number] {
  const qty = parseInt(qtyStr, 10);
  if (!valueStr.includes('.') && parseInt(valueStr, 10) < qty) return ['qty', qty, Number(valueStr)];
  return ['price', qty, Number(valueStr)];
}

const sameColumn = (p: Piece, q: Piece) => Math.abs(p.cx - q.cx) < Math.max(p.w, q.w);

// SHARED (G8, 1.1.0): two pieces are on the same row when they sit side by side
// at the same height. The capstone only checked the height, so small print directly
// UNDER a big price (Lidl's "100 sheets = 0.25") counted as the same row and the
// price was skipped. Now pieces stacked above each other never count as one row.
const sameRow = (p: Piece, q: Piece) => {
  const sameHeight = Math.abs(p.cy - q.cy) < Math.max(p.height, q.height) / 2; // capstone rule
  const xOverlap = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0);
  const sideBySide = xOverlap < 0.5 * Math.min(p.w, q.w);
  return sameHeight && sideBySide;
};

// PROFILE (Tesco): join "€8" (or "€3.") with the small cents number printed to
// its right, "35", into one piece "€8.35". The cents sit within the height of
// the euro digits and close beside them.
function joinSuperscriptCents(pieces: Piece[]): Piece[] {
  const euroRe = /^€\s*(\d{1,3})\.?$/;
  const result = [...pieces];
  for (const cents of pieces) {
    if (!/^\d{2}$/.test(cents.text.trim())) continue;
    const options = result.filter((e) =>
      euroRe.test(e.text.trim()) &&
      cents.cx > e.cx &&
      cents.cy >= e.y0 && cents.cy <= e.y1 &&
      cents.height < e.height &&
      cents.x0 - e.x1 <= 1.2 * e.height,
    );
    if (options.length === 0) continue;
    const euro = minBy(options, (e) => cents.x0 - e.x1);
    const merged: Piece = {
      ...euro,
      text: `€${euroRe.exec(euro.text.trim())![1]}.${cents.text.trim()}`,
      x1: Math.max(euro.x1, cents.x1),
    };
    merged.w = merged.x1 - merged.x0;
    merged.cx = (merged.x0 + merged.x1) / 2;
    result[result.indexOf(euro)] = merged;
    result.splice(result.indexOf(cents), 1);
  }
  return result;
}

// PROFILE (Dunnes, 1.4.0): a big "€525" is €5.25 with the point missed. Only among the
// big text (at least half the height of the tallest piece with a digit).
function fixBigEuroPoint(pieces: Piece[]): Piece[] {
  const tallest = Math.max(0, ...pieces.filter((p) => /\d/.test(p.text)).map((p) => p.height));
  return pieces.map((p) => {
    const m = /^€\s?(\d)(\d{2})$/.exec(p.text.trim());
    return m && p.height >= 0.5 * tallest ? { ...p, text: `€${m[1]}.${m[2]}` } : p;
  });
}

// ---------------------------------------------------------------
// The parser
// ---------------------------------------------------------------

export function parseLabel(ocrResult: OcrPiece[], store: string, frame?: PhotoFrame): ParseResult {
  const profile: StoreProfile = profileFor(store);
  const output = emptyOutput();

  let pieces = ocrResult.map(([bbox, text]) => toPiece(text, bbox as [number, number][]));
  if (profile.superscriptCents) pieces = joinSuperscriptCents(pieces);
  if (profile.bigEuroPointMissed) pieces = fixBigEuroPoint(pieces);

  const fullText = pieces.map((p) => p.text).join(' ');
  const fullLower = fullText.toLowerCase();

  // ----- 1. Unit price -----
  let bestEach: [number, string] | null = null;
  let foundWeightUnit = false;
  for (const m of findAll(UNIT_PRICE_PATTERN, fullText)) {
    const u = UNIT_CANONICAL[m[2].toLowerCase()];
    const v = Number(m[1].replace(',', '.'));
    if (u !== 'unit') {
      output.unit_price = v; output.unit = u; foundWeightUnit = true;
      break;
    }
    if (bestEach === null && m[0].toLowerCase().includes('per')) bestEach = [v, u];
  }
  if (!foundWeightUnit && bestEach) [output.unit_price, output.unit] = bestEach;
  if (output.unit_price === null) {
    let m = search(UNIT_PRICE_CENTS_PATTERN, fullText);
    if (m) {
      output.unit_price = pyRound(Number(m[1]) / 100, 3);
      output.unit = UNIT_CANONICAL[m[2].toLowerCase()];
    } else if ((m = search(UNIT_PRICE_EQUALS_PATTERN, fullText))) {
      output.unit_price = Number(m[2].replace(',', '.'));
      output.unit = UNIT_CANONICAL[m[1].toLowerCase()];
    } else if ((m = search(UNIT_PRICE_SLASH_PATTERN, fullText))) {
      output.unit_price = Number(m[1].replace(',', '.'));
      output.unit = UNIT_CANONICAL[m[2].toLowerCase()];
    } else if ((m = search(UNIT_PRICE_PER_PATTERN, fullText))) {
      output.unit_price = Number(m[1].replace(',', '.'));
      output.unit = UNIT_CANONICAL[m[2].toLowerCase()];
    }
  }

  // ----- 2. Deals -----
  const setDeal = ([t, q, p]: ['price' | 'qty', number, number]) => {
    output.deal_type = t; output.deal_qty = q; output.deal_price = p;
  };

  // 2a. PROFILE (Tesco): "Any 2" with "for €5" below it in the same column
  if (profile.anyNForDeal) {
    for (const any of pieces) {
      const am = ANY_N.exec(any.text.trim());
      if (!am || !am[1]) continue;
      const below = pieces.filter((p) => p.cy > any.cy && sameColumn(p, any) && FOR_EURO.test(p.text.trim()));
      if (below.length === 0) continue;
      const forPiece = minBy(below, (p) => p.cy - any.cy);
      setDeal(['price', parseInt(am[1], 10), Number(FOR_EURO.exec(forPiece.text.trim())![1])]);
      break;
    }
  }

  // 2b. Deal written in one line: "2 for €10"
  if (output.deal_type === null) {
    const dm = search(DEAL_PATTERN, fullLower);
    if (dm) setDeal(classifyDeal(dm[1], dm[2]));
  }

  // 2c. Deal stacked vertically: "2" / "for" / "€7"
  let dealQtyHint: number | null = null;
  if (output.deal_type === null) {
    for (const f of pieces) {
      const am = /^(?:(\d{1,2})\s*)?for$/i.exec(f.text.trim());
      if (!am) continue;
      let qty = am[1] ?? null;
      if (qty === null) {
        const above = pieces.filter((p) => /^\d{1,2}$/.test(p.text.trim()) && p.cy < f.cy && sameColumn(p, f));
        if (above.length === 0) continue;
        qty = minBy(above, (p) => f.cy - p.cy).text.trim();
      }
      const below: [Piece, number][] = [];
      for (const p of pieces) {
        if (p.cy <= f.cy || !sameColumn(p, f) || isUnitLine(p.text)) continue; // SHARED (G1)
        const pm = search(PRICE_PATTERN, p.text); // SHARED (G5, 1.1.0): "End 15.07.26" is a date, not €15.07
        const wm = search(WHOLE_EURO_PATTERN, p.text);
        if (pm) below.push([p, Number(pm[1])]);
        else if (/^\d{3}$/.test(p.text.trim())) below.push([p, parseInt(p.text.trim(), 10) / 100]);
        else if (wm) below.push([p, Number(wm[1])]); // SHARED: whole euros, "€7"
      }
      if (below.length > 0) {
        const [, priceVal] = minBy(below, (t) => t[0].cy - f.cy);
        setDeal(classifyDeal(qty, priceVal.toFixed(2)));
        break;
      }
      dealQtyHint ??= parseInt(qty, 10); // "3 for" with nothing readable after it
    }
  }

  // 2c'. SHARED (1.5.0): "BUY 2 FOR" when the price after it couldn't be read
  // (Aldi's "BUY 2 FOR EL.00"): the quantity goes to the card, like "3 for" alone.
  if (output.deal_type === null && dealQtyHint === null) {
    const bm = /\bbuy\s*(\d{1,2})\s*for\b/i.exec(fullText);
    if (bm) dealQtyHint = parseInt(bm[1], 10);
  }

  // 2d. SHARED (G4): "Cheapest Item Free" is always 3 for 2
  if (CHEAPEST_FREE.test(fullText)) setDeal(['qty', 3, 2]);

  // For "3 for 2" the 2 is a count, not a price, so it must not block a €2 shelf price.
  const dealPriceAmount = output.deal_type === 'price' ? output.deal_price : null;

  // ----- 3. Deposit -----
  const dep = search(DEPOSIT_PATTERN, fullLower);
  if (dep) {
    const euro = dep[1] ?? dep[3];
    const cents = dep[2] ?? dep[4];
    if (euro) output.deposit_price = Number(euro);
    else if (cents) output.deposit_price = pyRound(parseInt(cents, 10) / 100, 2);
  }

  // ----- 4. Club card price -----
  const piecePrice = (p: Piece): number | null => {
    const text = withoutDates(p.text); // SHARED (1.4.0)
    const pm = search(PRICE_PATTERN, text);
    if (pm) return Number(pm[1]);
    const cm = search(CENTS_PRICE_PATTERN, text);
    if (cm) return pyRound(parseInt(cm[1], 10) / 100, 2);
    const wm = search(WHOLE_EURO_PATTERN, text);
    if (wm) return Number(wm[1]);
    if (/^\d{3}$/.test(text.trim())) return parseInt(text.trim(), 10) / 100;
    return null;
  };
  const hasKeyword = (lower: string) => CLUBCARD_KEYWORDS.some((kw) => lower.includes(kw));
  const dist = (p: Piece, q: Piece) => ((p.cx - q.cx) ** 2 + (p.cy - q.cy) ** 2) ** 0.5;

  for (const kwPiece of pieces) {
    const pl = kwPiece.text.toLowerCase();
    if (!hasKeyword(pl)) continue;
    output.has_clubcard_price = true;
    if (pl.includes('without')) continue;
    const own = piecePrice(kwPiece);
    if (own !== null) {
      output.clubcard_price = own;
      break;
    }
    // PROFILE (Lidl, 1.5.0): the nearest price below "With Lidl Plus", in its column.
    // Small print beside it ("1 KG = 1.58") is a unit price, but doesn't hide it.
    if (profile.clubPriceBelowKeyword) {
      const below = pieces.filter((p) =>
        p !== kwPiece && p.cy > kwPiece.cy && sameColumn(p, kwPiece) && !p.text.includes('=') && !isUnitLine(p.text),
      ).map((p) => [p, piecePrice(p)] as const)
        .filter(([, v]) => v !== null && v !== dealPriceAmount && v !== output.deposit_price);
      if (below.length > 0) {
        output.clubcard_price = minBy(below, ([p]) => p.cy - kwPiece.cy)[1];
        break;
      }
    }
    const candidates: [number, number][] = [];
    const withoutPieces = pieces.filter((p) => p.text.toLowerCase().includes('without') && hasKeyword(p.text.toLowerCase()));
    const eqRows = pieces.filter((q) => q.text.includes('='));
    for (const p of pieces) {
      if (
        p === kwPiece || !sameColumn(p, kwPiece) || p.text.includes('=') ||
        isUnitLine(p.text) || // SHARED (G1)
        eqRows.some((q) => sameRow(p, q))
      ) continue;
      const val = piecePrice(p);
      if (val === null || val === dealPriceAmount || val === output.deposit_price || val === output.unit_price) continue;
      const dKw = dist(p, kwPiece);
      if (withoutPieces.length > 0 && Math.min(...withoutPieces.map((w) => dist(p, w))) < dKw) continue;
      candidates.push([dKw, val]);
    }
    if (candidates.length > 0) {
      output.clubcard_price = candidates.reduce((best, c) =>
        c[0] < best[0] || (c[0] === best[0] && c[1] < best[1]) ? c : best,
      )[1];
    }
    break;
  }

  // ----- 5. Weight / volume -----
  for (const p of pieces) {
    if (p.text.includes('=')) continue;
    if (/^1\s*(kgm|kg|ltre|ltr|l|litre)\s*[-=]/i.test(p.text.trim())) continue;
    const mm = search(MULTIPACK_PATTERN, p.text);
    if (mm) { output.weight_volume = mm[1].toLowerCase().replace(/ /g, ''); break; }
    const wm = search(WEIGHT_PATTERN, p.text);
    if (wm) { output.weight_volume = `${wm[1]}${wm[2].toLowerCase()}`; break; }
  }

  // ----- 6. Item text -----
  const textPieces = pieces.filter((p) => !search(PRICE_PATTERN, p.text) && !/^\d+$/.test(p.text.trim())).map((p) => p.text);
  if (textPieces.length > 0) output.item_name = textPieces.join(' ');

  // ----- 7. Shelf price: the biggest price on the label -----
  // SHARED (G6, 1.1.0): unit-price lines are skipped directly (G1), so a shelf price that
  // happens to equal the unit price (a 1 kg bag, a 1 litre multipack) is no longer thrown away.
  const exclude = [output.clubcard_price, dealPriceAmount, output.deposit_price];
  const guardRows = pieces.filter((g) => /\bsave\b|\btotal\b/i.test(g.text));
  const rowGuarded = (p: Piece, rows: Piece[]) => rows.some((g) => sameRow(p, g));

  type Candidate = { value: number; height: number; piece: Piece; whole: boolean };
  const gather = (allowGuardedRows: boolean): Candidate[] => {
    const found: Candidate[] = [];
    for (const p of pieces) {
      const pl = p.text.toLowerCase();
      if (pl.includes('save') || pl.includes('total') || isUnitLine(p.text)) continue;
      if (!allowGuardedRows && rowGuarded(p, guardRows)) continue;
      const text = withoutDates(p.text); // SHARED (1.4.0)
      for (const pm of findAll(PRICE_PATTERN, text)) {
        const val = Number(pm[1]);
        if (!exclude.includes(val)) found.push({ value: val, height: p.height, piece: p, whole: false });
      }
      for (const pm of findAll(CENTS_PRICE_PATTERN, text)) {
        const val = pyRound(parseInt(pm[1], 10) / 100, 2);
        if (!exclude.includes(val)) found.push({ value: val, height: p.height, piece: p, whole: false });
      }
      for (const pm of findAll(WHOLE_EURO_PATTERN, text)) {
        const val = Number(pm[1]);
        if (!exclude.includes(val)) found.push({ value: val, height: p.height, piece: p, whole: true });
      }
    }
    // SHARED (G7, 1.1.0): "€3" beside "3.59" on the same row is a partial reading of €3.59,
    // not a second price, so the whole-euro version is dropped.
    const isPartial = (c: Candidate) =>
      c.whole && found.some((d) => !d.whole && Math.trunc(d.value) === c.value && d.piece !== c.piece && sameRow(c.piece, d.piece));
    return found.filter((c) => !isPartial(c));
  };
  let priceCandidates = gather(false);
  let chosenPiece: Piece | null = null;
  // SHARED (1.4.0): a price on the same row as "SAVE" is only skipped when there is
  // another price to take. Dunnes' "€6.69" beside a cut-off "SAVE 1" was left blank.
  if (priceCandidates.length === 0) priceCandidates = gather(true);

  if (priceCandidates.length > 0) {
    priceCandidates.sort((a, b) => b.height - a.height);
    let chosen = priceCandidates[0];

    // 1.3.0: in an app photo, the big price nearest the middle (the camera frame)
    // 1.4.0: ... only when it is far enough away to be on another label
    if (frame && priceCandidates.length > 1) {
      const tallest = priceCandidates[0];
      const big = priceCandidates.filter((c) => c.height >= FRAME_BIG_SHARE * tallest.height);
      const fromMiddle = (c: Candidate) => Math.hypot(c.piece.cx - frame.width / 2, c.piece.cy - frame.height / 2);
      const middle = minBy(big, fromMiddle);
      const h = tallest.height;
      const otherLabel =
        Math.abs(middle.piece.cy - tallest.piece.cy) > FRAME_OTHER_LABEL_UP_DOWN * h ||
        (Math.abs(middle.piece.cx - tallest.piece.cx) > FRAME_OTHER_LABEL_SIDEWAYS * h &&
          middle.height >= FRAME_OTHER_LABEL_SIZE * h);
      if (otherLabel) chosen = middle;
    }


    // SHARED (1.4.0): "3 FOR" was read but the deal price wasn't found under it. If the
    // other price is more than one item's price and no more than N of them, it is the
    // deal total: SuperValu's "3 FOR … 5.00" beside "€2.50".
    if (output.deal_type === null && dealQtyHint !== null && dealQtyHint >= 2) {
      const total = priceCandidates.reduce((a, b) => (b.value > a.value ? b : a));
      const single = total === chosen ? priceCandidates.find((c) => c.value !== total.value) : chosen;
      if (single && total.value > single.value && total.value <= dealQtyHint * single.value) {
        setDeal(['price', dealQtyHint, total.value]);
        chosen = single;
      }
    }
    output.standard_price = chosen.value;
    chosenPiece = chosen.piece;
  }

  // PROFILE (Centra, 1.4.0): the price for one item has "Each" under its right-hand end.
  // If that price was taken as the deal price ("3 For" above it), the two swap round.
  if (profile.eachMarksPrice) {
    const each = pieces.find((p) => /^each$/i.test(p.text.trim()));
    const marked = each
      ? pieces.filter((p) => p !== each && each.cy > p.cy && each.y0 - p.y1 < 2 * each.height && sameColumn(p, each) && piecePrice(p) !== null)
      : [];
    if (each && marked.length > 0) {
      const price = piecePrice(minBy(marked, (p) => Math.abs(p.x1 - each.x1)))!;
      if (output.deal_type === 'price' && output.deal_price === price && output.standard_price !== null && output.standard_price !== price) {
        output.deal_price = output.standard_price;
      }
      output.standard_price = price;
    }
  }

  // ----- 7b. PROFILE (Dunnes): price you pay = struck-through price − SAVE amount -----
  // The struck-through price sits directly above "SAVE" in the same column.
  // A "Total Price" (price plus deposit) is never the struck-through price.
  if (profile.saveArithmetic) {
    const totalRows = pieces.filter((g) => /\btotal\b/i.test(g.text));
    for (const s of pieces) {
      const sm = SAVE_AMOUNT.exec(s.text);
      if (!sm) continue;
      const saving = sm[1] ? Number(sm[1]) : parseInt(sm[2], 10) / 100;
      const above = pieces.filter((p) =>
        p !== s && p.cy < s.cy && sameColumn(p, s) && !isUnitLine(p.text) &&
        !/\btotal\b/i.test(p.text) && !rowGuarded(p, totalRows) && search(PRICE_PATTERN, p.text),
      );
      if (above.length === 0) continue;
      const was = Number(search(PRICE_PATTERN, minBy(above, (p) => s.cy - p.cy).text)![1]);
      const now = pyRound(was - saving, 2);
      if (now > 0) {
        output.standard_price = now;
        break;
      }
    }
  }

  // ----- 8. SHARED (1.4.0): check the shelf price with unit price x pack size -----
  // Only a price on the same label as the one chosen may replace it: in a shop photo the
  // unit price of the label next door can agree with that label's own price.
  const sameLabel = (p: Piece) =>
    chosenPiece === null ||
    (Math.abs(p.cy - chosenPiece.cy) <= FRAME_OTHER_LABEL_UP_DOWN * chosenPiece.height &&
      Math.abs(p.cx - chosenPiece.cx) <= FRAME_OTHER_LABEL_SIDEWAYS * chosenPiece.height);
  const others = gather(true).filter((c) => sameLabel(c.piece)).map((c) => c.value);
  const { source, check } = checkWithUnitPrice(output, pieces, others);

  const dealSeen = output.deal_type !== null;
  // The piece showing the final shelf price (Centra's "Each" rule may have swapped it),
  // nearest the one first chosen; the one first chosen if the price was worked out
  const shown = chosenPiece && output.standard_price !== null
    ? pieces.filter((p) => piecePrice(p) === output.standard_price)
    : [];
  const boxPiece = shown.length > 0 && chosenPiece ? minBy(shown, (p) => Math.hypot(p.cx - chosenPiece!.cx, p.cy - chosenPiece!.cy)) : chosenPiece;
  const price_box = boxPiece ? { x0: boxPiece.x0, y0: boxPiece.y0, x1: boxPiece.x1, y1: boxPiece.y1 } : null;
  return { ...output, deal_qty_hint: dealSeen ? null : dealQtyHint, price_source: source, price_check: check, price_box };
}

// Unit price x pack size gives what the shelf price should be (within rounding).
//   - A price that was read and agrees is confirmed.
//   - One that disagrees is swapped for another price on the label that agrees, if
//     there is one; otherwise it stays, marked as a mismatch.
//   - A blank price is rebuilt: with the cents the OCR caught (".30") when they fit,
//     otherwise from the unit price alone, only when every unit price agrees.
// A unit price that fits the club price (Tesco, Lidl print one for each) is left out.
// When the label has a club price that wasn't read, only the highest unit price of each
// kind is used: the lower one is the club price's, and must not confirm the club price
// as the shelf price.
// Changes output.standard_price.
function checkWithUnitPrice(
  output: ParsedLabel,
  pieces: Piece[],
  otherPrices: number[],
): { source: PriceSource; check: PriceCheck } {
  const club = output.clubcard_price;
  let expected = expectedPricesFromText(pieces.map((p) => p.text)).filter((e) => club === null || !fitsExpected(club, e));
  if (output.has_clubcard_price && club === null) {
    const highest = (e: ExpectedPrice) =>
      !expected.some((f) => f.unitPrice.per === e.unitPrice.per && f.unitPrice.valueEur / f.unitPrice.perQuantity > e.unitPrice.valueEur / e.unitPrice.perQuantity);
    expected = expected.filter(highest);
  }
  const read = output.standard_price;

  // 1.5.0: a read price that fits a unit price with its point put back ("€778per ka"
  // as €7.78) is confirmed. Never used to change or rebuild a price.
  if (read !== null && !expected.some((e) => fitsExpected(read, e))) {
    const texts = pieces.map((p) => p.text);
    const guessed = pointGuessedPricesFromText(texts).filter((e) => club === null || !fitsExpected(club, e));
    if (guessed.some((e) => fitsExpected(read, e))) return { source: 'read', check: 'confirmed' };
  }

  if (expected.length === 0) return { source: read === null ? null : 'read', check: 'no_unit_price' };

  const agrees = (price: number) => expected.some((e) => fitsExpected(price, e));
  if (read !== null) {
    if (agrees(read)) return { source: 'read', check: 'confirmed' };
    const notThese = [club, output.deal_price, output.deposit_price];
    const other = otherPrices.find((v) => v !== read && !notThese.includes(v) && agrees(v));
    if (other !== undefined) {
      output.standard_price = other;
      return { source: 'read', check: 'confirmed' };
    }
    // An extra digit read into the price: "€59.99" for €5.99
    const shorter = withOneDigitLess(read).find(agrees);
    if (shorter !== undefined) {
      output.standard_price = shorter;
      return { source: 'read', check: 'confirmed' };
    }
    // The euros misread but the cents caught: "€1:1" and ".10" for €1.10
    const rebuilt = rebuildWithCents(expected, pieces);
    if (rebuilt !== null) {
      output.standard_price = rebuilt;
      return { source: 'rebuilt_with_cents', check: 'confirmed' };
    }
    return { source: 'read', check: 'mismatch' };
  }

  // Rebuild: first with the cents the OCR caught
  const rebuilt = rebuildWithCents(expected, pieces);
  if (rebuilt !== null) {
    output.standard_price = rebuilt;
    return { source: 'rebuilt_with_cents', check: 'confirmed' };
  }
  // Then from the unit price alone, when the unit prices agree on one price
  const prices = expected.map((e) => e.priceEur);
  if (Math.max(...prices) - Math.min(...prices) <= 0.02) {
    output.standard_price = pyRound(prices[0], 2);
    return { source: 'rebuilt', check: 'not_checked' };
  }
  return { source: null, check: 'mismatch' };
}

// A unit price x pack size, with cents the OCR caught on their own (".30"), when they fit
function rebuildWithCents(expected: ExpectedPrice[], pieces: Piece[]): number | null {
  const cents = pieces.map((p) => CENTS_FRAGMENT.exec(p.text.trim())).filter((m) => m !== null).map((m) => Number(m[1]));
  for (const e of expected) {
    for (const c of cents) {
      const euros = Math.floor(e.priceEur);
      const fits = [euros, euros - 1, euros + 1].map((x) => x + c / 100).filter((v) => v > 0 && fitsExpected(v, e));
      if (fits.length > 0) return pyRound(fits[0], 2);
    }
  }
  return null;
}

// 59.99 → 9.99, 5.99, 5.99, 59.9 … (each digit left out once), as prices
function withOneDigitLess(price: number): number[] {
  const digits = price.toFixed(2).replace('.', '');
  const out: number[] = [];
  for (let i = 0; i < digits.length; i++) {
    const d = digits.slice(0, i) + digits.slice(i + 1);
    if (d.length >= 3) out.push(Number(d) / 100);
  }
  return out;
}
