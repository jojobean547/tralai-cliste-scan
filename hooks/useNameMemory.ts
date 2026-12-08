// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Names the shopper confirmed before, kept on the phone (tralai.names.v1).
// The rules are in lib/nameMemory.ts. hooks/useScanScreen.ts uses this.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef } from 'react';
import { readSavedNames, recallName, rememberName, type NameLookup, type NameMemory } from '../lib/nameMemory';

const STORAGE_KEY = 'tralai.names.v1';

export function useNameMemory() {
  // A ref, not state: nothing on screen changes when a name is remembered
  const memory = useRef<NameMemory>({});
  const loaded = useRef(false);
  const unsaved = useRef(false); // remembered before the saved names were read

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        // Anything remembered while loading is kept as well
        memory.current = { ...readSavedNames(raw), ...memory.current };
      })
      .catch(() => {})
      .finally(() => {
        loaded.current = true;
        if (unsaved.current) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(memory.current)).catch(() => {});
      });
  }, []);

  const recall = useCallback((q: NameLookup) => recallName(memory.current, q), []);

  // Remembering must never get in the way of adding to the basket
  const remember = useCallback((q: NameLookup & { name: string }) => {
    memory.current = rememberName(memory.current, q, new Date());
    if (loaded.current) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(memory.current)).catch(() => {});
    else unsaved.current = true;
  }, []);

  return { recall, remember };
}
