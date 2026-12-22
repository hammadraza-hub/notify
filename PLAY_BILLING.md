# Priority Alerts Premium

The Android application ID is `notify.notificationassist.alertapp`. The local APK and AAB use the project's debug signing configuration. Use a protected production upload key and a new version code for a Play release. Keep signing files and credentials out of the repository.

## One-time product in Google Play Console

1. In the matching Play Console app, open Monetize with Play → Products → One-time products. Complete the payments profile if Google requires it.
2. Create product ID `premium_personalization` with the title **Priority Alerts Premium**. Use one permanent, non-consumable **Buy** option with purchase option ID `buy`. Use a standard purchase without a rental, pre-order, subscription, trial or promotional offer.
3. Set the US price to **USD 0.99**. Review regional prices, availability and taxes, then activate the purchase option for the intended markets. The app cannot set the store price. It uses Play's formatted checkout price and disables US-dollar checkout if the amount differs from 990000 micros.
4. Disclose the optional paid features in the store listing. Suggested description follows.

> One payment unlocks Mint and Lilac color themes and Aurora and Harbor alert tones. No subscription. Monitoring, follow-ups, history, default colors and the original sound remain free.

## Testing before release

- Add a license tester in Play Console. Use the correct Play account and a test payment method. A signed internal test release can also be used. Never make a real charge to verify the integration.
- In Settings → Premium, compare the displayed localized price with Play's checkout. Cancel, decline and use a delayed test method. Pending or failed payments must keep premium controls locked.
- Approve a test purchase. Check the acknowledgement in Play Console, both themes, both sounds, and the original defaults. Test message alerts and full-screen alarms separately. Android notification channel overrides and Do Not Disturb still apply.
- Reopen the app, restore on a second device with the same account, then refund and revoke the test purchase. Verify the next successful ownership refresh returns to the free defaults.
- Test offline behavior and connection recovery. A failed query keeps previously known access. A successful query with no active purchase clears it.

## Verification boundary

The client checks current Google Play Billing ownership, package, product, state and token presence, then acknowledges purchases without consuming them. Acknowledgement retries run in the app and on subsequent successful ownership checks. This project has no independent receipt verification server. For stronger protection and reliable acknowledgement while the app is closed, use a secure backend with the Google Play Developer API, an idempotent token ledger and real-time developer notifications. Never ship service account keys in the app.

[Payments policy](https://support.google.com/googleplay/android-developer/answer/9858738) · [Billing integration](https://developer.android.com/google/play/billing/integrate) · [Security](https://developer.android.com/google/play/billing/security) · [Testing](https://developer.android.com/google/play/billing/test)
