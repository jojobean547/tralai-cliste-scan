// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Names the shopper confirmed before, and their photos, kept on the phone
// (tralai.names.v1). The rules are in lib/nameMemory.ts.
// One copy for the whole app: the Scan screen remembers names, and photos filled in
// the background (hooks/usePhotoFill.ts) are added to them.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect } from 'react';
import {
  readSavedNames, recallName, rememberName, rememberPhoto, type NameLookup, type NameMemory,
} from '../lib/nameMemory';

const STORAGE_KEY = 'tralai.names.v1';

let memory: NameMemory = {};
let loaded = false;
let unsaved = false; // changed before the saved names were read
let loading: Promise<void> | null = null;

function load() {
  loading ??= AsyncStorage.getItem(STORAGE_KEY)
    .then((raw) => {
      // Anything remembered while loading is kept as well
      memory = { ...readSavedNames(raw), ...memory };
    })
    .catch(() => {})
    .finally(() => {
      loaded = true;
      if (unsaved) save();
    });
  return loading;
}

// Remembering must never get in the way: any problem is ignored
function save() {
  if (!loaded) {
    unsaved = true;
    return;
  }
  AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(memory)).catch(() => {});
}

export const nameMemory = {
  recall: (q: NameLookup) => recallName(memory, q),
  remember: (q: NameLookup & { name: string; imageUrl?: string | null }) => {
    memory = rememberName(memory, q, new Date());
    save();
  },
  rememberPhoto: (q: NameLookup & { imageUrl: string }) => {
    memory = rememberPhoto(memory, q);
    save();
  },
};

export function useNameMemory() {
  // Read once, the first time any screen needs it
  useEffect(() => { load(); }, []);
  return nameMemory;
}
