// The full confirm card ("check" card, Dec 2026). UI only: the form, its errors and
// the notes come from hooks/useScanScreen.ts; changes go back through onChange.
// Used when something on a scanned label is unsure or missing, when the price is
// typed in, and after "Change something" on the quick card (components/QuickCard.tsx).
// The open parts come first; the rest are one-line summaries with "Change".
// Barcode, category and what the camera read are folded under "More".
// Add to basket and Cancel are in the bar at the bottom (components/AddBar.tsx).
// The barcode look-up (Open Food Facts) and the camera scan are optional: their
// buttons only show when the screen passes onLookUp and onScanBarcode.

import { CategoryPicker } from '@/components/CategoryPicker';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { StoreBadge } from '@/components/ui/StoreBadge';
import { TouchTargets } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import type { ConfirmForm, DealChoice, FormErrors } from '@/lib/confirmForm';
import type { CardField, CardSummary } from '@/lib/confirmView';
import type { LookupStatus, LookupTone } from '@/lib/productLookup';
import { useState, type ReactNode } from 'react';
import { Image, Keyboard, Pressable, Switch, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';

// Everything on the card is a compact 40 high (text boxes, deal choices, the
// − and + buttons, Scan and Look up), so less scrolling is needed. The − and +
// buttons get an invisible margin (hitSlop) so the area you can tap stays the
// full 56 high for older shoppers. "Add to basket" stays full size.
const FIELD_HEIGHT = 40;
const STEP_HEIGHT = FIELD_HEIGHT;
const STEP_WIDTH = 48;

// Text inside a 40-high box: no extra padding, or Android cuts the text off
const fieldText = { height: FIELD_HEIGHT, paddingVertical: 0, textAlignVertical: 'center' as const };

type MainField = Exclude<CardField, 'more'>;

type Props = {
  title: string;
  form: ConfirmForm;
  errors: FormErrors;
  notes: string[];
  store: string;
  clubCardName: string | null;   // e.g. 'Tesco Clubcard'
  showClubPrice: boolean;        // only for stores that print club prices on labels
  onChange: <K extends keyof ConfirmForm>(key: K, value: ConfirmForm[K]) => void;
  onChooseDeal: (choice: DealChoice) => void;
  open: CardField[];             // which parts are open (lib/confirmView.ts)
  summary: CardSummary;          // the one-line summaries of the parts that aren't
  onOpen: (field: CardField) => void;
  lookupStatus?: LookupStatus;
  lookupMessage?: string | null;
  onLookUp?: () => void;
  onScanBarcode?: () => void;
  cameraMessage?: string | null;
  onOpenSettings?: () => void;   // only passed when camera access is turned off
  lookupTone?: LookupTone | null;
  // A product found for a shop's own code, waiting for the shopper to confirm it
  suggestion?: { name: string; imageUrl: string | null } | null;
  onUseSuggestion?: () => void;
  onRejectSuggestion?: () => void;
  // Everything the camera read on a scanned label, shown on request for checking
  readText?: string | null;
};

// A labelled text box. It must live outside ConfirmCard: a component defined
// inside another is rebuilt on every keystroke, which closes the keyboard.
type LabeledInputProps = {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  error?: string;
  placeholder?: string;
  keyboardType?: KeyboardTypeOptions;
  hint?: string;
  prefix?: string;
};

function LabeledInput(p: LabeledInputProps) {
  const { colors, typography, spacing, radii } = useTheme();
  return (
    <View>
      <Text style={{ fontSize: typography.bodySmall, fontWeight: typography.semibold, color: colors.textPrimary, marginBottom: spacing.xs }}>
        {p.label}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        {!!p.prefix && <Text style={{ fontSize: typography.body, fontWeight: typography.semibold, color: colors.textPrimary }}>{p.prefix}</Text>}
        <TextInput
          value={p.value}
          onChangeText={p.onChangeText}
          placeholder={p.placeholder}
          placeholderTextColor={colors.textSecondary}
          keyboardType={p.keyboardType}
          accessibilityLabel={p.label}
          style={{
            flex: 1,
            ...fieldText,
            paddingHorizontal: spacing.md,
            borderRadius: radii.md,
            borderWidth: p.error ? 2 : 1,
            borderColor: p.error ? colors.error : colors.border,
            backgroundColor: colors.surface,
            color: colors.textPrimary,
            fontSize: typography.body,
          }}
        />
      </View>
      {!!p.error && <Text style={{ fontSize: typography.caption, color: colors.error, marginTop: spacing.xs }}>{p.error}</Text>}
      {!p.error && !!p.hint && <Text style={{ fontSize: typography.caption, color: colors.textSecondary, marginTop: spacing.xs }}>{p.hint}</Text>}
    </View>
  );
}

export function ConfirmCard(props: Props) {
  const { colors, typography, spacing, radii } = useTheme();
  const { title, form, errors, notes, store, clubCardName, showClubPrice, onChange, onChooseDeal, open, summary, onOpen } = props;
  const { lookupStatus = 'idle', lookupMessage, onLookUp, onScanBarcode, cameraMessage, onOpenSettings } = props;
  const lookingUp = lookupStatus === 'loading';
  const found = lookupStatus === 'found';

  const { lookupTone, suggestion, onUseSuggestion, onRejectSuggestion, readText } = props;
  const [showRead, setShowRead] = useState(false);

  // Close the keyboard first, so the result shows up instead of hiding behind it
  const tapLookUp = () => {
    Keyboard.dismiss();
    if (!lookingUp && onLookUp) onLookUp();
  };
  const tapScan = () => {
    Keyboard.dismiss();
    onScanBarcode?.();
  };

  // The result box: green when found, gold for a note, red when the database couldn't be reached
  const toneBox =
    lookupTone === 'good'
      ? { backgroundColor: colors.greenTintBg, borderColor: colors.primaryGreen }
      : lookupTone === 'problem'
        ? { backgroundColor: colors.errorBg, borderColor: colors.errorBorder }
        : undefined;
  const toneVariant = lookupTone === 'note' ? 'gold' : 'default';
  const toneText = lookupTone === 'good' ? colors.greenTintText : lookupTone === 'problem' ? colors.error : colors.textPrimary;

  const productPhoto = (uri: string) => (
    <Image
      source={{ uri }}
      accessibilityIgnoresInvertColors
      accessible={false}
      resizeMode="contain"
      style={{ width: 72, height: 72, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
    />
  );
  const credit = (
    <Text style={{ fontSize: typography.caption, color: colors.textSecondary }}>Product information from Open Food Facts</Text>
  );

  const label = { fontSize: typography.bodySmall, fontWeight: typography.semibold, color: colors.textPrimary, marginBottom: spacing.xs };
  const hint = { fontSize: typography.caption, color: colors.textSecondary, marginTop: spacing.xs };
  const errorText = { fontSize: typography.caption, color: colors.error, marginTop: spacing.xs };
  const inputStyle = (hasError: boolean) => ({
    ...fieldText,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: hasError ? 2 : 1,
    borderColor: hasError ? colors.error : colors.border,
    backgroundColor: colors.surface,
    color: colors.textPrimary,
    fontSize: typography.body,
  });

  const smallBox = (hasError: boolean) => ({ ...inputStyle(hasError), width: 72, textAlign: 'center' as const });

  const slop = Math.max(0, Math.ceil((TouchTargets.minHeight - STEP_HEIGHT) / 2));
  const stepHitSlop = { top: slop, bottom: slop, left: 4, right: 4 };
  const stepButton = { width: STEP_WIDTH, height: STEP_HEIGHT, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center' as const, justifyContent: 'center' as const };
  const stepLabel = { fontSize: typography.heading3, fontWeight: typography.semibold, color: colors.textPrimary };

  const dealPill = (choice: DealChoice, text: string) => {
    const selected = form.dealChoice === choice;
    return (
      <Pressable
        key={choice}
        onPress={() => onChooseDeal(choice)}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        style={{
          height: FIELD_HEIGHT,
          paddingHorizontal: spacing.md,
          justifyContent: 'center',
          borderRadius: radii.pill,
          borderWidth: selected ? 2 : 1,
          borderColor: selected ? colors.primaryGreen : colors.border,
          backgroundColor: selected ? colors.greenTintBg : colors.surface,
        }}
      >
        <Text style={{ fontSize: typography.bodySmall, fontWeight: selected ? typography.semibold : typography.regular, color: selected ? colors.primaryGreen : colors.textPrimary }}>
          {text}
        </Text>
      </Pressable>
    );
  };

  // The editors for each part of the card. Open ones come first (the unsure ones
  // on a scanned label); the rest show as one-line summaries with "Change".
  const editors: Record<MainField, ReactNode> = {
    price: (
        <>
          <LabeledInput
            label="Shelf price"
            prefix="€"
            value={form.priceText}
            onChangeText={(t) => onChange('priceText', t)}
            placeholder="1.29"
            keyboardType="decimal-pad"
            error={errors.price}
          />

        </>
    ),
    club: (
        <>
          {showClubPrice && !!clubCardName && (
            <LabeledInput
              label={`${clubCardName} price (optional)`}
              prefix="€"
              value={form.clubPriceText}
              onChangeText={(t) => onChange('clubPriceText', t)}
              placeholder="0.99"
              keyboardType="decimal-pad"
              error={errors.clubPrice}
              hint="Only if the label shows a separate club card price"
            />
          )}

        </>
    ),
    deal: (
        <>
          <View>
            <Text style={label}>Deal on this item?</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
              {dealPill('none', 'No deal')}
              {dealPill('price', 'e.g. 3 for €4')}
              {dealPill('qty', 'e.g. 3 for 2')}
            </View>

            {form.dealChoice !== 'none' && (
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md }}>
                <TextInput
                  value={form.dealQtyText}
                  onChangeText={(t) => onChange('dealQtyText', t)}
                  keyboardType="number-pad"
                  placeholder="3"
                  placeholderTextColor={colors.textSecondary}
                  accessibilityLabel="How many for the deal"
                  style={smallBox(!!errors.dealQty)}
                />
                <Text style={{ fontSize: typography.body, color: colors.textPrimary }}>for</Text>
                {form.dealChoice === 'price' ? (
                  <>
                    <Text style={{ fontSize: typography.body, fontWeight: typography.semibold, color: colors.textPrimary }}>€</Text>
                    <TextInput
                      value={form.dealPriceText}
                      onChangeText={(t) => onChange('dealPriceText', t)}
                      keyboardType="decimal-pad"
                      placeholder="4.00"
                      placeholderTextColor={colors.textSecondary}
                      accessibilityLabel="Deal price"
                      style={{ ...smallBox(!!errors.dealPrice), width: 110 }}
                    />
                  </>
                ) : (
                  <TextInput
                    value={form.dealPayText}
                    onChangeText={(t) => onChange('dealPayText', t)}
                    keyboardType="number-pad"
                    placeholder="2"
                    placeholderTextColor={colors.textSecondary}
                    accessibilityLabel="How many you pay for"
                    style={smallBox(!!errors.dealPay)}
                  />
                )}
              </View>
            )}
            {form.dealChoice === 'qty' && !errors.dealPay && !errors.dealQty && <Text style={hint}>Cheapest one free</Text>}
            {!!errors.dealQty && <Text style={errorText}>{errors.dealQty}</Text>}
            {!!errors.dealPrice && <Text style={errorText}>{errors.dealPrice}</Text>}
            {!!errors.dealPay && <Text style={errorText}>{errors.dealPay}</Text>}

            {form.dealChoice !== 'none' && showClubPrice && !!clubCardName && (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md }}>
                <Text style={{ flex: 1, fontSize: typography.bodySmall, color: colors.textPrimary }}>Only with {clubCardName}</Text>
                <Switch
                  value={form.clubOnly}
                  onValueChange={(v) => onChange('clubOnly', v)}
                  accessibilityLabel={`Deal only with ${clubCardName}`}
                  trackColor={{ true: colors.primaryGreen, false: colors.border }}
                />
              </View>
            )}
          </View>

        </>
    ),
    name: (
        <>
          <LabeledInput
            label="Product name"
            value={form.name}
            onChangeText={(t) => onChange('name', t)}
            placeholder="e.g. Beans 415g"
          />

        </>
    ),
  };
  const summaries: Record<MainField, { title: string; value: string } | null> = {
    price: { title: 'Shelf price', value: summary.price },
    club: showClubPrice && summary.club ? { title: 'Club price', value: summary.club } : null,
    deal: { title: 'Deal', value: summary.deal },
    name: { title: 'Name', value: summary.name },
  };
  const order: MainField[] = ['price', 'club', 'deal', 'name'];
  const openFirst = [...order.filter((f) => open.includes(f)), ...order.filter((f) => !open.includes(f))];

  // One line: what it is, what it says, and "Change" to open it
  const summaryRow = (f: MainField) => {
    const row = summaries[f];
    if (!row) return null;
    return (
      <Pressable
        key={f}
        onPress={() => onOpen(f)}
        accessibilityRole="button"
        accessibilityLabel={`${row.title}: ${row.value}. Change.`}
        style={({ pressed }) => ({
          flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: TouchTargets.minHeight,
          borderBottomWidth: 1, borderBottomColor: colors.border, opacity: pressed ? 0.6 : 1,
        })}
      >
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: typography.caption, color: colors.textSecondary }}>{row.title}</Text>
          <Text style={{ fontSize: typography.body, fontWeight: typography.semibold, color: colors.textPrimary }}>{row.value}</Text>
        </View>
        <Text style={{ fontSize: typography.body, fontWeight: typography.semibold, color: colors.primaryGreen }}>Change</Text>
      </Pressable>
    );
  };

  const moreOpen = open.includes('more');

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: typography.heading2, fontWeight: typography.bold, color: colors.textPrimary }}>{title}</Text>
        <StoreBadge store={store} size="sm" />
      </View>

      {notes.length > 0 && (
        <Card variant="gold">
          {notes.map((n) => (
            <Text key={n} style={{ fontSize: typography.bodySmall, color: colors.textPrimary }}>{n}</Text>
          ))}
        </Card>
      )}

      {openFirst.map((f) => (open.includes(f) ? <View key={f}>{editors[f]}</View> : summaryRow(f)))}

      <View>
        <Text style={label}>How many?</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Pressable
            onPress={() => onChange('quantity', Math.max(1, form.quantity - 1))}
            accessibilityRole="button"
            accessibilityLabel="One fewer"
            hitSlop={stepHitSlop}
            style={stepButton}
          >
            <Text style={stepLabel}>−</Text>
          </Pressable>
          <Text accessibilityLabel={`Quantity ${form.quantity}`} style={{ minWidth: 28, textAlign: 'center', fontSize: typography.heading3, fontWeight: typography.bold, color: colors.textPrimary }}>
            {form.quantity}
          </Text>
          <Pressable
            onPress={() => onChange('quantity', form.quantity + 1)}
            accessibilityRole="button"
            accessibilityLabel="One more"
            hitSlop={stepHitSlop}
            style={stepButton}
          >
            <Text style={stepLabel}>+</Text>
          </Pressable>
        </View>
      </View>

      {/* Barcode, category and what the camera read: rarely needed, folded away */}
      {!moreOpen && (
        <Pressable
          onPress={() => onOpen('more')}
          accessibilityRole="button"
          accessibilityState={{ expanded: false }}
          style={{ minHeight: TouchTargets.minHeight, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
        >
          <Text style={{ fontSize: typography.body, fontWeight: typography.semibold, color: colors.primaryGreen }}>More</Text>
          <Text style={{ fontSize: typography.bodySmall, color: colors.textSecondary }}>barcode, photo, category</Text>
        </Pressable>
      )}

      {moreOpen && (
        <>
          <LabeledInput
            label="Barcode"
            value={form.barcodeText}
            onChangeText={(t) => onChange('barcodeText', t)}
            placeholder="13 digits under the barcode"
            keyboardType="number-pad"
            error={errors.barcode}
            hint={
              onScanBarcode
                ? 'Scan the barcode on the pack, or type the numbers and tap Look up'
                : onLookUp
                  ? 'Type the numbers under the barcode, then tap Look up'
                  : 'Scanning the barcode with the camera is coming in a later update'
            }
          />

          {(!!onLookUp || !!onScanBarcode) && (
            <View style={{ gap: spacing.sm }}>
              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                {!!onScanBarcode && (
                  <Button variant="secondary" size="sm" onPress={tapScan} style={{ flex: 1 }}>
                    Scan barcode
                  </Button>
                )}
                {!!onLookUp && (
                  <Button variant="secondary" size="sm" onPress={tapLookUp} loading={lookingUp} style={{ flex: 1 }}>
                    Look up
                  </Button>
                )}
              </View>

              {!!cameraMessage && (
                <Text accessibilityLiveRegion="polite" style={{ fontSize: typography.bodySmall, color: colors.textSecondary }}>
                  {cameraMessage}
                </Text>
              )}
              {!!onOpenSettings && (
                <Button variant="secondary" onPress={onOpenSettings}>
                  Open phone Settings
                </Button>
              )}

              {!!lookupMessage && (
                <Card variant={toneVariant} style={toneBox}>
                  <View style={{ gap: spacing.md }}>
                    <Text accessibilityLiveRegion="polite" style={{ fontSize: typography.body, fontWeight: typography.semibold, color: toneText }}>
                      {lookupMessage}
                    </Text>

                    {found && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                        {!!form.imageUrl && productPhoto(form.imageUrl)}
                        <View style={{ flex: 1 }}>{credit}</View>
                      </View>
                    )}

                    {lookupStatus === 'suggested' && !!suggestion && (
                      <>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                          {!!suggestion.imageUrl && productPhoto(suggestion.imageUrl)}
                          <View style={{ flex: 1, gap: spacing.xs }}>
                            <Text style={{ fontSize: typography.body, fontWeight: typography.bold, color: colors.textPrimary }}>
                              {suggestion.name || 'No name in the database'}
                            </Text>
                            {credit}
                          </View>
                        </View>
                        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                          {!!onRejectSuggestion && (
                            <Button variant="secondary" onPress={onRejectSuggestion} style={{ flex: 1 }}>
                              Not this one
                            </Button>
                          )}
                          {!!onUseSuggestion && (
                            <Button variant="primary" onPress={onUseSuggestion} style={{ flex: 1 }}>
                              Use this
                            </Button>
                          )}
                        </View>
                      </>
                    )}
                  </View>
                </Card>
              )}
            </View>
          )}

          <View>
            <Text style={label}>Category</Text>
            <CategoryPicker value={form.category} onChange={(c) => onChange('category', c)} />
          </View>

          {!!readText && (
            <View style={{ gap: spacing.sm }}>
              <Pressable
                onPress={() => setShowRead((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: showRead }}
                style={{ minHeight: FIELD_HEIGHT, justifyContent: 'center' }}
              >
                <Text style={{ fontSize: typography.bodySmall, fontWeight: typography.semibold, color: colors.primaryGreen }}>
                  {showRead ? 'Hide what the camera read' : 'Show what the camera read'}
                </Text>
              </Pressable>
              {showRead && (
                <Card>
                  <Text selectable style={{ fontSize: typography.bodySmall, color: colors.textPrimary }}>{readText}</Text>
                </Card>
              )}
            </View>
          )}

        </>
      )}
    </View>
  );
}
