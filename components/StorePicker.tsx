// The coloured store pills. UI only.
// The store you're in now, if any, has a green ring around its pill and a tick.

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
            // The tap area is tall for older shoppers but invisible; only the pill shows
            style={({ pressed }) => ({ minHeight: TouchTargets.minHeight, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
          >
            {/* The ring hugs the pill of the store you're in now */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.xs,
                padding: 2,
                paddingRight: isCurrent ? spacing.sm : 2,
                borderRadius: radii.pill,
                borderWidth: 2,
                borderColor: isCurrent ? colors.primaryGreen : 'transparent',
              }}
            >
              <StoreBadge store={store} style={{ alignSelf: 'center' }} />
              {isCurrent && <MaterialCommunityIcons name="check" size={22} color={colors.primaryGreen} />}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
