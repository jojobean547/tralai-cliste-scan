import { BasketProvider } from '@/hooks/useBasket';
import { ClubCardsProvider } from '@/hooks/useClubCards';
import { HistoryProvider } from '@/hooks/useHistory';
import { ThemeProvider } from '@/hooks/useTheme';
import { TripProvider } from '@/hooks/useTrip';
import { Stack } from 'expo-router';

export default function RootLayout() {
  return (
    <ThemeProvider>
      <ClubCardsProvider>
        <BasketProvider>
          <HistoryProvider>
            <TripProvider>
              <Stack screenOptions={{ headerShown: false }} />
            </TripProvider>
          </HistoryProvider>
        </BasketProvider>
      </ClubCardsProvider>
    </ThemeProvider>
  );
}