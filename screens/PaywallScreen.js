import { useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  ScrollView,
  Platform,
  Alert,
  ActivityIndicator,
  Linking,
} from 'react-native';
import GhostSafeArea from '../components/GhostSafeArea';
import { useNavigation } from '@react-navigation/native';
import { DEFAULT_PAYWALL_PLAN_ID } from '../config/revenuecat';
import { isPremiumFeaturesEnabled } from '../config/premiumFlags';
import { usePremium } from '../context/PremiumContext';
import {
  getOfferings,
  purchasePackage,
  restorePurchases,
  openManageSubscriptions,
} from '../services/purchasesService';
import {
  getFreeFeatureList,
  getProFeatureList,
  calculateAnnualSavingsPercent,
  PRO_PRICING,
} from '../services/entitlementService';
import ScreenBackButton from '../components/ScreenBackButton';

export default function PaywallScreen() {
  const navigation = useNavigation();
  const { refreshPremium } = usePremium();
  const [selectedPlan, setSelectedPlan] = useState(DEFAULT_PAYWALL_PLAN_ID);
  const [busy, setBusy] = useState(false);
  const [packages, setPackages] = useState([]);
  const [localized, setLocalized] = useState(false);
  const premiumOn = isPremiumFeaturesEnabled();

  useEffect(() => {
    let active = true;
    getOfferings().then((offerings) => {
      if (!active) return;
      setPackages(offerings.packages || []);
      setLocalized(Boolean(offerings.localized));
    });
    return () => {
      active = false;
    };
  }, []);

  const plans = useMemo(() => {
    if (packages.length) {
      return packages.map((pkg) => ({
        id: pkg.planId || pkg.plan?.id,
        name: pkg.plan?.name || pkg.planId,
        priceLabel: pkg.priceString,
        price: pkg.price,
        detail: pkg.plan?.detail,
        badge: pkg.plan?.badge,
        productId: pkg.productId,
      }));
    }
    return [
      {
        id: 'monthly',
        name: 'Monthly',
        priceLabel: PRO_PRICING.monthly.priceLabel,
        price: PRO_PRICING.monthly.priceUsd,
        detail: PRO_PRICING.monthly.detail,
        badge: null,
        productId: PRO_PRICING.monthly.productId,
      },
      {
        id: 'yearly',
        name: 'Yearly',
        priceLabel: PRO_PRICING.yearly.priceLabel,
        price: PRO_PRICING.yearly.priceUsd,
        detail: PRO_PRICING.yearly.detail,
        badge: 'Best value',
        productId: PRO_PRICING.yearly.productId,
      },
    ];
  }, [packages]);

  const selectedPlanData =
    plans.find((plan) => plan.id === selectedPlan) ?? plans[0];

  const monthlyPrice =
    plans.find((p) => p.id === 'monthly')?.price ?? PRO_PRICING.monthly.priceUsd;
  const yearlyPrice =
    plans.find((p) => p.id === 'yearly')?.price ?? PRO_PRICING.yearly.priceUsd;
  const savings = calculateAnnualSavingsPercent(monthlyPrice, yearlyPrice);

  const startPurchase = async () => {
    if (!selectedPlanData || busy) return;
    setBusy(true);
    try {
      const result = await purchasePackage({ planId: selectedPlanData.id });

      if (result.cancelled) {
        return;
      }

      if (!result.success) {
        Alert.alert(
          result.demo || result.unavailable
            ? 'Subscriptions not activated'
            : 'Purchase unavailable',
          result.message ||
            'Ghost Mode Pro is not available for purchase in this build. No charge was made.',
          [{ text: 'OK' }]
        );
        return;
      }

      await refreshPremium();
      Alert.alert(
        'Welcome to Ghost Mode Pro',
        'Your subscription is active. Thank you for supporting your recovery tools.',
        [{ text: 'OK', onPress: () => navigation.goBack() }]
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRestorePurchases = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await restorePurchases();
      if (result.restored) {
        await refreshPremium();
      }
      Alert.alert(result.title, result.message, [{ text: 'OK' }]);
    } finally {
      setBusy(false);
    }
  };

  if (!premiumOn) {
    return (
      <GhostSafeArea style={styles.safe}>
        <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <ScreenBackButton />
          <View style={styles.badge}>
            <Text style={styles.badgeText}>Free access</Text>
          </View>
          <Text style={styles.title}>Everything is free right now</Text>
          <Text style={styles.subtitle}>
            Ghost Mode Pro subscriptions are prepared but not enabled in this
            build. All features remain available.
          </Text>
          <Pressable
            style={({ pressed }) => [
              styles.button,
              styles.buttonPrimary,
              pressed && styles.buttonPressed,
            ]}
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel="Continue"
          >
            <Text style={styles.buttonPrimaryText}>Continue</Text>
          </Pressable>
        </ScrollView>
      </GhostSafeArea>
    );
  }

  return (
    <GhostSafeArea style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <ScreenBackButton />

        <View style={styles.badge}>
          <Text style={styles.badgeText}>Ghost Mode Pro</Text>
        </View>

        <Text style={styles.title}>Support your recovery with Pro</Text>
        <Text style={styles.subtitle}>
          Higher AI limits, voice coaching, and the full music library — without
          locking away crisis support or your saved history.
        </Text>

        <View style={styles.compareCard}>
          <Text style={styles.compareTitle}>Free</Text>
          {getFreeFeatureList().map((item) => (
            <Text key={`free-${item}`} style={styles.compareItem}>
              · {item}
            </Text>
          ))}
          <Text style={[styles.compareTitle, styles.compareProTitle]}>Pro</Text>
          {getProFeatureList().map((item) => (
            <Text key={`pro-${item}`} style={styles.compareItem}>
              · {item}
            </Text>
          ))}
        </View>

        {plans.map((plan) => {
          const selected = selectedPlan === plan.id;
          return (
            <Pressable
              key={plan.id}
              style={({ pressed }) => [
                styles.planCard,
                selected && styles.planCardSelected,
                pressed && styles.buttonPressed,
              ]}
              onPress={() => setSelectedPlan(plan.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`${plan.name} ${plan.priceLabel}`}
            >
              {plan.badge ? (
                <View style={styles.bestValue}>
                  <Text style={styles.bestValueText}>
                    {plan.badge}
                    {plan.id === 'yearly' && savings
                      ? ` · Save ${savings}%`
                      : ''}
                  </Text>
                </View>
              ) : null}
              <View style={styles.planHeader}>
                <Text style={styles.planName}>{plan.name}</Text>
                {selected ? (
                  <View style={styles.selectedPill}>
                    <Text style={styles.selectedPillText}>Selected</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.planPrice}>{plan.priceLabel}</Text>
              <Text style={styles.planDetail}>
                {plan.detail}
                {localized ? ' · App Store price' : ' · Proposed price'}
              </Text>
            </Pressable>
          );
        })}

        <View style={styles.actions}>
          <Pressable
            style={({ pressed }) => [
              styles.button,
              styles.buttonPrimary,
              (pressed || busy) && styles.buttonPressed,
              busy && styles.buttonDisabled,
            ]}
            onPress={startPurchase}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={`Subscribe to ${selectedPlanData?.name || 'Pro'}`}
          >
            {busy ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.buttonPrimaryText}>
                Continue with {selectedPlanData?.name || 'Pro'}
              </Text>
            )}
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.button,
              styles.buttonSecondary,
              (pressed || busy) && styles.buttonPressed,
            ]}
            onPress={handleRestorePurchases}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Restore purchases"
          >
            <Text style={styles.buttonSecondaryText}>Restore Purchases</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.button,
              styles.buttonSecondary,
              pressed && styles.buttonPressed,
            ]}
            onPress={() => openManageSubscriptions()}
            accessibilityRole="button"
            accessibilityLabel="Manage subscription"
          >
            <Text style={styles.buttonSecondaryText}>Manage Subscription</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.button,
              styles.buttonSecondary,
              pressed && styles.buttonPressed,
            ]}
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel="Continue free"
          >
            <Text style={styles.buttonSecondaryText}>Continue free</Text>
          </Pressable>
        </View>

        <Text style={styles.disclaimer}>
          Subscriptions renew automatically unless canceled at least 24 hours
          before the end of the current period in your Apple ID settings.
          Payment is charged to your Apple ID. Pro AI limits are higher than
          Free but not unlimited.
        </Text>

        <View style={styles.legalRow}>
          <Pressable
            onPress={() => Linking.openURL('https://www.apple.com/legal/internet-services/itunes/dev/stdeula/')}
            accessibilityRole="link"
          >
            <Text style={styles.legalLink}>Terms of Use (EULA)</Text>
          </Pressable>
          <Text style={styles.legalDot}>·</Text>
          <Pressable
            onPress={() =>
              Linking.openURL('https://www.apple.com/legal/privacy/')
            }
            accessibilityRole="link"
          >
            <Text style={styles.legalLink}>Privacy Policy</Text>
          </Pressable>
        </View>
      </ScrollView>
    </GhostSafeArea>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: {
    paddingHorizontal: 28,
    paddingTop: 24,
    paddingBottom: 40,
    alignItems: 'center',
  },
  badge: {
    marginBottom: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: 'rgba(124, 58, 237, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.4)',
  },
  badgeText: {
    color: '#c4b5fd',
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  title: {
    color: '#ffffff',
    fontSize: 30,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.5,
    marginBottom: 10,
    maxWidth: 320,
  },
  subtitle: {
    color: 'rgba(255, 255, 255, 0.65)',
    fontSize: 16,
    fontWeight: '500',
    textAlign: 'center',
    lineHeight: 23,
    marginBottom: 22,
    maxWidth: 320,
  },
  compareCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    marginBottom: 20,
  },
  compareTitle: {
    color: '#e9d5ff',
    fontWeight: '800',
    fontSize: 14,
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  compareProTitle: { marginTop: 14 },
  compareItem: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 4,
  },
  planCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 20,
    padding: 20,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    marginBottom: 14,
  },
  planCardSelected: {
    borderColor: 'rgba(167, 139, 250, 0.7)',
    backgroundColor: 'rgba(124, 58, 237, 0.18)',
  },
  bestValue: {
    position: 'absolute',
    top: -10,
    right: 16,
    backgroundColor: '#7c3aed',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  bestValueText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  planHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  planName: { color: '#ffffff', fontSize: 20, fontWeight: '700' },
  selectedPill: {
    backgroundColor: 'rgba(167, 139, 250, 0.25)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  selectedPillText: { color: '#e9d5ff', fontSize: 11, fontWeight: '700' },
  planPrice: {
    color: '#ffffff',
    fontSize: 26,
    fontWeight: '800',
    marginBottom: 4,
  },
  planDetail: { color: 'rgba(255, 255, 255, 0.5)', fontSize: 14 },
  actions: {
    width: '100%',
    maxWidth: 340,
    gap: 12,
    marginTop: 10,
    marginBottom: 16,
  },
  button: {
    width: '100%',
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 16,
    alignItems: 'center',
  },
  buttonPrimary: {
    backgroundColor: '#7c3aed',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  buttonPrimaryText: { color: '#ffffff', fontSize: 17, fontWeight: '700' },
  buttonSecondary: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  buttonSecondaryText: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 16,
    fontWeight: '600',
  },
  buttonPressed: { opacity: 0.88, transform: [{ scale: 0.98 }] },
  buttonDisabled: { opacity: 0.7 },
  disclaimer: {
    color: 'rgba(255, 255, 255, 0.35)',
    fontSize: 12,
    textAlign: 'center',
    maxWidth: 320,
    lineHeight: 18,
    marginBottom: 12,
  },
  legalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  legalLink: { color: '#c4b5fd', fontSize: 12, fontWeight: '600' },
  legalDot: { color: 'rgba(255,255,255,0.3)' },
});
