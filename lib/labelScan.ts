// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// From what was read on a shelf label to a filled-in confirm card:
// parser → confirm draft → card, plus the product barcode if one is printed.
// The barcode (Dec 2026): the stripes first, read from the same photo by the phone's
// barcode reader (more reliable: the numbers under them are tiny and often misread,
// and the stripes carry a check digit), then the printed digits as a fallback.
// Plain functions, tested on the computer:
//   npx tsx scripts/checkLabelScan.ts
// hooks/useLabelScanner.ts takes the photo and runs ML Kit.

import { formFromDraft, type ConfirmForm } from './confirmForm';
import type { ScanStates } from './confirmView';
import type { OcrPiece } from './labelParser/extractFromOcr';
import { barcodeFromScan } from './barcode';
import { findBarcodes } from './labelParser/findBarcode';
import { labelName } from './labelParser/labelName';
import { parseLabel, PARSER_VERSION, type PhotoFrame, type PriceBox } from './labelParser/parseLabel';
import { toConfirmDraft } from './labelParser/toConfirmDraft';
import { applyReread, type Reread } from './priceReread';
import { dealValue, type Values } from './scanLog';

export type LabelScan = {
  form: ConfirmForm;
  notes: string[];          // shown on the confirm card
  barcode: string | null;   // the product barcode printed on the label, if any
  readName: string;         // the product name read from the label ('' if none), already on the card
  barcodeRead: BarcodeRead; // what each way of reading the barcode found, saved for testing
  reread: Reread | null;    // the big price read a second time (lib/priceReread.ts), if it was
  state: ScanStates;        // what was read cleanly, and what needs checking (lib/confirmView.ts)
  readText: string;         // everything that was read, one piece per line, for checking
  parserVersion: string;
  pieces: OcrPiece[];       // what was read, kept for the saved scan (lib/scanLog.ts)
  read: Values;             // what the parser filled in, before the shopper checked it
  frame: PhotoFrame | null; // the photo's size, saved with the scan
};

// A barcode the phone found in the stripes on the photo, and where (photo pixels)
export type StripeBarcode = { data: string; box: { x: number; y: number; width: number; height: number } | null };
export type BarcodeRead = { stripes: string[]; digits: string | null; used: 'stripes' | 'digits' | null };

// The stripes' barcode to use: a valid product barcode, the one nearest the price
// when the photo caught more than one label
export function chooseStripeBarcode(stripes: StripeBarcode[], price: PriceBox | null): string | null {
  const valid = stripes
    .map((s) => ({ code: barcodeFromScan(s.data), box: s.box }))
    .filter((s): s is { code: string; box: StripeBarcode['box'] } => s.code !== null);
  if (valid.length <= 1 || !price) return valid[0]?.code ?? null;
  const px = (price.x0 + price.x1) / 2;
  const py = (price.y0 + price.y1) / 2;
  const far = (b: StripeBarcode['box']) => (b ? Math.hypot(b.x + b.width / 2 - px, b.y + b.height / 2 - py) : Infinity);
  return valid.reduce((best, s) => (far(s.box) < far(best.box) ? s : best)).code;
}

export const NAME_FROM_LABEL = 'Name read from the label. Please check.';
export const NAME_FROM_MEMORY = 'Name you used last time for this product.';

// frame: the photo's width and height, so the price in the camera frame wins (parser 1.3.0)
export const PRICE_REREAD = 'The big price was read a second time from the photo. Please check it.';

// stripes: barcodes the phone's barcode reader found on the same photo
// reread: the big price area read a second time (only fills a missing price)
export function scanToForm(
  firstPieces: OcrPiece[], store: string, frame?: PhotoFrame, stripes: StripeBarcode[] = [], reread: Reread | null = null,
): LabelScan {
  const { pieces, filled } = applyReread(firstPieces, store, frame, reread);
  const parsed = parseLabel(pieces, store, frame);
  const draft = toConfirmDraft(parsed, store);
  const fromStripes = chooseStripeBarcode(stripes, parsed.price_box);
  const fromDigits = findBarcodes(pieces)[0] ?? null;
  const barcode = fromStripes ?? fromDigits;
  draft.barcode = barcode;
  const barcodeRead: BarcodeRead = {
    stripes: stripes.map((s) => s.data),
    digits: fromDigits,
    used: fromStripes ? 'stripes' : fromDigits ? 'digits' : null,
  };
  // The name from the same label as the price (1.6.0)
  const readName = labelName(pieces, parsed.price_box, store);
  draft.product_name = readName;

  // A price only the second reading found is never taken as read: the card asks
  if (filled) {
    draft.state.price = 'check';
    draft.notes = [PRICE_REREAD, ...draft.notes.filter((n) => !/couldn't read the shelf price/i.test(n))];
  }

  const notes =
    pieces.length === 0
      ? ["Couldn't read any text. Try again closer to the label, with good light, or type the price in."]
      : readName ? [NAME_FROM_LABEL, ...draft.notes] : draft.notes;
  return {
    form: formFromDraft(draft),
    notes,
    barcode,
    readName,
    barcodeRead,
    reread,
    state: draft.state,
    readText: pieces.map((p) => p[1]).join('\n'),
    parserVersion: PARSER_VERSION,
    pieces,
    read: { price: draft.price, club_card_price: draft.club_card_price, deal: dealValue(draft.deal) },
    frame: frame ?? null,
  };
}
