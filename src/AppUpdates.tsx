import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { alerts, type PlayStatus, type UpdateAction } from './native';
import { Text } from './typography';
import { Button, Card, Icon, colors } from './ui';

const messages: Record<PlayStatus | 'checking', string> = {
  checking: 'Checking Google Play…',
  current: 'Google Play has no newer version for this device.',
  available: 'A new version is available. You can keep using the app while it downloads.',
  downloading: 'Google Play is downloading your update.',
  ready: 'Update downloaded. Restart Priority Alerts to install it.',
  installing: 'Google Play is installing the update.',
  cancelled: 'Update cancelled. You can try again anytime.',
  unlinked: 'This installation is not linked to your Google Play account. For a manual install, use a newer APK from the same trusted source.',
  unsupported: 'Google Play updates are unavailable on this device.',
  restricted: 'Google Play cannot start this update now. Check storage or try again later.',
  failed: 'Could not finish the update request. Check Google Play and try again.',
};

export function usePlayUpdates() {
  const [status, setStatus] = useState<PlayStatus | 'checking'>('checking');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const revision = useRef(0);
  const request = useCallback(async (action: UpdateAction) => {
    if (inFlight.current || !alerts.supported) return;
    inFlight.current = true;
    setBusy(true);
    const stamp = ++revision.current;
    try {
      const result = await alerts.playUpdate(action);
      // A download can finish before the consent callback reaches JavaScript.
      if (revision.current === stamp) setStatus(result);
    } catch {
      if (revision.current === stamp) setStatus('failed');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!alerts.supported) return;
    const updates = alerts.onPlayUpdate(event => {
      revision.current++;
      setStatus(event.status);
    });
    const lifecycle = AppState.addEventListener('change', next => {
      if (next === 'active') void request('check');
    });
    void request('check');
    return () => {
      updates?.remove();
      lifecycle.remove();
    };
  }, [request]);
  return { status, busy, request };
}

export function UpdateCard({ updates, version, compact = false }: {
  updates: ReturnType<typeof usePlayUpdates>;
  version: string;
  compact?: boolean;
}) {
  const { status, busy, request } = updates;
  if (compact && !['available', 'downloading', 'ready', 'installing'].includes(status)) return null;
  const action = status === 'ready' ? 'complete' : status === 'available' ? 'start' : 'check';
  const label = action === 'complete' ? 'Restart and install' : action === 'start' ? 'Update now' : 'Check for updates';
  return (
    <View className={compact ? 'mb-5' : 'mt-5'}>
      <Card>
        <View className="gap-3 p-4">
          <View className="flex-row items-center gap-3">
            <Icon name="download" color={colors.brandDark} />
            <Text className="flex-1 text-base font-bold text-ink">App updates</Text>
            {compact && <Text className="text-sm text-muted">v{version}</Text>}
          </View>
          <Text accessibilityLiveRegion="polite" className="text-sm leading-5 text-muted">{messages[status]}</Text>
          {status !== 'installing' && status !== 'downloading' && (
            <Button label={busy ? 'Please wait…' : label} disabled={busy}
              variant={action === 'check' ? 'quiet' : 'primary'} onPress={() => void request(action)} />
          )}
        </View>
      </Card>
    </View>
  );
}
