// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Names the shopper has confirmed before, so a name is only fixed once.
// When an item is added to the basket, its name is remembered two ways:
//   by barcode   the product's barcode, printed on the label or scanned
//                (a shop's own code only counts in that shop)
//   by label     the store + the name as the label reader read it, for labels
//                without a barcode: "Gnale Fresh Milk Plastic 2l" in SuperValu
//                comes back as "Golden Vale Fresh Milk 2l" next time
// Looking a name up: by barcode first, then by label.
// The product photo is kept with the name (Dec 2026), so a product bought before
// gets its photo back even from a label without a barcode.
// Plain functions, tested on the computer:  npx tsx scripts/checkNameMemory.ts
// hooks/useNameMemory.ts keeps the memory on the phone.

import { barcodeKind } from './barcode';

export type NameMemory = Record<string, { name: string; at: string; imageUrl?: string }>;

// Keeps the memory from growing without end: the most recently used are kept
export const NAME_MEMORY_MAX = 2000;

const digits = (s: string) => s.replace(/\D/g, '');
const squash = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
const storeKey = (store: string) => squash(store.split(/\s+/)[0] ?? store); // "Dunnes Stores" → "dunnes"

function barcodeKey(barcode: string | null, store: string): string | null {
  const code = barcode ? digits(barcode) : '';
  if (code.length < 8) return null;
  // A shop's own code can be a different product in another shop
  return barcodeKind(code) === 'storeCode' ? `barcode:${storeKey(store)}:${code}` : `barcode:${code}`;
}

function labelKey(store: string, readName: string): string | null {
  const read = squash(readName);
  return read.length >= 3 ? `label:${storeKey(store)}:${read}` : null;
}

export type NameLookup = { barcode: string | null; store: string; readName: string };

export type Recalled = { name: string; by: 'barcode' | 'label'; imageUrl: string | null };

// The name confirmed before (and its photo), and how it was found; null when there isn't one
export function recallName(memory: NameMemory, q: NameLookup): Recalled | null {
  const b = barcodeKey(q.barcode, q.store);
  if (b && memory[b]) return { name: memory[b].name, by: 'barcode', imageUrl: memory[b].imageUrl ?? null };
  const l = labelKey(q.store, q.readName);
  if (l && memory[l]) return { name: memory[l].name, by: 'label', imageUrl: memory[l].imageUrl ?? null };
  return null;
}

// Remembers the name the shopper added, and its photo if there is one (a photo
// remembered before is kept when this time there's none). An empty name isn't remembered.
export function rememberName(
  memory: NameMemory, q: NameLookup & { name: string; imageUrl?: string | null }, now: Date, max = NAME_MEMORY_MAX,
): NameMemory {
  const name = q.name.trim();
  if (!name) return memory;
  const at = now.toISOString();
  const next = { ...memory };
  for (const key of [barcodeKey(q.barcode, q.store), labelKey(q.store, q.readName)]) {
    if (!key) continue;
    const imageUrl = q.imageUrl ?? next[key]?.imageUrl;
    next[key] = imageUrl ? { name, at, imageUrl } : { name, at };
  }
  const keys = Object.keys(next);
  if (keys.length <= max) return next;
  keys.sort((a, b) => next[b].at.localeCompare(next[a].at));
  return Object.fromEntries(keys.slice(0, max).map((k) => [k, next[k]]));
}

// A photo found after the item was added (in the background): kept with the names
// already remembered for that barcode or label. Nothing new is remembered.
export function rememberPhoto(memory: NameMemory, q: NameLookup & { imageUrl: string }): NameMemory {
  const next = { ...memory };
  for (const key of [barcodeKey(q.barcode, q.store), labelKey(q.store, q.readName)]) {
    if (key && next[key]) next[key] = { ...next[key], imageUrl: q.imageUrl };
  }
  return next;
}

// Reads the memory saved on the phone. Anything damaged is skipped.
export function readSavedNames(raw: string | null): NameMemory {
  if (!raw) return {};
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return {};
    const out: NameMemory = {};
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      const e = v as { name?: unknown; at?: unknown; imageUrl?: unknown };
      if (typeof e?.name !== 'string' || !e.name.trim() || typeof e.at !== 'string') continue;
      out[k] = typeof e.imageUrl === 'string' && e.imageUrl ? { name: e.name, at: e.at, imageUrl: e.imageUrl } : { name: e.name, at: e.at };
    }
    return out;
  } catch {
    return {};
  }
}
