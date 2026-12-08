// Everything the Scan screen does: which step you're on, and the confirm card
// while it's being filled in. The store you're in is shared with the Basket
// screen (hooks/useTrip.tsx); what changing it does is in hooks/useStoreSwitch.ts.
// The rules themselves live in lib/confirmForm.ts. Barcode look-ups come from
// hooks/useProductLookup.ts; what they fill in is in lib/productLookup.ts.
// A photographed price label is read by hooks/useLabelScanner.ts; when it's added
// to the basket, the scan is saved for testing (hooks/useScanLog.ts).
// The name: a name the shopper confirmed before (hooks/useNameMemory.ts) wins,
// otherwise the name read from the label. Open Food Facts only brings the photo.

import { useCallback, useMemo, useRef, useState } from 'react';
import { clubCardFor } from '../constants/stores';
import { newLineId } from '../lib/basket';
import { euro } from '../lib/basketDisplay';
import {
  checkForm, chooseDeal as chooseDealRule, emptyForm, formToBasketItem,
  type ConfirmForm, type DealChoice, type FormErrors,
} from '../lib/confirmForm';
import { barcodeKind } from '../lib/barcode';
import type { LabelScan } from '../lib/labelScan';
import type { LookupProduct } from '../lib/openFoodFacts';
import { dealValue, newScanId, SCAN_RECORD_VERSION } from '../lib/scanLog';
import { cardSummary, planCard, planFromErrors, type CardField, type CardPlan } from '../lib/confirmView';
import { NAME_FROM_LABEL, NAME_FROM_MEMORY } from '../lib/labelScan';
import { findLastPrice, lastPriceText } from '../lib/lastPrice';
import { applyProduct, lookupMessage, lookupTone, nameForCard } from '../lib/productLookup';
import { useBarcodeScanner } from './useBarcodeScanner';
import { useBasket } from './useBasket';
import { useHistory } from './useHistory';
import { useLabelScanner } from './useLabelScanner';
import { useNameMemory } from './useNameMemory';
import { usePhotoFill } from './usePhotoFill';
import { useProductLookup } from './useProductLookup';
import { saveScan } from './useScanLog';
import { useTrip } from './useTrip';

// pickStore → ready → confirm → (Add) → ready …
// Tapping the store at the top goes back to pickStore; a confirm card being
// filled in stays as it is and comes back once the store is picked.
export type ScanStep = 'pickStore' | 'ready' | 'confirm';

