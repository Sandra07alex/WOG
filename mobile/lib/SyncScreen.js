import { useEffect, useState } from 'react';
import { Alert, BackHandler, KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { SYNC_TEXT } from './sync';
import { Button, useColors } from './ui';

export default function SyncScreen({ sync, status, onClose }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [link, setLink] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  });

  const go = job => async () => {
    setBusy(true); setError('');
    try { await job(); } catch (e) { setError(e.code ? e.message : 'Something went wrong. Try again.'); }
    setBusy(false);
  };
  const connect = go(async () => { await sync.connect(link, code); setLink(''); setCode(''); });
  const copy = go(async () => {
    await Clipboard.setStringAsync(await sync.connectionText());
    Alert.alert('Connection copied', 'Paste it in the Link box on your other device. Keep it private: anyone who has it can see and change your verses.');
  });
  const disconnect = () => Alert.alert('Disconnect?', 'Your verses stay on this phone and in the sheet, but they will stop syncing.', [
    { text: 'Cancel', style: 'cancel' }, { text: 'Disconnect', onPress: go(() => sync.disconnect()) }]);

  const connected = status.state !== 'off' && status.state !== 'reconnect';
  const input = [s.input, { backgroundColor: c.card, borderColor: c.muted, color: c.ink }];
  const text = [s.text, { color: c.ink }];
  const problem = !!error && <Text accessibilityLiveRegion="assertive" style={[s.error, { color: c.danger }]}>{error}</Text>;
  return (
    <KeyboardAvoidingView behavior="padding" style={[s.fill, { backgroundColor: c.bg }]}>
      <View style={[s.bar, { backgroundColor: c.brand, paddingTop: insets.top + 8 }]}>
        <Button title="Back" color="#fff" onPress={onClose} />
        <Text style={s.title} accessibilityRole="header">Sync with Google Sheet</Text>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 24 }}>
        {connected ? <>
          <Text style={text} accessibilityLiveRegion="polite">{status.message || SYNC_TEXT[status.state]}</Text>
          {problem}
          <Button title="Sync now" kind="primary" onPress={() => sync.run()} disabled={status.state === 'syncing'} />
          <Button title="Copy connection for another device" kind="outline" onPress={copy} disabled={busy} />
          <Button title="Disconnect" kind="outline" onPress={disconnect} disabled={busy} />
        </> : <>
          <Text style={text}>{status.message || 'Connect your own Google Sheet to keep the same verses on your phone and computer. Verses already on this phone will be added to the sheet.'}</Text>
          <TextInput style={input} value={link} onChangeText={setLink} placeholder="Link (ends with /exec)" placeholderTextColor={c.muted}
            accessibilityLabel="Link" keyboardType="url" autoCapitalize="none" autoCorrect={false} />
          <TextInput style={input} value={code} onChangeText={setCode} placeholder="Private code" placeholderTextColor={c.muted}
            accessibilityLabel="Private code" autoCapitalize="none" autoCorrect={false} />
          {problem}
          <Button title={busy ? 'Connecting…' : 'Connect'} kind="primary" onPress={connect} disabled={busy} />
          <Text style={[s.small, { color: c.muted }]}>Already connected another device? Tap “Copy connection” there and paste it in the Link box. You can then leave the code empty.</Text>
        </>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingBottom: 8 },
  title: { color: '#fff', fontSize: 18, fontWeight: '700' },
  text: { fontSize: 17, lineHeight: 26 },
  small: { fontSize: 15, lineHeight: 22 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 17, minHeight: 50 },
  error: { fontSize: 16, lineHeight: 23, fontWeight: '600' },
});
