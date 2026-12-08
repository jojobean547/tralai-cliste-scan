// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Scores the product name read from the label (lib/labelParser/labelName.ts).
//
//   npx tsx scripts/scoreNames.ts              the 206 development labels, against
//                                              brand + item name + size in ground_truth.csv
//   npx tsx scripts/scoreNames.ts --misses     also list every label that isn't good
//   npx tsx scripts/scoreNames.ts <folder>     a test-mode export (scans.json), against the
//                                              names the shopper added; only scans with a
//                                              name count. The shopper's names are often short
//                                              ("Strawberries" for "Flynn's Strawberries 400g"),
//                                              so here a name is good when it has at least
//                                              8 in 10 of the shopper's words; extra brand and
//                                              size words aren't counted against it.
//
// A name is "good" when it's one you'd keep or only lightly edit: at least 8 in 10
// of its words are right (fuzzy, so "HATURE'S" counts as "Nature's") and it has at
// least 8 in 10 of the words it should have. The brand only counts when it's
// printed on the label: the reader can't know a brand that isn't there.
// Pass mark agreed with Jolyn: 8 labels in 10 good, per store.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixReadings, mlKitToOcr, type MlText } from '../lib/labelParser/fromMlKit';
import { labelName } from '../lib/labelParser/labelName';
import type { OcrPiece } from '../lib/labelParser/extractFromOcr';
import { parseLabel } from '../lib/labelParser/parseLabel';
import { OLD_SCAN_FRAME, readRecord } from '../lib/scanLog';
import { readCsv } from './csv';

const DATA = join(__dirname, '..', 'parser-data');
const OUT = join(__dirname, 'output');
const PASS = 0.8;

// ─── Comparing words ───

const UNITS: [RegExp, string][] = [
  [/(\d)\s*(?:grms?|gms?|grams?)\b/gi, '$1g'], [/(\d)\s*kgms?\b/gi, '$1kg'], [/(\d)\s*mls?\b/gi, '$1ml'],
  [/(\d)\s*(?:ltrs?|litres?)\b/gi, '$1l'], [/(\d)\s*(g|kg|ml|l|cl)\b/gi, '$1$2'], [/(\d)\s*x\s*(\d)/gi, '$1x$2'],
];
const tokens = (s: string): string[] =>
  UNITS.reduce((t, [re, to]) => t.replace(re, to), s)
    .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/[\s/&,+.-]+/).map((w) => w.replace(/[^a-z0-9%]/g, '')).filter(Boolean);

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const close = (a: string, b: string) =>
  a === b || (Math.min(a.length, b.length) >= 4 && editDistance(a, b) <= (Math.min(a.length, b.length) >= 8 ? 2 : 1));

// How many words of `got` match a word of `want`, each used once
function matched(got: string[], want: string[]): number {
  const left = [...want];
  let n = 0;
  for (const g of got) {
    const i = left.findIndex((w) => close(g, w));
    if (i >= 0) { n++; left.splice(i, 1); }
  }
  return n;
}

type Score = { precision: number; recall: number; good: boolean };
function score(got: string, want: string): Score {
  const g = tokens(got);
  const w = tokens(want);
  if (w.length === 0) return { precision: 1, recall: 1, good: true };
  const m = matched(g, w);
  const precision = g.length === 0 ? 0 : m / g.length;
  const recall = m / w.length;
  return { precision, recall, good: precision >= PASS && recall >= PASS };
}

// The right answer: brand (only the words printed on the label) + item + size
function expected(row: Record<string, string>, labelText: string): string {
  const onLabel = tokens(labelText);
  const brand = tokens(row.brand).filter((b) => onLabel.some((t) => close(b, t)));
  return [...brand, row.item_name, row.weight_volume].join(' ');
}

// ─── The labels ───

type Case = { id: string; store: string; got: string; want: string; s: Score };

function developmentSet(): Case[] {
  const photos: Record<string, { mlkit: MlText } | { error: string }> =
    JSON.parse(readFileSync(join(DATA, 'mlkit_ocr.json'), 'utf-8')).photos;
  const cases: Case[] = [];
  for (const row of readCsv(join(DATA, 'ground_truth.csv'))) {
    if (row.image_filename === 'Lidl_026.jpg') continue; // weighed, left out of the app
    const p = photos[row.image_filename];
    if (!p || 'error' in p) continue;
    const pieces = fixReadings(mlKitToOcr(p.mlkit));
    const got = labelName(pieces, parseLabel(pieces, row.store).price_box, row.store);
    const want = expected(row, pieces.map((x) => x[1]).join(' '));
    cases.push({ id: row.image_filename, store: row.store, got, want, s: score(got, want) });
  }
  return cases;
}

function scanFolder(folder: string): Case[] {
  const raw = JSON.parse(readFileSync(join(folder, 'scans.json'), 'utf-8')) as unknown[];
  const cases: Case[] = [];
  for (const r of raw) {
    const rec = readRecord(JSON.stringify(r));
    if (!rec || !rec.product_name.trim()) continue;
    const pieces = fixReadings(rec.ocr as OcrPiece[]);
    const got = labelName(pieces, parseLabel(pieces, rec.store, rec.frame ?? OLD_SCAN_FRAME).price_box, rec.store);
    const s = score(got, rec.product_name);
    cases.push({ id: rec.id, store: rec.store, got, want: rec.product_name, s: { ...s, good: s.recall >= PASS } });
  }
  return cases;
}

// ─── Report ───

const args = process.argv.slice(2);
const showMisses = args.includes('--misses');
const folder = args.find((a) => !a.startsWith('--'));
const cases = folder ? scanFolder(folder) : developmentSet();
const pct = (n: number, d: number) => (d === 0 ? '-' : `${Math.round((n / d) * 100)}%`);

console.log(folder
  ? `Names on the scans in ${folder}\n(only scans with a name; good = has 8 in 10 of the shopper's words)`
  : 'Names on the development labels');
console.log(`\n  Store        Labels  Good           Pass (8 in 10)`);
const stores = [...new Set(cases.map((c) => c.store))].sort();
for (const store of [...stores, 'All']) {
  const mine = store === 'All' ? cases : cases.filter((c) => c.store === store);
  const good = mine.filter((c) => c.s.good).length;
  const pass = mine.length > 0 && good / mine.length >= PASS;
  console.log(`  ${store.padEnd(12)} ${String(mine.length).padStart(6)}  ${`${good} (${pct(good, mine.length)})`.padEnd(14)} ${pass ? '✔' : '✘'}`);
}

if (showMisses) {
  console.log('\nNot good (got → wanted):');
  for (const c of cases.filter((x) => !x.s.good)) {
    console.log(`  ${c.id.padEnd(20)} ${c.got || '(nothing)'}  →  ${c.want}   [${pct(c.s.precision * 100, 100)} right, ${pct(c.s.recall * 100, 100)} found]`);
  }
}

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });
const csv = ['label,store,good,got,wanted', ...cases.map((c) => `${c.id},${c.store},${c.s.good},"${c.got.replace(/"/g, "'")}","${c.want.replace(/"/g, "'")}"`)];
writeFileSync(join(OUT, folder ? 'names_scans.csv' : 'names_dev.csv'), csv.join('\n'));
