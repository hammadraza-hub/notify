import Feather from '@expo/vector-icons/Feather';
import type { ComponentProps, ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const colors = {
  brand: '#14A800',
  brandDark: '#0D7100',
  brandSoft: '#E8F6E3',
  brandInk: '#092804',
  ink: '#172217',
  muted: '#526251',
  outline: '#DCE6D9',
  surface: '#F5F8F3',
};

export type IconName = ComponentProps<typeof Feather>['name'];

export function Icon({ name, size = 20, color = colors.ink }: { name: IconName; size?: number; color?: string }) {
  return <Feather name={name} size={size} color={color} accessible={false} />;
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
  const appearance = variant === 'primary'
    ? 'bg-brand border-brand'
    : variant === 'danger' ? 'bg-white border-outline' : 'bg-brand-soft border-brand-soft';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      className={`min-h-12 flex-row items-center justify-center gap-2 rounded-2xl border px-4 py-3 active:opacity-75 ${appearance} ${disabled ? 'opacity-50' : ''}`}
    >
      {icon && <Icon name={icon} size={17} color={variant === 'danger' ? '#a3332c' : colors.brandInk} />}
      <Text className={`text-center text-sm font-bold ${variant === 'danger' ? 'text-[#a3332c]' : 'text-brand-ink'}`}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View className="overflow-hidden rounded-[22px] border border-outline bg-white">{children}</View>;
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" className="mb-2.5 ml-1 text-base font-bold text-ink">{children}</Text>;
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
              className="size-10 items-center justify-center rounded-full bg-white active:opacity-70"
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
