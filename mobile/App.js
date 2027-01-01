import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, FlatList, Linking, ScrollView, Share, StyleSheet, Text, TextInput, ToastAndroid, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Clipboard from 'expo-clipboard';
import { useIncomingShare } from 'expo-sharing';
import * as Updates from 'expo-updates';
import * as db from './lib/db';
import { findVerses } from './lib/search';
import { splitReference } from './lib/reference';
import { tagColors } from './lib/tagColors';
import { Button, Tag, useColors } from './lib/ui';
import Editor from './lib/Editor';
import Backup from './lib/BackupScreen';
import SyncScreen from './lib/SyncScreen';
import { createSync, SYNC_LABEL } from './lib/sync';

const REMIND_AFTER = 10;
const BLANK = { text: '', ref: '', tags: '' };

// Syncing talks to the screen through these two, set by Main below.
const screenHooks = { status: () => {}, change: () => {} };
const sync = createSync({ store: db.syncStore,
  onStatus: s => screenHooks.status(s), onChange: () => screenHooks.change() });

const toast = m => ToastAndroid.show(m, ToastAndroid.SHORT);
const asMessage = v => (v.ref ? `${v.text}\n\n– ${v.ref}` : v.text);
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;

export default function App() {
  return <SafeAreaProvider><StatusBar style="light" /><Main /></SafeAreaProvider>;
}

