// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// Changing store, from the Scan or the Basket screen. One basket is one store:
// the basket's items are either moved to the new store (they were scanned there,
// the store just wasn't switched first) or saved as a finished shop first.
// Moving also corrects the store on the test scans behind those items.
// The rules are in lib/storeSwitch.ts.

import { useCallback } from 'react';
import { basketStores, planSwitch } from '../lib/storeSwitch';
import { useBasket } from './useBasket';
import { useFinishShop } from './useHistory';
import { moveScans } from './useScanLog';
import { useTrip } from './useTrip';

export function useStoreSwitch() {
  const { store, setStore } = useTrip();
  const { items, moveAllTo } = useBasket();
  const shop = useFinishShop();
  const { finish } = shop;

  // Every line goes to the new store, and so do the test scans saved from them
  const moveTo = useCallback((to: string) => {
    moveScans(items.filter((i) => i.store_name !== to).map((i) => i.id), to);
    moveAllTo(to);
    setStore(to);
  }, [items, moveAllTo, setStore]);

  // Saves the basket to History as it is, empties it, then starts the new store
  const finishAndSwitchTo = useCallback((to: string) => {
    finish();
    setStore(to);
  }, [finish, setStore]);

  return {
    store,
    basketStores: basketStores(items),
    plan: (to: string) => planSwitch(items, store, to),
    switchTo: setStore,       // only when the plan says nothing needs moving
    moveTo,
    finishAndSwitchTo,
  };
}
