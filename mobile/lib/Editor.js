import { useEffect, useState } from 'react';
import { Alert, BackHandler, KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { splitTags } from './search';
import { splitReference } from './reference';
import { STARTER_TAGS } from './tagColors';
import { Button, Tag, useColors } from './ui';

// Moves a reference at the end of the verse into its own box, unless that box is already filled.
const withReference = fields => ({ ...fields, ...(!fields.ref.trim() && splitReference(fields.text)) });

// `fields` is { text, ref, tags } as typed. The parent owns it, so a new verse can be kept as a draft.
export default function Editor({ isNew, fields, original, onChange, allTags, colors, onSave, onClose }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const close = () => {
    const changed = !isNew && ['text', 'ref', 'tags'].some(k => fields[k] !== original[k]);
    if (!changed) return onClose();
    Alert.alert('Discard your changes?', '', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onClose },
    ]);
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => sub.remove();
  });

  const save = async () => {
    if (!fields.text.trim()) return setError('Paste or type the verse first.');
    setSaving(true);
    const { text, ref } = withReference(fields); // for a verse that was typed, not pasted
    const ok = await onSave({ text: text.trim(), ref: ref.trim(), tags: splitTags(fields.tags) });
    if (!ok) { setSaving(false); setError('Could not save. Your phone storage may be full.'); }
  };

  const tags = splitTags(fields.tags);
  const input = [s.input, { backgroundColor: c.card, borderColor: c.muted, color: c.ink }];
  const label = [s.label, { color: c.ink }];
  // Many letters at once means a paste.
  const changeText = text => {
    setError('');
    const next = { ...fields, text };
    onChange(text.length - fields.text.length >= 10 ? withReference(next) : next);
  };
  const set = k => v => { setError(''); onChange({ ...fields, [k]: v }); };

  return (
    <KeyboardAvoidingView behavior="padding" style={[s.fill, { backgroundColor: c.bg }]}>
      <View style={[s.bar, { backgroundColor: c.brand, paddingTop: insets.top + 8 }]}>
        <Button title="Cancel" color="#fff" onPress={close} />
        <Text style={s.title} accessibilityRole="header">{isNew ? 'Add verse' : 'Edit verse'}</Text>
        <Button title="Save" color="#fff" style={s.save} onPress={save} disabled={saving} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}>
        {!!error && <Text accessibilityLiveRegion="assertive" style={[s.error, { color: c.danger }]}>{error}</Text>}
        <Text style={label}>Verse</Text>
        <TextInput style={[input, s.verse]} multiline textAlignVertical="top" value={fields.text} onChangeText={changeText}
          placeholder="Paste the verse here, with its reference" placeholderTextColor={c.muted} accessibilityLabel="Verse" autoFocus={!fields.text} />
        <Text style={label}>Reference</Text>
        <TextInput style={input} value={fields.ref} onChangeText={set('ref')} placeholder="യോഹന്നാൻ 3:16"
          placeholderTextColor={c.muted} accessibilityLabel="Reference" />
        <Text style={label}>Tags, separated by commas</Text>
        <TextInput style={input} value={fields.tags} onChangeText={set('tags')} placeholder="വിശ്വാസം, സമാധാനം"
          placeholderTextColor={c.muted} accessibilityLabel="Tags" />
        <View style={s.chips}>
          {[...new Set([...allTags, ...STARTER_TAGS])].slice(0, 15).map(t => {
            const on = tags.includes(t);
            return <Tag key={t} title={t} color={colors.get(t)} selected={on}
              onPress={() => set('tags')((on ? tags.filter(x => x !== t) : [...tags, t]).join(', '))} />;
          })}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, paddingBottom: 8 },
  title: { color: '#fff', fontSize: 18, fontWeight: '700' },
  save: { borderWidth: 1, borderColor: '#ffffff99' },
  label: { fontSize: 16, fontWeight: '600', marginTop: 14, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 17, minHeight: 50 },
  verse: { minHeight: 180, fontSize: 19, lineHeight: 33 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  error: { fontSize: 16, fontWeight: '600' },
});