function Main() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [verses, setVerses] = useState(null);
  const [failed, setFailed] = useState(false);
  const [changes, setChanges] = useState(0);
  const [lastBackup, setLastBackup] = useState(0);
  const [draft, setDraft] = useState(BLANK);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState({ type: 'all' });
  const [screen, setScreen] = useState('list'); // list | new | edit | backup | sync
  const [editing, setEditing] = useState(null); // { verse, original, fields }
  const [syncStatus, setSyncStatus] = useState({ state: 'off' });
  const { isUpdatePending } = Updates.useUpdates();

  const start = useCallback(async () => {
    try {
      const meta = await db.getMeta();
      setChanges(meta.changes || 0);
      setLastBackup(meta.lastBackup || 0);
      setDraft({ ...BLANK, ...meta.draft });
      setVerses(await db.loadVerses());
    } catch (e) { console.warn(e); setFailed(true); }
  }, []);
  useEffect(() => { start(); }, [start]);

  // Sync when the app opens, when it comes back to the front, and every two minutes while open.
  const ready = verses !== null;
  useEffect(() => {
    if (!ready) return;
    screenHooks.status = setSyncStatus;
    screenHooks.change = () => db.loadVerses().then(setVerses).catch(console.warn);
    sync.run();
    const sub = AppState.addEventListener('change', s => { if (s === 'active') sync.run(); });
    const timer = setInterval(() => { if (AppState.currentState === 'active') sync.run(); }, 120000);
    return () => { sub.remove(); clearInterval(timer); };
  }, [ready]);

  // Every change to saved verses goes through here. True only when it is really stored.
  const commit = async (job, count, message) => {
    try {
      await job();
      setVerses(await db.loadVerses());
    } catch (e) {
      console.warn(e);
      toast('Could not save. Your phone storage may be full.');
      return false;
    }
    sync.soon();
    if (count) {
      setChanges(changes + count);
      db.setMeta('changes', changes + count).catch(console.warn);
    }
    if (message) toast(message);
    return true;
  };

  const changeDraft = d => { setDraft(d); db.setMeta('draft', d).catch(console.warn); };

  // Text shared into the app from WhatsApp or a browser.
  const { sharedPayloads, clearSharedPayloads } = useIncomingShare();
  const waiting = useRef(false);
  useEffect(() => {
    const shared = sharedPayloads.filter(p => p.shareType === 'text' || p.shareType === 'url').map(p => p.value).join('\n\n').trim();
    if (!shared || !verses) return;
    if (screen === 'edit') { // do not disturb an edit; it opens afterwards
      if (!waiting.current) toast('Finish this edit, then the shared verse will open');
      waiting.current = true;
      return;
    }
    waiting.current = false;
    clearSharedPayloads();
    const text = draft.text.trim() ? `${draft.text.trim()}\n\n${shared}` : shared;
    changeDraft({ ...draft, text, ...(!draft.ref.trim() && splitReference(text)) });
    setScreen('new');
  }, [sharedPayloads, verses, screen]);

  const allTags = useMemo(() => [...new Set((verses || []).flatMap(v => v.tags))].sort((a, b) => a.localeCompare(b, 'ml')), [verses]);
  const colors = useMemo(() => tagColors(verses || []), [verses]);
  const list = useRef(null);
  const active = filter.type === 'tag' && !allTags.includes(filter.tag) ? { type: 'all' } : filter;
  const shown = useMemo(() => findVerses(verses || [], query, active), [verses, query, active.type, active.tag]);

  if (failed) return <Notice text="Could not open your saved verses. They have not been deleted." action="Try again" onPress={() => { setFailed(false); start(); }} />;
  if (!verses) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  if (screen === 'new') {
    return <Editor isNew fields={draft} original={BLANK} onChange={changeDraft} allTags={allTags} colors={colors} onClose={() => setScreen('list')}
      onSave={async v => {
        const now = Date.now();
        const ok = await commit(() => db.saveVerse({ id: newId(), fav: false, created: now, ...v }), 1, 'Verse saved');
        if (ok) { changeDraft(BLANK); setQuery(''); setFilter({ type: 'all' }); setScreen('list'); }
        return ok;
      }} />;
  }
  if (screen === 'edit') {
    return <Editor fields={editing.fields} original={editing.original} allTags={allTags} colors={colors} onClose={() => setScreen('list')}
      onChange={fields => setEditing({ ...editing, fields })}
      onSave={async v => {
        const ok = await commit(() => db.saveVerse({ ...editing.verse, ...v }), 1, 'Verse saved');
        if (ok) setScreen('list');
        return ok;
      }} />;
  }
  if (screen === 'backup') {
    return <Backup verses={verses} lastBackup={lastBackup} onClose={() => setScreen('list')}
      onRestore={list => commit(() => db.restoreVerses(list), 0)}
      onBackedUp={async () => {
        const now = Date.now();
        setChanges(0); setLastBackup(now);
        await db.setMeta('changes', 0); await db.setMeta('lastBackup', now);
      }} />;
  }

  if (screen === 'sync') return <SyncScreen sync={sync} status={syncStatus} onClose={() => setScreen('list')} />;

  const edit = v => {
    const fields = { text: v.text, ref: v.ref, tags: v.tags.join(', ') };
    setEditing({ verse: v, original: fields, fields });
    setScreen('edit');
  };
  const remove = v => Alert.alert('Delete this verse?', v.ref || v.text.slice(0, 80), [
    { text: 'Keep', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => commit(() => db.deleteVerse(v.id), 1, 'Verse deleted') },
  ]);
  const favourite = v => commit(() => db.saveVerse({ ...v, fav: !v.fav }), 1);
  const copy = async v => { await Clipboard.setStringAsync(asMessage(v)); toast('Verse copied'); };
  const whatsapp = v => Linking.openURL(`whatsapp://send?text=${encodeURIComponent(asMessage(v))}`)
    .catch(() => Share.share({ message: asMessage(v) })); // WhatsApp not installed: show the normal share menu

  const chip = (title, f) => <Button key={title + f.type} title={title} kind="chip" onPress={() => setFilter(f)}
    selected={active.type === f.type && active.tag === f.tag} />;

  const isTag = t => active.type === 'tag' && active.tag === t;
  // Choosing the same tag again shows everything.
  const chooseTag = t => {
    setFilter(isTag(t) ? { type: 'all' } : { type: 'tag', tag: t });
    list.current?.scrollToOffset({ offset: 0, animated: false });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={[s.header, { backgroundColor: c.brand, paddingTop: insets.top + 8 }]}>
        <View style={s.headRow}>
          <Text style={s.title} accessibilityRole="header">വചനം</Text>
          <View style={s.headButtons}>
            <Button title={SYNC_LABEL[syncStatus.state]} label={`Sync: ${SYNC_LABEL[syncStatus.state]}`} color="#fff" style={s.backup} onPress={() => setScreen('sync')} />
            <Button title="Backup" color="#fff" style={s.backup} onPress={() => setScreen('backup')} />
          </View>
        </View>
        <TextInput style={[s.search, { backgroundColor: c.card, color: c.ink }]} value={query} onChangeText={setQuery}
          placeholder="Search word, book or tag" placeholderTextColor={c.muted} accessibilityLabel="Search verses" />
      </View>

      {isUpdatePending && <Banner text="A new version of the app is ready." action="Restart" onPress={() => Updates.reloadAsync()} />}
      {syncStatus.state === 'reconnect' && <Banner text="Syncing has stopped." action="Connect again" onPress={() => setScreen('sync')} />}
      {changes >= REMIND_AFTER && syncStatus.state !== 'idle' && syncStatus.state !== 'syncing' && <Banner text={`${changes} changes are not backed up yet.`} action="Back up" onPress={() => setScreen('backup')} />}

      {verses.length > 0 && (
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.chips}>
            {chip('All', { type: 'all' })}
            {chip('★ Favourites', { type: 'fav' })}
            {allTags.map(t => <Tag key={`tag ${t}`} title={t} color={colors.get(t)} selected={isTag(t)}
              count={verses.filter(v => v.tags.includes(t)).length} onPress={() => chooseTag(t)} />)}
          </ScrollView>
        </View>
      )}

      <FlatList ref={list} data={shown} keyExtractor={v => v.id} keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 100 }}
        ListHeaderComponent={verses.length ? <Text style={[s.count, { color: c.muted }]}>
          {shown.length === verses.length ? `${verses.length} ${verses.length === 1 ? 'verse' : 'verses'}` : `${shown.length} of ${verses.length} verses`}
        </Text> : null}
        ListEmptyComponent={<Text style={[s.empty, { color: c.ink }]}>
          {!verses.length ? 'No verses yet. Copy a verse, then tap “Add verse” and paste it. If you have a backup file, tap “Backup” to restore it.'
            : active.type === 'fav' && !query ? 'No favourites yet. Tap ☆ on a verse to keep it here.'
            : 'No verses match. Try a shorter word, or choose “All”.'}
        </Text>}
        renderItem={({ item: v }) => (
          <View style={[s.card, { backgroundColor: c.card, borderColor: c.line }]}>
            <View style={s.top}>
              <Text selectable style={[s.ref, { color: c.action }]}>{v.ref}</Text>
              <Button title={v.fav ? '★' : '☆'} label={v.fav ? 'Remove from favourites' : 'Add to favourites'} color={c.star} style={s.star} textStyle={s.starText} onPress={() => favourite(v)} />
            </View>
            <Text selectable style={[s.verse, { color: c.ink }]}>{v.text}</Text>
            {v.tags.length > 0 && <View style={s.tags}>
              {v.tags.map(t => <Tag key={t} small title={t} color={colors.get(t)} selected={isTag(t)} onPress={() => chooseTag(t)} />)}
            </View>}
            <View style={[s.actions, { borderColor: c.line }]}>
              <Button title="Copy" style={s.action} onPress={() => copy(v)} />
              <Button title="WhatsApp" style={s.action} onPress={() => whatsapp(v)} />
              <Button title="Edit" style={s.action} onPress={() => edit(v)} />
              <Button title="Delete" color={c.danger} style={s.action} onPress={() => remove(v)} />
            </View>
          </View>
        )} />

      <Button title="+ Add verse" kind="primary" style={[s.add, { bottom: insets.bottom + 18 }]} onPress={() => setScreen('new')} />
    </View>
  );
}

