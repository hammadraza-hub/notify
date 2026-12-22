import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { Text } from './typography';
import { Sheet } from './ui';

type Document = { title: string; url: string; sections: [string, string][] };

// Add the approved public HTTPS pages here. Keep the local copy available offline.
const documents: Document[] = [
  {
    title: 'Privacy Policy',
    url: '',
    sections: [
      ['Notification access', 'Android may send us sensitive notification content even in the background. With monitoring enabled, we check watched apps and chats to identify messages, save history, suppress duplicates, deliver alerts and create Follow Ups. We do not sign in to your messaging accounts or reply for you.'],
      ['Installed apps', 'We use the names, package identifiers and icons of eligible installed apps to show your monitoring choices.'],
      ['Data on this phone', 'App-private storage holds your preferences, rules, review and SQLite records. History can include source app, sender, text, time and alert result. Turn off Save message text for future entries. The app does not upload notification content to a developer server or sell it for advertising.'],
      ['Retention', 'History is pruned when opened or updated. Ordinary entries use your selected period (seven days by default) and a 2,000-entry limit. Pinned and archived entries remain until removed. Duplicate fingerprints expire after 12 seconds or 10 minutes and are pruned on new entries. Follow Ups are separate and remain until deleted.'],
      ['Your choices', 'Pause monitoring, revoke Android Notification Access, or delete History and Follow Ups separately. A device screen lock can protect access to these views. Clearing app storage removes local records and preferences. Uninstalling does not delete files you exported.'],
      ['Exports and feedback', 'A history export can include sensitive messages. A rules backup contains app selection and rule text. You choose where to save these files and where to send feedback. A cloud folder or sharing app may transfer that data under its own terms. Only export to trusted locations.'],
      ['Permissions', 'Notification posting, vibration, exact alarms and full-screen access help deliver alerts. Boot access supports rescheduling. Optional background checks can request that Android reconnect the listener.'],
      ['Google Play', 'Google handles payment and updates. We check product identifiers, purchase state and tokens for Premium. Google Play may process device metadata, app version and installed modules for updates. We do not receive your full card details. Google manages transaction records separately.'],
      ['Diagnostics', 'Backend counters are local. Automatic crash reports and usage analytics are not configured.'],
    ],
  },
  {
    title: 'Terms of Use',
    url: '',
    sections: [
      ['Using Priority Alerts', 'Use monitoring only on devices and for notifications you are authorized to access. Consider who can see your alerts and lock screen.'],
      ['Alert delivery', 'Android permissions, sound settings, battery restrictions and the source app affect delivery. Alerts may be delayed or silent. Do not rely on this app as your only emergency or safety notification system.'],
      ['Optional Premium', 'The one-time purchase unlocks extra themes and tones. Check the price shown by Google Play before confirming. Existing monitoring, history and reminder features remain free. Use Restore purchases with the same Google Play account to check ownership.'],
      ['Local records', 'Deleting records or uninstalling the app can remove local data permanently. Restoring a purchase does not restore notification history or Follow Ups.'],
    ],
  },
];

export function LegalFooter({ version }: { version: string }) {
  const [active, setActive] = useState<Document | null>(null);
  function open(doc: Document) {
    if (doc.url.startsWith('https://')) {
      void Linking.openURL(doc.url).catch(() => setActive(doc));
    } else {
      setActive(doc);
    }
  }
  return (
    <View className="mt-6 items-center border-t border-outline pt-5">
      <Text className="text-base font-medium text-muted">App version {version}</Text>
      <View className="flex-row flex-wrap justify-center">
        {documents.map(doc => (
          <Pressable key={doc.title} accessibilityRole="link" onPress={() => open(doc)}
            className="min-h-12 justify-center px-3 active:opacity-70">
            <Text className="text-base font-semibold text-brand-ink underline">{doc.title}</Text>
          </Pressable>
        ))}
      </View>
      {active && (
        <Sheet title={active.title} close={() => setActive(null)}>
          <Text className="mb-4 text-sm text-muted">Draft for review</Text>
          {active.sections.map(([heading, body]) => (
            <View key={heading} className="mb-5 gap-1">
              <Text accessibilityRole="header" className="text-lg font-bold text-ink">{heading}</Text>
              <Text className="text-base leading-6 text-ink">{body}</Text>
            </View>
          ))}
        </Sheet>
      )}
    </View>
  );
}
