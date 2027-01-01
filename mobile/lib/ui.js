import { Pressable, StyleSheet, Text, useColorScheme } from 'react-native';

const light = { bg: '#eef3f2', card: '#ffffff', ink: '#14211f', muted: '#536562', line: '#cbd8d5', brand: '#0f4c4a',
  action: '#0f4c4a', onAction: '#ffffff', soft: '#dbe8e5', star: '#a86400', danger: '#a82a1d' };
const dark = { bg: '#0e1716', card: '#182523', ink: '#e9f1ef', muted: '#9db0ac', line: '#30423f', brand: '#0b3836',
  action: '#8ad0c6', onAction: '#062321', soft: '#243836', star: '#f2b84b', danger: '#ff9a8c' };
export const useColors = () => (useColorScheme() === 'dark' ? dark : light);

export function Button({ title, onPress, kind = 'plain', color, style, disabled, selected, label }) {
  const c = useColors();
  const filled = kind === 'primary' || (kind === 'chip' && selected);
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!selected }}
      android_ripple={{ color: '#88888844' }}
      style={[s.button, kind === 'chip' && { backgroundColor: c.soft, borderRadius: 22 },
        kind === 'outline' && { borderWidth: 1, borderColor: c.line },
        filled && { backgroundColor: c.action }, disabled && { opacity: 0.45 }, style]}>
      <Text style={[s.label, { color: color || (filled ? c.onAction : c.ink) }, kind === 'primary' && { fontWeight: '700' }]}>{title}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  button: { minHeight: 46, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  label: { fontSize: 16, lineHeight: 25 },
});
