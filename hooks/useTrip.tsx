// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// The store you're in, shared by the Scan and Basket screens and remembered on
// the phone between visits. Changing it from either screen changes it on both.
// hooks/useStoreSwitch.ts decides what happens to the basket when it changes.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';

// Same key and format as before ({ store }), so the saved store carries over
const STORAGE_KEY = 'tralai.trip.v1';

type TripContextType = {
  store: string | null;   // null until the shopper picks one
  loaded: boolean;        // false for a moment while the saved store is read
  setStore: (store: string) => void;
};

const TripContext = createContext<TripContextType | null>(null);

export function TripProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        const saved = raw ? JSON.parse(raw) : null;
        if (saved && typeof saved.store === 'string') setStore(saved.store);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  // Save after every change, but not before loading, or the empty start would wipe it
  useEffect(() => {
    if (loaded) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ store })).catch(() => {});
  }, [store, loaded]);

  const value = useMemo<TripContextType>(() => ({ store, loaded, setStore }), [store, loaded]);
  return <TripContext.Provider value={value}>{children}</TripContext.Provider>;
}

export function useTrip() {
  const context = useContext(TripContext);
  if (!context) throw new Error('useTrip must be used inside a TripProvider');
  return context;
}
