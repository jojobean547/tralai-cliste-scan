// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// A deal box on the Basket screen: every line on the same deal, together.
// The deal and whether it's been reached are shown at the top; the saving and
// the box total at the bottom, like a till receipt. UI only: the text comes
// ready-made from lib/basketDisplay.ts (describeDealBox).

import { Card } from '@/components/ui/Card';
import { useTheme } from '@/hooks/useTheme';
import type { DealBoxDisplay } from '@/lib/basketDisplay';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Children, Fragment, type ReactNode } from 'react';
import { Text, View } from 'react-native';

type Props = {
  box: DealBoxDisplay;
  children: ReactNode;   // the BasketLines in the box
};

export function DealBox({ box, children }: Props) {
  const { colors, typography, spacing } = useTheme();
  const divider = { height: 1, backgroundColor: colors.border, marginVertical: spacing.md };

  return (
    <Card variant={box.done ? 'highlight' : 'default'}>
      {/* The deal, and whether it's been reached */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <MaterialCommunityIcons name="tag-outline" size={22} color={colors.primaryGreen} />
        <Text style={{ flex: 1, fontSize: typography.heading3, fontWeight: typography.bold, color: colors.primaryGreen }}>
          {box.heading}
        </Text>
      </View>
      <Text
        accessibilityLiveRegion="polite"
        style={{
          marginTop: spacing.xs,
          fontSize: typography.body,
          fontWeight: typography.semibold,
          color: box.done ? colors.success : colors.textSecondary,
        }}
      >
        {box.status}
      </Text>

      <View style={divider} />
      {Children.toArray(children).map((child, i) => (
        <Fragment key={i}>
          {i > 0 && <View style={divider} />}
          {child}
        </Fragment>
      ))}
      <View style={divider} />

      {/* The saving and the box total */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.md }}>
        <Text style={{ flex: 1, fontSize: typography.body, fontWeight: typography.semibold, color: box.footer ? colors.success : colors.textSecondary }}>
          {box.footer ?? 'Deal total'}
        </Text>
        <Text style={{ fontSize: typography.heading3, fontWeight: typography.bold, color: colors.textPrimary }}>{box.totalText}</Text>
      </View>
    </Card>
  );
}
