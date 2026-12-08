// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Looking up a barcode: checks the phone's own cache first, then asks
// Open Food Facts, and remembers what it found (saved under tralai.products.v1).
// With no signal, a product looked up before still works, even if it's old.
// A shop's own in-store code (see lib/barcode.ts) is looked up too, but the answer
// comes back as 'suggested' rather than 'found': the same number can be a
// different product elsewhere, so the shopper confirms it first.
// hooks/useScanScreen.ts uses this; the confirm card never calls it directly.
// lookUpProduct() is the same look-up without anything on screen, for photos filled
// in the background (hooks/usePhotoFill.ts). Both share one cache, and a barcode
// already being looked up isn't asked for twice.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useRef, useState } from 'react';
import { barcodeKind, isValidBarcode, normaliseBarcode } from '../lib/barcode';
import { addToCache, isFresh, readCache, type LookupProduct, type ProductCache } from '../lib/openFoodFacts';
import type { LookupStatus } from '../lib/productLookup';
import { fetchProduct } from '../services/productService';

const STORAGE_KEY = 'tralai.products.v1';

// ─── The look-up itself, shared ───

let cache: ProductCache | null = null; // read from the phone once
const inFlight = new Map<string, Promise<LookupAnswer>>();

async function loadCache(): Promise<ProductCache> {
  if (cache) return cache;
  try {
    cache = readCache(await AsyncStorage.getItem(STORAGE_KEY));
  } catch {
    cache = {};
  }
  return cache;
}

async function remember(p: LookupProduct) {
  cache = addToCache(await loadCache(), p);
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(cache)).catch(() => {});
}

export type LookupAnswer = { kind: 'found'; product: LookupProduct } | { kind: 'notFound' } | { kind: 'unavailable' };

// The cache first, then the four open databases. barcode: already checked and normalised.
export function lookUpProduct(barcode: string): Promise<LookupAnswer> {
  const running = inFlight.get(barcode);
  if (running) return running;
  const job = (async (): Promise<LookupAnswer> => {
    const cached = (await loadCache())[barcode] ?? null;
    if (cached && isFresh(cached, new Date())) return { kind: 'found', product: cached };
    const result = await fetchProduct(barcode);
    if (result.kind === 'found') {
      remember(result.product);
      return { kind: 'found', product: result.product };
    }
    if (result.kind === 'unavailable' && cached) return { kind: 'found', product: cached }; // old, but better than nothing
    return { kind: result.kind };
  })().finally(() => inFlight.delete(barcode));
  inFlight.set(barcode, job);
  return job;
}

// ─── The look-up on the confirm card ───

export function useProductLookup() {
  const [status, setStatus] = useState<LookupStatus>('idle');
  const [product, setProduct] = useState<LookupProduct | null>(null);

  const busy = useRef(false);                     // one look-up at a time
  const ticket = useRef(0);                       // ignores an answer that arrives after reset

  // Returns the product when found, otherwise null (the status says why)
  const lookUp = useCallback(async (barcodeText: string): Promise<LookupProduct | null> => {
    if (busy.current) return null;
    const digits = barcodeText.replace(/\D/g, '');
    if (!isValidBarcode(digits)) {
      setProduct(null);
      setStatus('invalid');
      return null;
    }
    const barcode = normaliseBarcode(digits);
    const foundAs: LookupStatus = barcodeKind(barcode) === 'storeCode' ? 'suggested' : 'found';

    busy.current = true;
    const mine = ++ticket.current;
    setProduct(null);
    setStatus('loading');

    const finish = (s: LookupStatus, p: LookupProduct | null) => {
      if (mine !== ticket.current) return null; // reset while waiting
      setProduct(p);
      setStatus(s);
      return p;
    };

    try {
      const answer = await lookUpProduct(barcode);
      return answer.kind === 'found' ? finish(foundAs, answer.product) : finish(answer.kind, null);
    } finally {
      if (mine === ticket.current) busy.current = false;
    }
  }, []);

  // The shopper confirmed a suggested product: from now on it counts as found
  const accept = useCallback(() => {
    setStatus((s) => (s === 'suggested' ? 'found' : s));
  }, []);

  const reset = useCallback(() => {
    ticket.current++;
    busy.current = false;
    setProduct(null);
    setStatus('idle');
  }, []);

  return { status, product, lookUp, accept, reset };
}
