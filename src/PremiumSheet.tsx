import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';
import { alerts, type PremiumState, type PremiumAction } from './native';
import { Button, Card, Icon, Sheet, colors } from './ui';
import { Text } from './typography';

export const palettes = {
  sky: { brand: colors.brand, dark: colors.brandDark, soft: colors.brandSoft, surface: colors.surface, secondary: colors.secondary },
  mint: { brand: '#52D3AB', dark: '#08644F', soft: '#D7F7EA', surface: '#F1FAF6', secondary: '#A5DECB' },
  lilac: { brand: '#B09AFF', dark: '#5A3FAD', soft: '#EDE7FF', surface: '#F8F6FF', secondary: '#CDC2F3' },
};

const themes = [['sky', 'Sky'], ['mint', 'Mint'], ['lilac', 'Lilac']] as const;
const tones = [['priority_ping', 'Original'], ['aurora', 'Aurora'], ['harbor', 'Harbor']] as const;
const initial: PremiumState = { status: 'loading', owned: false, theme: 'sky', tone: 'priority_ping', price: '' };

export function usePremium() {
  const [state, setState] = useState(initial);
  const [error, setError] = useState('');
  const run = useCallback(async (action: PremiumAction, value = '') => {
    if (!alerts.supported) return;
    setError('');
    try {
      await alerts.premium(action, value);
    } catch {
      setError('Could not finish this action. Try again.');
      setState(old => ({ ...old, status: 'failed' }));
    }
  }, []);
  useEffect(() => {
    if (!alerts.supported) return;
    const listener = alerts.onPremium(setState);
    const lifecycle = AppState.addEventListener('change', next => {
      if (next === 'active') void run('sync');
    });
    void run('sync');
    return () => { listener?.remove(); lifecycle.remove(); };
  }, [run]);

  const palette = palettes[state.owned ? state.theme : 'sky'] ?? palettes.sky;
  return { state, run, error, palette };
}

const messages: Record<PremiumState['status'], string> = {
  loading: 'Checking Google Play…',
  available: '',
  checkout: 'Finish your purchase in Google Play.',
  pending: 'Payment pending. Premium unlocks when Google Play confirms payment.',
  cancelled: 'Purchase cancelled.',
  unavailable: 'Google Play could not confirm the offer or your purchases. Try again later.',
  failed: 'Purchase could not be confirmed. Restore purchases before trying again.',
  confirming: 'Premium is active. Reconnect to Google Play to finish confirming payment.',
  notOwned: 'No purchase was found on this Google Play account.',
  restored: 'Purchase restored.',
  owned: '',
};

export function PremiumSheet({ premium, close }: { premium: ReturnType<typeof usePremium>; close: () => void }) {
  const { state, run, error, palette } = premium;
  const { status, owned, price } = state;
  const busy = status === 'loading' || status === 'checkout';
  const canBuy = !owned && !!price && ['available', 'notOwned', 'cancelled'].includes(status);
  const message = error || messages[status];
  return (
    <Sheet title="Priority Alerts Premium" close={close}>
      <View className="gap-4">
        <View className="overflow-hidden rounded-[24px] bg-brand-ink p-5">
          <View className="mb-3 flex-row items-center gap-2">
            <Icon name="star" size={19} color="#FFD67E" />
            <Text className="text-sm font-bold text-white">{owned ? 'Premium unlocked' : 'One-time purchase'}</Text>
          </View>
          <Text className="text-xl font-bold text-white">{owned ? 'Make it yours' : 'Two themes. Two new tones.'}</Text>
          <Text className="mt-2 text-sm text-white">
            {owned ? 'Choose your theme and alert sound below.' :
              'Unlock Mint and Lilac themes, plus Aurora and Harbor sounds. All existing features stay free.'}
          </Text>
          {!owned && <Text className="mt-3 text-base font-bold text-white">
            {canBuy ? price + ' · Pay once' : status === 'pending' || status === 'checkout' ? 'Google Play' : 'US base price · $0.99'}
          </Text>}
        </View>
        <Card>
          <View className="gap-3 p-4">
            <Text className="text-base font-bold text-ink">Color theme</Text>
            <View className="flex-row gap-2">
              {themes.map(([id, name]) => {
                const selected = state.theme === id;
                return (
                  <Pressable key={id} disabled={!owned} accessibilityRole="radio" accessibilityLabel={name}
                    accessibilityState={{ checked: selected, disabled: !owned }}
                    onPress={() => void run('theme', id)}
                    className="min-w-0 flex-1 items-center gap-2 rounded-2xl border py-3"
                    style={{ backgroundColor: palettes[id].soft, borderColor: selected ? palettes[id].dark : 'transparent' }}>
                    <View className="size-9 items-center justify-center rounded-full" style={{ backgroundColor: palettes[id].brand }}>
                      {selected && <Icon name="check" size={18} color={colors.brandInk} />}
                    </View>
                    <Text className="text-sm font-bold text-ink">{name}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text className="mt-1 text-base font-bold text-ink">Alert tone</Text>
            {tones.map(([id, name]) => (
              <Pressable key={id} disabled={!owned} accessibilityRole="radio"
                accessibilityState={{ checked: id === state.tone, disabled: !owned }}
                className="min-h-12 flex-row items-center gap-3 rounded-xl bg-surface px-3 py-2"
                onPress={() => void run('tone', id)}>
                <Icon name="music" size={17} color={palette.dark} />
                <Text className="flex-1 text-sm font-semibold text-ink">{name}</Text>
                <Icon name={id === state.tone ? 'check-circle' : owned ? 'circle' : 'lock'} size={18} color={palette.dark} />
              </Pressable>
            ))}
            {owned && <Text className="text-xs text-muted">Applies to message alerts and loud reminders. Android sound settings still apply.</Text>}
          </View>
        </Card>
        {!!message && <Text accessibilityLiveRegion="polite" className="text-sm font-medium text-ink">{message}</Text>}
        {!owned && <Text className="text-center text-xs text-muted">One payment through Google Play. No subscription or renewal. Your local price will appear before purchase.</Text>}
        {canBuy && <Button label={'Buy Premium · ' + price} onPress={() => void run('buy', price)} />}
        {owned && <Button label="Done" onPress={close} />}
        <Button label="Restore purchases" variant="quiet" disabled={busy} onPress={() => void run('restore')} />
        {!owned && <Pressable accessibilityRole="button" onPress={close} className="min-h-11 items-center justify-center">
          <Text className="text-sm font-semibold text-muted">Continue free</Text>
        </Pressable>}
      </View>
    </Sheet>
  );
}
