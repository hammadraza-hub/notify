import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, Share, View } from 'react-native';
import { alerts } from './native';
import { Text, TextInput } from './typography';
import { Button, Card, Icon, Sheet, colors } from './ui';

export function ReviewSheet({ initial, close }: {
  initial: { rating: number; comment: string };
  close: () => void;
}) {
  const [rating, setRating] = useState(initial.rating);
  const [comment, setComment] = useState(initial.comment);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (saving || !rating) return;
    setSaving(true);
    setError('');
    try {
      await alerts.saveReview(rating, comment.trim());
      setSaved(true);
    } catch {
      setError('Could not save your review. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function share() {
    setError('');
    try {
      await Share.share({ message: [`Priority Alerts · ${rating}/5`, comment.trim()].filter(Boolean).join('\n') });
    } catch {
      setError('Could not open sharing options.');
    }
  }

  return (
    <Sheet title="Rate Priority Alerts" close={() => { if (!saving) close(); }}>
      <View className="gap-3">
        <Card>
          <View className="items-center gap-3 px-3 py-5">
            <View className="size-12 items-center justify-center rounded-2xl bg-brand-soft">
              <Icon name={saved ? 'check' : 'zap'} size={24} color={colors.brandDark} />
            </View>
            <Text accessibilityLiveRegion="polite" className="text-center text-xl font-bold text-ink">
              {saved ? 'Thanks for your feedback!' : 'How was your experience?'}
            </Text>
            <View className="w-full max-w-[300px] flex-row justify-center" accessibilityRole="radiogroup">
              {[1, 2, 3, 4, 5].map(value => (
                <Pressable key={value} accessibilityRole="radio" accessibilityLabel={`${value} out of 5 stars`}
                  accessibilityState={{ checked: rating === value, disabled: saving || saved }}
                  disabled={saving || saved} onPress={() => setRating(value)}
                  className="min-h-12 flex-1 items-center justify-center active:opacity-60">
                  <Ionicons name={value <= rating ? 'star' : 'star-outline'} size={34}
                    color={value <= rating ? '#E69A00' : colors.muted} accessible={false} />
                </Pressable>
              ))}
            </View>
            <Text className="text-center text-sm text-muted">
              {saved ? 'Review saved on this phone.' : 'Your review stays on this phone unless you share it.'}
            </Text>
          </View>
        </Card>
        {!saved && (
          <TextInput value={comment} onChangeText={setComment} multiline maxLength={500} editable={!saving}
            accessibilityLabel="Optional feedback" placeholder="Tell us more (optional)" placeholderTextColor={colors.muted}
            textAlignVertical="top" className="min-h-24 rounded-2xl border border-outline bg-card px-4 py-3 text-base text-ink" />
        )}
        {error ? <Text accessibilityRole="alert" className="text-sm text-caution">{error}</Text> : null}
        {saved ? (
          <>
            <Button label="Done" onPress={close} />
            <Button label="Share review" variant="quiet" icon="share-2" onPress={share} />
          </>
        ) : (
          <>
            <Button label="Save review" disabled={saving || !rating} onPress={save} />
            <Button label={initial.rating ? 'Cancel' : 'Not now'} variant="quiet" disabled={saving} onPress={close} />
          </>
        )}
      </View>
    </Sheet>
  );
}
