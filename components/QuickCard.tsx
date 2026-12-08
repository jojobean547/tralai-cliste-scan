// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// The quick confirm card: everything on the label was read cleanly, so it all
// fits on one screen. The price big (easy to compare with the shelf), the deal and
// club price in a line under it, the name with a pencil to fix it, and how many.
// "Add to basket" sits in the bar at the bottom of the screen (components/AddBar.tsx).
// "Scan barcode" is here too, for the product photo, so the full card isn't needed for it.
// UI only: the text comes from lib/confirmView.ts via hooks/useScanScreen.ts.

import { Button } from '@/components/ui/Button';
import { StoreBadge } from '@/components/ui/StoreBadge';
import { categoryIcon, type CategoryId } from '@/constants/categories';
import { TouchTargets } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import type { CardSummary } from '@/lib/confirmView';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useState } from 'react';
import { Image, Pressable, Text, TextInput, View } from 'react-native';

const PHOTO = 72;

type Props = {
  store: string;
  summary: CardSummary;
  name: string;
  imageUrl: string | null;
  category: CategoryId | null;
  quantity: number;
  onChangeName: (name: string) => void;
  onChangeQuantity: (quantity: number) => void;
  onChangeSomething: () => void;   // opens the full card
  onScanBarcode?: () => void;
  lookupMessage?: string | null;   // how the look-up went, after a scan here
  cameraMessage?: string | null;   // e.g. camera access turned off
  onOpenSettings?: () => void;     // only when camera access is turned off
  // A product found for a shop's own code, waiting for "Use this"
  suggestion?: { name: string; imageUrl: string | null } | null;
  onUseSuggestion?: () => void;
  onRejectSuggestion?: () => void;
};

