import { useEffect, useState } from 'react';
import { Alert, BackHandler, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as Updates from 'expo-updates';
import { backupName, makeBackup, planRestore, readBackup } from './backupFile';
import { Button, useColors } from './ui';

// Android refuses the top folder and Download, so open the picker in Documents.
const DOCUMENTS = 'content://com.android.externalstorage.documents/document/primary%3ADocuments';
const cancelled = e => /cancel/i.test(`${e?.code} ${e?.message}`);

export default function Backup({ verses, lastBackup, onBackedUp, onRestore, onClose }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
    return () => sub.remove();
  });

  const run = (job, failed) => async () => {
    setBusy(true);
    try { await job(); } catch (e) {
      if (!cancelled(e)) { console.warn(e); Alert.alert(failed, 'Your verses are still safe in the app.'); }
    }
    setBusy(false);
  };

  const save = run(async () => {
    const folder = await Directory.pickDirectoryAsync(DOCUMENTS);
    const file = folder.createFile(backupName(), 'text/plain');
    const content = makeBackup(verses);
    await file.write(content);
    // Read it back, so we never claim a backup that was not really written.
    if (await file.text() !== content) throw new Error('Backup file is incomplete');
    await onBackedUp();
    Alert.alert('Backup saved', `${verses.length} ${verses.length === 1 ? 'verse' : 'verses'} saved in ${file.name}`);
  }, 'Could not save the backup there. Try another folder.');

  const send = run(async () => {
    const file = new File(Paths.cache, backupName());
    file.create({ overwrite: true });
    await file.write(makeBackup(verses));
    await Sharing.shareAsync(file.uri, { mimeType: 'text/plain', dialogTitle: 'Send backup' });
    // Android does not tell us whether it was sent, so ask.
    Alert.alert('Did you send the backup?', '', [
      { text: 'No', style: 'cancel' },
      { text: 'Yes, sent', onPress: onBackedUp },
    ]);
  }, 'Could not send the backup.');

  const restore = run(async () => {
    const picked = await File.pickFileAsync({ mimeTypes: '*/*' });
    if (picked.canceled) return;
    let incoming;
    try { incoming = readBackup(await picked.result.text()); } catch {
      return Alert.alert('That is not a backup file from this app', 'Nothing was changed.');
    }
    const plan = planRestore(verses, incoming);
    if (!plan.save.length) return Alert.alert('All verses in that file are already here');
    if (await onRestore(plan.save)) Alert.alert('Restored', `${plan.added} added, ${plan.updated} updated`);
  }, 'Could not restore that file.');

  const muted = [s.small, { color: c.muted }];
  return (
    <View style={[s.fill, { backgroundColor: c.bg }]}>
      <View style={[s.bar, { backgroundColor: c.brand, paddingTop: insets.top + 8 }]}>
        <Button title="Back" color="#fff" onPress={onClose} />
        <Text style={s.title} accessibilityRole="header">Backup and restore</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 24 }}>
        <Text style={[s.text, { color: c.ink }]}>
          Your verses are stored on this phone. Keep a backup somewhere else too, such as Google Drive or WhatsApp, in case the phone is lost or the app is removed.
        </Text>
        <Text style={muted}>{lastBackup ? `Last backup: ${new Date(lastBackup).toLocaleString()}` : 'You have not made a backup on this phone yet.'}</Text>
        <Button title="Send backup to WhatsApp or Drive" kind="primary" onPress={send} disabled={busy || !verses.length} />
        <Button title="Save backup to a folder" kind="outline" onPress={save} disabled={busy || !verses.length} />
        <Button title="Restore from a file" kind="outline" onPress={restore} disabled={busy} />
        <Text style={muted}>Restoring adds the verses from the file. It does not delete verses already here.</Text>
        <Text style={muted}>App version {Updates.runtimeVersion || 'development'}{Updates.createdAt ? `, updated ${Updates.createdAt.toLocaleString()}` : ''}</Text>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingBottom: 8 },
  title: { color: '#fff', fontSize: 18, fontWeight: '700' },
  text: { fontSize: 17, lineHeight: 26 },
  small: { fontSize: 15, lineHeight: 22 },
});
