// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tralaí Cliste Contributors
//
// A pop-up with the store pills, for changing the basket's store on the Basket
// screen. UI only: the screen decides what happens with the store picked.

import { StorePicker } from '@/components/StorePicker';
import { Button } from '@/components/ui/Button';
import { useTheme } from '@/hooks/useTheme';
import { Modal, Pressable, Text } from 'react-native';

type Props = {
  visible: boolean;
  current: string | null;
  onPick: (store: string) => void;
  onCancel: () => void;
};

export function StoreSheet({ visible, current, onPick, onCancel }: Props) {
  const { colors, typography, spacing, radii } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <Pressable
        onPress={onCancel}
        style={{ flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'center', alignItems: 'center' }}
      >
        {/* The inner Pressable stops a tap on the card from closing it */}
        <Pressable
          style={{
            width: '90%', borderRadius: radii.lg, padding: spacing.xl, gap: spacing.md,
            backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 0.5, elevation: 8,
          }}
        >
          <Text style={{ fontSize: typography.heading3, fontWeight: typography.semibold, color: colors.textPrimary }}>
            Which store is this basket from?
          </Text>
          <StorePicker current={current} onPick={onPick} />
          <Button variant="secondary" onPress={onCancel}>Cancel</Button>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
