import { createContext, useContext } from 'react';
import { Text as NativeText, TextInput as NativeTextInput, type TextProps, type TextInputProps } from 'react-native';

export const FontReadyContext = createContext(false);

function textFamily(className?: string): string {
  if (className?.includes('font-extrabold') || className?.includes('font-bold')) return 'JosefinSans_700Bold';
  if (className?.includes('font-semibold')) return 'JosefinSans_600SemiBold';
  if (className?.includes('font-medium')) return 'JosefinSans_500Medium';
  return 'JosefinSans_400Regular';
}

export function Text({ className, style, ...props }: TextProps & { className?: string }) {
  const ready = useContext(FontReadyContext);
  return <NativeText {...props} className={className}
    style={[ready ? { fontFamily: textFamily(className) } : null, style]} />;
}

export function TextInput({ style, ...props }: TextInputProps & { className?: string }) {
  const ready = useContext(FontReadyContext);
  return <NativeTextInput {...props}
    style={[ready ? { fontFamily: 'JosefinSans_400Regular' } : null, style]} />;
}
