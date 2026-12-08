// The coloured store pills. UI only.
// The store you're in now, if any, has a green ring and a tick.

import { StoreBadge } from '@/components/ui/StoreBadge';
import { STORES } from '@/constants/stores';
import { TouchTargets } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Pressable, View } from 'react-native';

type Props = {
  onPick: (store: string) => void;
  current?: string | null;
};

export function StorePicker({ onPick, current = null }: Props) {
  const { colors, spacing, radii } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
      {STORES.map((store) => {
        const isCurrent = store === current;
        return (
          <Pressable
            key={store}
            onPress={() => onPick(store)}
            accessibilityRole="button"
            accessibilityState={{ selected: isCurrent }}
            accessibilityLabel={isCurrent ? `${store}, the store you're in now` : `I'm in ${store}`}
            style={({ pressed }) => ({
              minHeight: TouchTargets.minHeight,
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.xs,
              paddingHorizontal: isCurrent ? spacing.xs : 0,
              borderRadius: radii.pill,
              borderWidth: isCurrent ? 2 : 0,
              borderColor: colors.primaryGreen,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <StoreBadge store={store} />
            {isCurrent && <MaterialCommunityIcons name="check" size={22} color={colors.primaryGreen} />}
          </Pressable>
        );
      })}
    </View>
  );
}
