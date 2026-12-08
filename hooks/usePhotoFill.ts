// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Product photos filled in the background, with nothing for the shopper to tap.
//   - An item added before its photo arrived: the look-up carries on, and the photo
//     goes onto its basket line when it comes (fillLine, from the Scan screen).
//   - No signal at the time: basket lines with a barcode but no photo get another
//     try when the Basket opens (fillMissing), once per line each time the app runs.
// A photo found is also kept with the name remembered for that barcode or label
// (hooks/useNameMemory.ts), so it comes back next time even without a barcode.
// A shop's own code is never filled in this way: the same number can be a
// different product elsewhere, so it needs the shopper's "Use this" on the card.

import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { barcodeKind, isValidBarcode, normaliseBarcode } from '../lib/barcode';
import type { BasketItem } from '../types';
import { useBasket } from './useBasket';
import { nameMemory } from './useNameMemory';
import { lookUpProduct } from './useProductLookup';

const tried = new Set<string>(); // basket lines already tried while the app runs

// The barcode to look up for a line, or null when it can't be filled in the background
function barcodeToFill(item: BasketItem): string | null {
  if (item.image_url || !item.barcode) return null;
  const digits = item.barcode.replace(/\D/g, '');
  if (!isValidBarcode(digits)) return null;
  const code = normaliseBarcode(digits);
  return barcodeKind(code) === 'storeCode' ? null : code;
}

export function usePhotoFill() {
  const { items, updateItem } = useBasket();

  // readName: the name as the label reader read it, so the photo is also kept with
  // a name remembered by label
  const fillLine = useCallback(async (item: BasketItem, readName = '') => {
    const code = barcodeToFill(item);
    if (!code) return;
    tried.add(item.id);
    try {
      const answer = await lookUpProduct(code);
      const url = answer.kind === 'found' ? answer.product.image_url : null;
      if (!url) return;
      updateItem(item.id, { image_url: url }); // a line removed meanwhile is simply not found
      nameMemory.rememberPhoto({ barcode: code, store: item.store_name, readName, imageUrl: url });
    } catch {
      // no photo this time
    }
  }, [updateItem]);

  // One at a time, so the databases aren't asked for many products at once
  const fillMissing = useCallback(async () => {
    for (const item of items) {
      if (tried.has(item.id) || !barcodeToFill(item)) continue;
      await fillLine(item);
    }
  }, [items, fillLine]);

  return { fillLine, fillMissing };
}

// For the Basket screen: each time it opens, lines still without a photo get a try
export function useFillMissingPhotos() {
  const { fillMissing } = usePhotoFill();
  useFocusEffect(useCallback(() => { fillMissing(); }, [fillMissing]));
}
