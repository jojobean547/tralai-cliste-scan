import { BasketLine } from '@/components/BasketLine';
import { DealBox } from '@/components/DealBox';
import { StoreSheet } from '@/components/StoreSheet';
import { AppAlert } from '@/components/ui/AppAlert';
import { StoreBadge } from '@/components/ui/StoreBadge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAlert } from '@/hooks/useAlert';
import { useBasket } from '@/hooks/useBasket';
import { useClubCards } from '@/hooks/useClubCards';
import { useFinishShop } from '@/hooks/useHistory';
import { useFillMissingPhotos } from '@/hooks/usePhotoFill';
import { useStoreSwitch } from '@/hooks/useStoreSwitch';
import { useTheme } from '@/hooks/useTheme';
import { cardsWorthSwitchingOn, euro, type BasketRowLine } from '@/lib/basketDisplay';
import { basketQuestion } from '@/lib/storeSwitch';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function BasketScreen() {
  const { colors, typography, spacing } = useTheme();
  const { items, rows, loaded, updateQuantity, removeItem, clearBasket, total, itemCount, saving } = useBasket();
  const { hasClubCard } = useClubCards();
  const { showAlert, alertProps } = useAlert();
  const shop = useFinishShop();
  const storeSwitch = useStoreSwitch();
  useFillMissingPhotos(); // lines without a photo get another try in the background
  const [storeSheetOpen, setStoreSheetOpen] = useState(false);

  // The basket's store, if it was scanned under the wrong one. Asks before moving.
  const pickBasketStore = (to: string) => {
    setStoreSheetOpen(false);
    const plan = storeSwitch.plan(to);
    if (plan.kind !== 'ask') {
      if (plan.kind === 'switch') storeSwitch.switchTo(to);
      return;
    }
    const q = basketQuestion(plan, to);
    // After the store pop-up has closed, so the two don't overlap
    setTimeout(() =>
      showAlert({
        title: q.title,
        message: q.message,
        buttons: [
          { text: 'Cancel', style: 'cancel' },
          { text: q.move, onPress: () => storeSwitch.moveTo(to) },
        ],
      }), 0);
  };

  // Saves the basket to History (one shop per store), empties it, and shows History
  const confirmFinish = () =>
    showAlert({
      title: 'Finish this shop?',
      message:
        shop.storeCount > 1
          ? `Saves ${shop.summary} to your history as separate shops, and empties the basket.`
          : `Saves ${shop.summary} to your history and empties the basket.`,
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Finish shop',
          onPress: () => {
            shop.finish();
            router.navigate('/history');
          },
        },
      ],
    });

  // Removing needs a second tap, so a slip of the finger doesn't lose an item
  const confirmRemove = (id: string) =>
    showAlert({
      title: 'Remove this item?',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => removeItem(id) },
      ],
    });

  const confirmClear = () =>
    showAlert({
      title: 'Clear the whole basket?',
      message: 'This removes every item.',
      buttons: [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear basket', style: 'destructive', onPress: clearBasket },
      ],
    });

  // For a moment at start-up while the saved basket is read
  if (!loaded) return <View style={{ flex: 1, backgroundColor: colors.background }} />;

  const cardsToSwitchOn = cardsWorthSwitchingOn(items, hasClubCard);
  const stores = storeSwitch.basketStores;
  const mixed = stores.length > 1; // only in a basket saved by an older version
  const storeOf = new Map(items.map((i) => [i.id, i.store_name]));

  // One product line, on its own or inside a deal box
  const renderLine = (row: BasketRowLine, inBox: boolean) => (
    <BasketLine
      key={row.id}
      line={row.line}
      quantity={row.quantity}
      store={mixed ? storeOf.get(row.id) : null}
      inBox={inBox}
      onDecrease={() => (row.quantity === 1 ? confirmRemove(row.id) : updateQuantity(row.id, row.quantity - 1))}
      onIncrease={() => updateQuantity(row.id, row.quantity + 1)}
    />
  );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.background }}>
      {items.length === 0 ? (
        <EmptyState
          icon={<Ionicons name="basket-outline" size={96} color={colors.primaryGreen} />}
          title="Your basket is empty"
          subtitle={'Scan a price label and tap "Add to basket" to start your total'}
        />
      ) : (
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.xl, paddingTop: spacing.lg }}>
            <Text style={{ fontSize: typography.heading1, fontWeight: typography.bold, color: colors.textPrimary }}>Basket</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg }}>
              <Text style={{ fontSize: typography.body, color: colors.textSecondary }}>
                {itemCount} {itemCount === 1 ? 'item' : 'items'}
              </Text>
              {/* Up here, away from the total, so it isn't tapped by mistake. Still asks before clearing. */}
              <Pressable
                onPress={confirmClear}
                accessibilityRole="button"
                accessibilityLabel="Clear basket"
                hitSlop={8}
                style={({ pressed }) => ({ minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.xs, opacity: pressed ? 0.6 : 1 })}
              >
                <Text style={{ fontSize: typography.body, fontWeight: typography.semibold, color: colors.error }}>Clear</Text>
              </Pressable>
            </View>
          </View>

          {/* The basket's store, tap to change it if the wrong store was picked before scanning */}
          <Pressable
            onPress={() => setStoreSheetOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Basket from ${stores.join(' and ')}. Tap to change the store.`}
            style={({ pressed }) => ({
              flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm,
              minHeight: 56, marginHorizontal: spacing.xl, marginTop: spacing.sm, opacity: pressed ? 0.6 : 1,
            })}
          >
            {stores.map((s) => <StoreBadge key={s} store={s} />)}
            <MaterialCommunityIcons name="pencil-outline" size={22} color={colors.primaryGreen} />
            <Text style={{ fontSize: typography.body, fontWeight: typography.semibold, color: colors.primaryGreen }}>Change store</Text>
          </Pressable>

          {/* Single lines, and deal boxes holding every line on the same deal */}
          <FlatList
            data={rows}
            keyExtractor={(row) => row.id}
            contentContainerStyle={{ padding: spacing.xl, gap: spacing.md }}
            renderItem={({ item: row }) =>
              row.kind === 'single' ? (
                renderLine(row.item, false)
              ) : (
                <DealBox box={row.box}>{row.items.map((line) => renderLine(line, true))}</DealBox>
              )
            }
          />

          <View style={{ paddingHorizontal: spacing.xl, paddingVertical: spacing.lg, gap: spacing.sm, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <Text style={{ fontSize: typography.heading3, color: colors.textPrimary }}>Total</Text>
              <Text style={{ fontSize: typography.heading1, fontWeight: typography.bold, color: colors.textPrimary }}>
                {euro(total)}
              </Text>
            </View>
            {saving > 0 && (
              <Text style={{ fontSize: typography.body, color: colors.success, fontWeight: typography.semibold }}>
                You save {euro(saving)} with deals and club prices
              </Text>
            )}
            {cardsToSwitchOn.length > 0 && (
              <Text style={{ fontSize: typography.bodySmall, color: colors.textSecondary }}>
                Have {cardsToSwitchOn.join(' or ')}? Turn it on in Settings to use club prices.
              </Text>
            )}
            <Button variant="primary" size="md" onPress={confirmFinish} style={{ marginTop: spacing.xs }}>
              Finish shop
            </Button>
          </View>
        </>
      )}
      <StoreSheet
        visible={storeSheetOpen}
        current={stores.length === 1 ? stores[0] : null}
        onPick={pickBasketStore}
        onCancel={() => setStoreSheetOpen(false)}
      />
      <AppAlert {...alertProps} />
    </SafeAreaView>
  );
}