export function QuickCard(p: Props) {
  const { colors, typography, spacing, radii } = useTheme();
  const [editingName, setEditingName] = useState(false);

  const stepButton = {
    width: TouchTargets.minHeight, height: TouchTargets.minHeight, borderRadius: radii.md,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
    alignItems: 'center' as const, justifyContent: 'center' as const,
  };
  const stepLabel = { fontSize: typography.heading2, fontWeight: typography.semibold, color: colors.textPrimary };

  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: typography.heading2, fontWeight: typography.bold, color: colors.textPrimary }}>Check the label</Text>
        <StoreBadge store={p.store} size="sm" />
      </View>

      {/* The product: photo or category icon, and the name with a pencil to fix it */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        {p.imageUrl ? (
          <Image
            source={{ uri: p.imageUrl }}
            accessible={false}
            accessibilityIgnoresInvertColors
            resizeMode="contain"
            style={{ width: PHOTO, height: PHOTO, borderRadius: radii.md, backgroundColor: colors.surfaceAlt }}
          />
        ) : (
          <View
            accessible={false}
            style={{ width: PHOTO, height: PHOTO, borderRadius: PHOTO / 2, backgroundColor: colors.greenTintBg, alignItems: 'center', justifyContent: 'center' }}
          >
            <MaterialCommunityIcons
              name={categoryIcon(p.category) as keyof typeof MaterialCommunityIcons.glyphMap}
              size={36}
              color={colors.primaryGreen}
            />
          </View>
        )}

        {editingName ? (
          <TextInput
            value={p.name}
            onChangeText={p.onChangeName}
            autoFocus
            onSubmitEditing={() => setEditingName(false)}
            onBlur={() => setEditingName(false)}
            returnKeyType="done"
            accessibilityLabel="Product name"
            placeholder="e.g. Beans 415g"
            placeholderTextColor={colors.textSecondary}
            style={{
              flex: 1, minHeight: TouchTargets.minHeight, paddingHorizontal: spacing.md, borderRadius: radii.md,
              borderWidth: 1, borderColor: colors.primaryGreen, backgroundColor: colors.surface,
              color: colors.textPrimary, fontSize: typography.body,
            }}
          />
        ) : (
          <Pressable
            onPress={() => setEditingName(true)}
            accessibilityRole="button"
            accessibilityLabel={`${p.summary.name}. Tap to change the name.`}
            style={({ pressed }) => ({ flex: 1, minHeight: TouchTargets.minHeight, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, opacity: pressed ? 0.6 : 1 })}
          >
            <Text style={{ flex: 1, fontSize: typography.body, fontWeight: typography.semibold, color: p.name.trim() ? colors.textPrimary : colors.textSecondary }}>
              {p.summary.name}
            </Text>
            <MaterialCommunityIcons name="pencil-outline" size={24} color={colors.primaryGreen} />
          </Pressable>
        )}
      </View>

      {/* The price, big enough to compare with the shelf at a glance */}
      <View style={{ alignItems: 'center', gap: spacing.xs }}>
        <Text
          accessibilityLabel={`Shelf price ${p.summary.price}`}
          style={{ fontSize: typography.heading1 * 1.6, fontWeight: typography.bold, color: colors.textPrimary }}
        >
          {p.summary.price}
        </Text>
        {!!p.summary.extras && (
          <Text style={{ fontSize: typography.body, fontWeight: typography.semibold, color: colors.primaryGreen, textAlign: 'center' }}>
            {p.summary.extras}
          </Text>
        )}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.lg }}>
        <Text style={{ fontSize: typography.body, color: colors.textPrimary }}>How many?</Text>
        <Pressable onPress={() => p.onChangeQuantity(Math.max(1, p.quantity - 1))} accessibilityRole="button" accessibilityLabel="One fewer" style={stepButton}>
          <Text style={stepLabel}>−</Text>
        </Pressable>
        <Text accessibilityLabel={`Quantity ${p.quantity}`} style={{ minWidth: 32, textAlign: 'center', fontSize: typography.heading2, fontWeight: typography.bold, color: colors.textPrimary }}>
          {p.quantity}
        </Text>
        <Pressable onPress={() => p.onChangeQuantity(p.quantity + 1)} accessibilityRole="button" accessibilityLabel="One more" style={stepButton}>
          <Text style={stepLabel}>+</Text>
        </Pressable>
      </View>

      {!!p.onScanBarcode && (
        <View style={{ gap: spacing.sm }}>
          <Button variant="secondary" onPress={p.onScanBarcode}>
            Scan barcode
          </Button>
          {!!p.cameraMessage && (
            <Text accessibilityLiveRegion="polite" style={{ fontSize: typography.bodySmall, color: colors.textSecondary }}>{p.cameraMessage}</Text>
          )}
          {!!p.onOpenSettings && (
            <Button variant="secondary" onPress={p.onOpenSettings}>Open phone Settings</Button>
          )}
          {!!p.lookupMessage && (
            <Text accessibilityLiveRegion="polite" style={{ fontSize: typography.bodySmall, color: colors.textPrimary }}>{p.lookupMessage}</Text>
          )}
          {!!p.suggestion && (
            <>
              <Text style={{ fontSize: typography.body, fontWeight: typography.semibold, color: colors.textPrimary }}>
                {p.suggestion.name || 'No name in the database'}
              </Text>
              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                {!!p.onRejectSuggestion && (
                  <Button variant="secondary" onPress={p.onRejectSuggestion} style={{ flex: 1 }}>Not this one</Button>
                )}
                {!!p.onUseSuggestion && (
                  <Button variant="primary" onPress={p.onUseSuggestion} style={{ flex: 1 }}>Use this</Button>
                )}
              </View>
            </>
          )}
        </View>
      )}

      <Pressable
        onPress={p.onChangeSomething}
        accessibilityRole="button"
        style={({ pressed }) => ({ alignSelf: 'center', minHeight: TouchTargets.minHeight, justifyContent: 'center', paddingHorizontal: spacing.lg, opacity: pressed ? 0.6 : 1 })}
      >
        <Text style={{ fontSize: typography.body, fontWeight: typography.semibold, color: colors.primaryGreen }}>Change something</Text>
      </Pressable>
    </View>
  );
}