function Banner({ text, action, onPress }) {
  const c = useColors();
  return (
    <View style={[s.banner, { backgroundColor: c.card, borderColor: c.star }]}>
      <Text style={[s.bannerText, { color: c.ink }]}>{text}</Text>
      <Button title={action} color={c.action} onPress={onPress} />
    </View>
  );
}

function Notice({ text, action, onPress }) {
  const c = useColors();
  return (
    <View style={[s.notice, { backgroundColor: c.bg }]}>
      <Text style={[s.empty, { color: c.ink }]}>{text}</Text>
      <Button title={action} kind="primary" onPress={onPress} />
    </View>
  );
}

const s = StyleSheet.create({
  header: { paddingHorizontal: 16, paddingBottom: 14 },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  title: { color: '#fff', fontSize: 26, lineHeight: 42, fontWeight: '700' },
  headButtons: { flexDirection: 'row', gap: 8 },
  backup: { borderWidth: 1, borderColor: '#ffffff99' },
  search: { minHeight: 48, borderRadius: 12, paddingHorizontal: 16, fontSize: 17 },
  chips: { gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  count: { fontSize: 15, marginVertical: 10 },
  card: { borderWidth: 1, borderRadius: 16, paddingTop: 8, paddingHorizontal: 18, paddingBottom: 4, marginBottom: 14 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  star: { minWidth: 46, paddingHorizontal: 0, marginRight: -12 },
  starText: { fontSize: 24, lineHeight: 30 },
  verse: { fontSize: 20, lineHeight: 36 },
  ref: { flex: 1, fontSize: 17, lineHeight: 28, fontWeight: '700', marginTop: 9 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 14, marginHorizontal: -18, paddingHorizontal: 8, paddingTop: 2, borderTopWidth: 1 },
  action: { paddingHorizontal: 10 },
  add: { position: 'absolute', right: 16, minHeight: 56, paddingHorizontal: 22, elevation: 5 },
  empty: { fontSize: 17, lineHeight: 27, textAlign: 'center', padding: 24 },
  banner: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 8, marginHorizontal: 16, marginTop: 12, paddingLeft: 14 },
  bannerText: { flex: 1, fontSize: 16, lineHeight: 23 },
  notice: { flex: 1, justifyContent: 'center', padding: 24 },
});
