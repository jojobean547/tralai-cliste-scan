// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// The bar at the bottom of the screen while a confirm card is open: Cancel and a
// big "Add to basket". It stays put while the card scrolls, so it's always one
// tap away with a product in the other hand. UI only.

import { Button } from '@/components/ui/Button';
import { useTheme } from '@/hooks/useTheme';
import { View } from 'react-native';

type Props = {
  onCancel: () => void;
  onAdd: () => void;
};

export function AddBar({ onCancel, onAdd }: Props) {
  const { colors, spacing } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingVertical: spacing.md,
        backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border,
      }}
    >
      <Button variant="secondary" onPress={onCancel} fullWidth={false} style={{ paddingHorizontal: spacing.xl }}>
        Cancel
      </Button>
      <Button variant="primary" size="lg" onPress={onAdd} style={{ flex: 1 }}>
        Add to basket
      </Button>
    </View>
  );
}
