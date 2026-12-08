// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// From what was read on a shelf label to a filled-in confirm card:
// parser → confirm draft → card, plus the product barcode if one is printed.
// Plain functions, tested on the computer:
//   npx tsx scripts/checkLabelScan.ts
// hooks/useLabelScanner.ts takes the photo and runs ML Kit.

import { formFromDraft, type ConfirmForm } from './confirmForm';
import type { ScanStates } from './confirmView';
import type { OcrPiece } from './labelParser/extractFromOcr';
import { findBarcodes } from './labelParser/findBarcode';
import { labelName } from './labelParser/labelName';
import { parseLabel, PARSER_VERSION, type PhotoFrame } from './labelParser/parseLabel';
import { toConfirmDraft } from './labelParser/toConfirmDraft';
import { dealValue, type Values } from './scanLog';

export type LabelScan = {
  form: ConfirmForm;
  notes: string[];          // shown on the confirm card
  barcode: string | null;   // the product barcode printed on the label, if any
  readName: string;         // the product name read from the label ('' if none), already on the card
  state: ScanStates;        // what was read cleanly, and what needs checking (lib/confirmView.ts)
  readText: string;         // everything that was read, one piece per line, for checking
  parserVersion: string;
  pieces: OcrPiece[];       // what was read, kept for the saved scan (lib/scanLog.ts)
  read: Values;             // what the parser filled in, before the shopper checked it
  frame: PhotoFrame | null; // the photo's size, saved with the scan
};

export const NAME_FROM_LABEL = 'Name read from the label. Please check.';
export const NAME_FROM_MEMORY = 'Name you used last time for this product.';

// frame: the photo's width and height, so the price in the camera frame wins (parser 1.3.0)
export function scanToForm(pieces: OcrPiece[], store: string, frame?: PhotoFrame): LabelScan {
  const parsed = parseLabel(pieces, store, frame);
  const draft = toConfirmDraft(parsed, store);
  const barcode = findBarcodes(pieces)[0] ?? null;
  draft.barcode = barcode;
  // The name from the same label as the price (1.6.0)
  const readName = labelName(pieces, parsed.price_box, store);
  draft.product_name = readName;

  const notes =
    pieces.length === 0
      ? ["Couldn't read any text. Try again closer to the label, with good light, or type the price in."]
      : readName ? [NAME_FROM_LABEL, ...draft.notes] : draft.notes;
  return {
    form: formFromDraft(draft),
    notes,
    barcode,
    readName,
    state: draft.state,
    readText: pieces.map((p) => p[1]).join('\n'),
    parserVersion: PARSER_VERSION,
    pieces,
    read: { price: draft.price, club_card_price: draft.club_card_price, deal: dealValue(draft.deal) },
    frame: frame ?? null,
  };
}
