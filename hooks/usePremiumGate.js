import { useCallback } from 'react';
import { useNavigation } from '@react-navigation/native';
import { usePremium } from '../context/PremiumContext';
import { navigateToAppScreen } from '../navigation/navigationHelpers';
import { isPremiumFeaturesEnabled } from '../config/premiumFlags';

export function usePremiumGate() {
  const navigation = useNavigation();
  const { isPremium: subscribedPremium } = usePremium();
  const premiumEnabled = isPremiumFeaturesEnabled();

  // Free period: treat every user as unlocked without deleting subscription plumbing.
  const isPremium = !premiumEnabled || subscribedPremium;

  const openPaywall = useCallback(() => {
    if (!premiumEnabled) return;
    navigateToAppScreen(navigation, 'Paywall');
  }, [navigation, premiumEnabled]);

  const requirePremium = useCallback(
    (onUnlocked) => {
      if (!premiumEnabled || isPremium) {
        onUnlocked?.();
        return true;
      }
      openPaywall();
      return false;
    },
    [isPremium, openPaywall, premiumEnabled]
  );

  return { isPremium, requirePremium, openPaywall, premiumEnabled };
}