export function useScanScreen() {
  const { addItem, itemCount, total, items: basketItems } = useBasket();
  const { shops } = useHistory();

  const { store, loaded, setStore } = useTrip();
  const [picking, setPicking] = useState(false); // choosing a different store
  const [entering, setEntering] = useState(false);
  const [form, setForm] = useState<ConfirmForm>(emptyForm());
  const [notes, setNotes] = useState<string[]>([]);
  const [showErrors, setShowErrors] = useState(false); // only after the first "Add" tap
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  // How the card was filled: from a label photo, or typed in
  const [source, setSource] = useState<'scan' | 'manual'>('manual');
  const [readText, setReadText] = useState<string | null>(null); // what the camera read
  // Quick card or check card, and which fields are open (lib/confirmView.ts)
  const [plan, setPlan] = useState<CardPlan>(planCard(null, null));
  // The shopper scanned a barcode on this card: the quick card then says how the
  // look-up went (an automatic look-up from the label stays quiet there)
  const [scannedHere, setScannedHere] = useState(false);
  // The scan behind the card, saved for testing once the item is added
  const pendingScan = useRef<{ scan: LabelScan; photoUri: string } | null>(null);

  const lookup = useProductLookup();
  // The photo the last look-up filled in, so it can be taken back out if the
  // shopper then changes the barcode
  const filledBy = useRef<{ barcode: string; imageUrl: string | null } | null>(null);
  // A name the app filled in (from the label or remembered), not typed by the shopper:
  // a remembered name for a barcode scanned afterwards may still replace it
  const autoName = useRef<string | null>(null);
  const names = useNameMemory();
  const photos = usePhotoFill();

  const clubCard = store ? clubCardFor(store) : null;
  const check = useMemo(() => checkForm(form, clubCard), [form, clubCard]);
  const step: ScanStep = !store || picking ? 'pickStore' : entering ? 'confirm' : 'ready';

  const resetCard = () => {
    setForm(emptyForm());
    setNotes([]);
    setShowErrors(false);
    lookup.reset();
    filledBy.current = null;
    autoName.current = null;
    setPlan(planCard(null, null));
    setScannedHere(false);
    setSource('manual');
    setReadText(null);
    pendingScan.current = null;
  };

  const { reset: resetLookup } = lookup;
  const setField = useCallback(<K extends keyof ConfirmForm>(key: K, value: ConfirmForm[K]) => {
    if (key === 'barcodeText') {
      // A changed barcode means any earlier look-up no longer applies
      resetLookup();
      const filled = filledBy.current;
      const digits = String(value).replace(/\D/g, '');
      if (filled && digits !== filled.barcode) {
        filledBy.current = null;
        setForm((prev) => ({
          ...prev,
          barcodeText: String(value),
          imageUrl: filled.imageUrl !== null && prev.imageUrl === filled.imageUrl ? null : prev.imageUrl,
        }));
        return;
      }
    }
    // A name the shopper types is theirs from then on
    if (key === 'name') autoName.current = null;
    setForm((prev) => ({ ...prev, [key]: value }));
  }, [resetLookup]);

  // A name confirmed before for this barcode replaces a name the app filled in
  // (or an empty one); a name the shopper typed is kept
  const fillRememberedName = (barcode: string) => {
    if (!store) return;
    const found = names.recall({ barcode, store, readName: '' });
    if (!found) return;
    if (found.imageUrl) setForm((prev) => (prev.imageUrl ? prev : { ...prev, imageUrl: found.imageUrl }));
    if (form.name.trim() !== '' && form.name !== autoName.current) return;
    autoName.current = found.name;
    setForm((prev) => ({ ...prev, name: found.name }));
    setNotes((prev) => [NAME_FROM_MEMORY, ...prev.filter((n) => n !== NAME_FROM_LABEL && n !== NAME_FROM_MEMORY)]);
  };

  // The photo from a look-up; the name is left as it is
  const fillFrom = (p: LookupProduct) => {
    filledBy.current = { barcode: p.barcode, imageUrl: p.image_url };
    setForm((prev) => applyProduct(prev, p));
  };

  const lookUpBarcode = async (text: string = form.barcodeText) => {
    const p = await lookup.lookUp(text);
    if (!p) return;
    // A shop's own code is only a suggestion: nothing is filled in until "Use this"
    if (barcodeKind(p.barcode) === 'storeCode') return;
    fillFrom(p);
  };

  // "Use this" on a suggested product
  const acceptSuggestion = () => {
    if (lookup.status !== 'suggested' || !lookup.product) return;
    fillFrom(lookup.product);
    lookup.accept();
  };

  // A scanned barcode goes into the box: a name confirmed before for it is filled in,
  // and it's looked up straight away for the photo
  const scanner = useBarcodeScanner((barcode) => {
    setScannedHere(true);
    setField('barcodeText', barcode);
    fillRememberedName(barcode);
    lookUpBarcode(barcode);
  });

  // A photographed label fills the card: a name confirmed before for this barcode or
  // label, otherwise the name read from the label. A barcode printed on the label is
  // looked up straight away, for the photo.
  const label = useLabelScanner(store, (scan: LabelScan, photoUri: string) => {
    resetCard();
    pendingScan.current = { scan, photoUri };
    const remembered = store ? names.recall({ barcode: scan.barcode, store, readName: scan.readName }) : null;
    if (remembered) {
      autoName.current = remembered.name;
      setForm({ ...scan.form, name: remembered.name, imageUrl: scan.form.imageUrl ?? remembered.imageUrl });
      setNotes([NAME_FROM_MEMORY, ...scan.notes.filter((n) => n !== NAME_FROM_LABEL)]);
    } else {
      autoName.current = scan.readName || null;
      setForm(scan.form);
      setNotes(scan.notes);
    }
    setSource('scan');
    setReadText(scan.readText);
    setPlan(planCard(scan.state, clubCard));
    setLastAdded(null);
    setEntering(true);
    if (scan.barcode) lookUpBarcode(scan.barcode);
  });

  return {
    loaded,
    step,
    store,
    clubCard,
    itemCount,
    total,
    lastAdded,

    // The very first store, when none has been picked yet
    chooseStore: (s: string) => setStore(s),
    // Changing store: the screen asks what to do with the basket (useStoreSwitch)
    picking,
    startPicking: () => setPicking(true),
    stopPicking: () => setPicking(false),

    startManualEntry: () => {
      resetCard();
      setPlan(planCard(null, clubCard));
      setLastAdded(null);
      setEntering(true);
    },
    cancelEntry: () => {
      setEntering(false);
      resetCard();
    },

    scanLabel: label.open,
    labelCameraOpen: label.isOpen,
    onLabelPhoto: label.onPhoto,
    closeLabelCamera: label.close,
    readingLabel: label.reading,
    labelMessage: label.message,
    labelCameraBlocked: label.cameraBlocked,
    openLabelCameraSettings: label.openSettings,
    fromScan: source === 'scan',
    readText,

    form,
    notes,
    // The card's layout and wording
    cardPlan: plan,
    // "Last time in Dunnes Stores: €2.99 (5 Dec)": only while the shelf price is open
    // on the check card, and only when it isn't already that price
    lastPrice: (() => {
      if (!store || plan.mode !== 'check' || !plan.open.includes('price')) return null;
      const now = new Date();
      const pending = pendingScan.current?.scan;
      const last = findLastPrice(shops, basketItems, {
        store,
        barcode: form.barcodeText || pending?.barcode || null,
        names: [form.name, autoName.current ?? '', pending?.readName ?? ''].filter(Boolean),
      }, now);
      if (!last || Number(form.priceText.replace(',', '.')) === last.price) return null;
      return { ...lastPriceText(last, store, now), price: last.price };
    })(),
    summary: cardSummary(form, clubCard),
    openField: (f: CardField) => setPlan((p) => ({ ...p, open: p.open.includes(f) ? p.open : [...p.open, f] })),
    showFullCard: () => setPlan((p) => ({ ...p, mode: 'check' })),
    errors: (showErrors ? check.errors : {}) as FormErrors,
    setField,
    chooseDeal: (choice: DealChoice) => setForm((prev) => chooseDealRule(prev, choice)),
    applyLastPrice: (price: number) => setForm((prev) => ({ ...prev, priceText: price.toFixed(2) })),

    lookupStatus: lookup.status,
    lookupMessage: lookupMessage(lookup.status),
    // On the quick card: only after the shopper scanned, or when "Use this" is needed
    quickLookupMessage: scannedHere || lookup.status === 'suggested' ? lookupMessage(lookup.status) : null,
    lookupTone: lookupTone(lookup.status),
    lookUpBarcode: () => { fillRememberedName(form.barcodeText); lookUpBarcode(); },
    // A suggested product (shop's own code), shown with "Use this" / "Not this one"
    suggestion:
      lookup.status === 'suggested' && lookup.product
        ? { name: nameForCard(lookup.product), imageUrl: lookup.product.image_url }
        : null,
    acceptSuggestion,
    rejectSuggestion: () => lookup.reset(),

    scanBarcode: scanner.open,
    scannerOpen: scanner.isOpen,
    onBarcodeScanned: scanner.onScanned,
    closeScanner: scanner.close,
    cameraMessage: scanner.message,
    cameraBlocked: scanner.cameraBlocked,
    openCameraSettings: scanner.openSettings,

    // Returns false (and shows what's missing) if the card isn't complete yet
    addToBasket: (): boolean => {
      if (!store) return false;
      const item = formToBasketItem(form, store, clubCard, newLineId(), source);
      if (!item) {
        // Something's missing: the check card, with those fields open
        setShowErrors(true);
        setPlan((p) => planFromErrors(p, check.errors));
        return false;
      }
      addItem(item);

      // Remember the name, so next time it's filled in as the shopper left it
      const readName = pendingScan.current?.scan.readName ?? '';
      names.remember({ barcode: item.barcode, store, readName, name: item.product_name, imageUrl: item.image_url });
      // Added before its photo arrived: the photo goes onto the basket line when it comes
      if (!item.image_url) photos.fillLine(item, readName);

      // Save the scan with what was actually added: that's the right answer for testing
      const pending = pendingScan.current;
      if (source === 'scan' && pending) {
        const now = new Date();
        saveScan({
          version: SCAN_RECORD_VERSION,
          id: newScanId(now),
          created_at: now.toISOString(),
          store,
          parser_version: pending.scan.parserVersion,
          ocr: pending.scan.pieces,
          frame: pending.scan.frame,
          photo: null,
          read: pending.scan.read,
          confirmed: { price: item.price, club_card_price: item.club_card_price, deal: dealValue(item.deal) },
          product_name: item.product_name,
          barcode: item.barcode,
          read_name: pending.scan.readName,
          barcode_read: pending.scan.barcodeRead,
          reread: pending.scan.reread,
          basket_line_id: item.id,
        }, pending.photoUri);
      }

      setLastAdded(`${item.product_name || 'Item'} added, ${euro(item.price)}${item.quantity > 1 ? ` × ${item.quantity}` : ''}`);
      // Back to the Scan screen, with "✓ … added" and the big Scan button
      setEntering(false);
      resetCard();
      return true;
    },
  };
}
