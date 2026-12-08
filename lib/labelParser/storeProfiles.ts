// What is different about each chain's shelf labels.
// The shared rules in parseLabel.ts handle everything else.
//
// Add a setting here only when it reflects how a chain designs its labels,
// confirmed on the shelf, not to fix a single photo.

export type StoreProfile = {
  // Dunnes: sale labels show "ONLY €4", with the old price struck through
  // above "SAVE 89c". The price you pay = old price − saving.
  saveArithmetic: boolean;

  // Tesco: Clubcard deals read "Any 2 … for €5" in the right-hand panel.
  anyNForDeal: boolean;

  // Tesco: cents printed as a separate small number, "€8" + "35" = €8.35.
  superscriptCents: boolean;

  // Centra: the price for one item has "Each" printed right under it; a multibuy
  // total ("3 For" … "€10.00") sits beside it (1.4.0).
  eachMarksPrice: boolean;

  // Dunnes: a big "€525" is €5.25 with the point missed. Dunnes doesn't sell anything
  // at a three-figure price; Tesco does (an €118 toothbrush), so this is Dunnes only (1.4.0).
  bigEuroPointMissed: boolean;

  // Lidl: "Without Lidl Plus" sits beside the shelf price, and the Lidl Plus price is
  // printed under "With Lidl Plus" (and its "-25 %"), never above it. The shelf price
  // can be nearer to "With Lidl Plus" than the Lidl Plus price is, so the nearest
  // price isn't safe here (1.5.0).
  clubPriceBelowKeyword: boolean;
};

const SHARED_RULES_ONLY: StoreProfile = {
  saveArithmetic: false,
  anyNForDeal: false,
  superscriptCents: false,
  eachMarksPrice: false,
  bigEuroPointMissed: false,
  clubPriceBelowKeyword: false,
};

const PROFILES: Record<string, StoreProfile> = {
  dunnes: { ...SHARED_RULES_ONLY, saveArithmetic: true, bigEuroPointMissed: true },
  tesco: { ...SHARED_RULES_ONLY, anyNForDeal: true, superscriptCents: true },
  centra: { ...SHARED_RULES_ONLY, eachMarksPrice: true },
  lidl: { ...SHARED_RULES_ONLY, clubPriceBelowKeyword: true },
};

// Accepts "Dunnes", "Dunnes Stores", "TESCO" and so on.
// Stores without a profile yet (Aldi, SuperValu, Spar) use the shared rules.
export function profileFor(store: string): StoreProfile {
  const key = store.trim().toLowerCase().split(/\s+/)[0];
  return PROFILES[key] ?? SHARED_RULES_ONLY;
}
