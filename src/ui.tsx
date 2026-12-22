import Feather from '@expo/vector-icons/Feather';
import { requireNativeView } from 'expo';
import type { ComponentProps, ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, View, type ViewProps } from 'react-native';
import { alerts } from './native';
import { Text } from './typography';
import { useLabel } from './language';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const colors = {
  brand: '#38B6FF',
  brandDark: '#005EA8',
  brandSoft: '#E7F4FF',
  brandInk: '#041C33',
  secondary: '#A8C5D3',
  accent: '#91B2C1',
  ink: '#203541',
  muted: '#526775',
  outline: '#D8E3EE',
  surface: '#F5F8FC',
};

export type IconName = ComponentProps<typeof Feather>['name'];

export function Icon({ name, size = 20, color = colors.ink }: { name: IconName; size?: number; color?: string }) {
  return <Feather name={name} size={size} color={color} accessible={false} />;
}

const NativeAppIcon = alerts.supported
  ? requireNativeView<ViewProps & { sourcePackage: string }>('PriorityAlerts')
  : null;

export function AppIcon({ source, size = 36 }: { source: string; size?: number }) {
  if (!NativeAppIcon) return <Icon name="grid" size={size} color={colors.muted} />;
  return (
    <NativeAppIcon
      sourcePackage={source}
      style={{ width: size, height: size }}
      accessible={false}
      pointerEvents="none"
    />
  );
}

export function Button({
  label, icon, onPress, variant = 'primary', disabled,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  variant?: 'primary' | 'quiet' | 'danger';
  disabled?: boolean;
}) {
  const localize=useLabel();
  const appearance = variant === 'primary'
    ? 'bg-brand border-brand'
    : variant === 'danger' ? 'bg-card border-outline' : 'bg-brand-soft border-brand-soft';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      className={`min-h-12 flex-row items-center justify-center gap-2 rounded-2xl border px-4 py-3 active:opacity-75 ${appearance} ${disabled ? 'opacity-50' : ''}`}
    >
      {icon && <Icon name={icon} size={17} color={variant === 'danger' ? '#a3332c' : colors.brandInk} />}
      <Text className={`text-center text-sm font-bold ${variant === 'danger' ? 'text-[#a3332c]' : 'text-brand-ink'}`}>
        {localize(label)}
      </Text>
    </Pressable>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View className="overflow-hidden rounded-[22px] border border-outline bg-card">{children}</View>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  const localize=useLabel();
  return <Text accessibilityRole="header" className="mb-2.5 ml-1 text-base font-bold text-ink">{typeof children==='string'?localize(children):children}</Text>;
}

export function Empty({ icon, title, detail }: { icon: IconName; title: string; detail: string }) {
  return (
    <Card>
      <View className="items-center gap-3 px-6 py-10">
        <View className="size-12 items-center justify-center rounded-2xl bg-brand-soft">
          <Icon name={icon} color={colors.brandDark} />
        </View>
        <Text className="text-center text-lg font-bold text-ink">{title}</Text>
        <Text className="max-w-72 text-center text-sm leading-5 text-muted">{detail}</Text>
      </View>
    </Card>
  );
}

export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="slide" statusBarTranslucent onRequestClose={close}>
      <KeyboardAvoidingView className="flex-1 justify-end" behavior="height">
        <Pressable className="absolute inset-0 bg-black/40" accessibilityLabel="Close" onPress={close} />
        <View
          accessibilityViewIsModal
          className="max-h-[90%] rounded-t-[28px] bg-surface pt-3"
          style={{ paddingBottom: Math.max(18, insets.bottom) }}
        >
          <View className="mb-1 h-1 w-9 self-center rounded-full bg-outline" />
          <View className="flex-row items-center justify-between gap-4 px-5 pb-3 pt-4">
            <Text accessibilityRole="header" className="flex-1 text-xl font-extrabold text-ink">{title}</Text>
            <Pressable
              onPress={close}
              accessibilityRole="button"
              accessibilityLabel="Close"
              className="size-10 items-center justify-center rounded-full bg-card active:opacity-70"
            >
              <Icon name="x" size={19} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8 }}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function dateLabel(milliseconds: number) {
  const date = new Date(milliseconds);
  const day = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${day} · ${time}`;
}
