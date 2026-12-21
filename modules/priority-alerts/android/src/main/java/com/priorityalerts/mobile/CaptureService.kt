package com.priorityalerts.mobile

import android.app.Notification
import android.content.Context
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import java.security.MessageDigest

class CaptureService : NotificationListenerService() {
    override fun onListenerConnected() = Runtime.connection(true)
    override fun onListenerDisconnected() = Runtime.connection(false)

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val context = applicationContext
        if (sbn.packageName == context.packageName || !Preferences(context).watches(sbn.packageName)) return
        val entry = runCatching { extract(sbn) }.getOrNull() ?: return
        Runtime.worker.execute {
            try {
                capture(context, entry)
            } catch (_: Exception) {
                Log.w("PriorityAlerts", "A notification could not be saved")
            }
        }
    }

    private fun extract(sbn: StatusBarNotification): Incoming? {
        val notification = sbn.notification
        val ignored = Notification.FLAG_GROUP_SUMMARY or Notification.FLAG_ONGOING_EVENT
        if (notification.flags and ignored != 0 ||
            notification.category == Notification.CATEGORY_PROGRESS ||
            notification.category == Notification.CATEGORY_TRANSPORT) return null

        val extras = notification.extras
        val messaging = if (extras.containsKey(Notification.EXTRA_MESSAGES)) {
            runCatching {
                (Notification.Builder.recoverBuilder(applicationContext, notification).style
                    as? Notification.MessagingStyle)
            }.getOrNull()
        } else null
        val message = messaging?.messages?.lastOrNull()
        @Suppress("DEPRECATION")
        val sender = if (Build.VERSION.SDK_INT >= 28) message?.senderPerson?.name else message?.sender
        val title = (sender ?: extras.getCharSequence(Notification.EXTRA_TITLE)).clean(250)
        val body = (message?.text ?: extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
            ?: extras.getCharSequence(Notification.EXTRA_TEXT)).clean(4000)
        if (title.isEmpty() && body.isEmpty()) return null
        val conversationId = notification.shortcutId?.trim()?.takeIf { it.isNotEmpty() }
        val conversationName = (messaging?.conversationTitle
            ?: extras.getCharSequence(Notification.EXTRA_TITLE)).clean(250).takeIf { it.isNotEmpty() }
        return Incoming(sbn.packageName, sbn.key, title, body, sbn.postTime,
            message?.timestamp?.takeIf { it > 0 }, conversationId, conversationName)
    }

    private fun capture(context: Context, entry: Incoming) {
        val preferences = Preferences(context)
        if (!preferences.watches(entry.source)) return
        if (!RustBackend.acceptsChat(context, entry)) return
        val app = appLabel(context, entry.source)
        val match = matchingKeyword(entry.title + "\n" + entry.body, preferences.keywords)
        val hash = MessageDigest.getInstance("SHA-256").digest(
            listOf(entry.notificationKey, entry.messageTimestamp ?: "", entry.title, entry.body)
                .joinToString("\u0000").toByteArray(),
        ).joinToString("") { "%02x".format(it) }
        val store = LocalStore.get(context)
        val id = store.addHistory(entry, app, hash, match) ?: return
        if (match != null) {
            val payload = AlarmPayload("history:$id", "Urgent alert from $app", entry.source)
            val outcome = if (Alerts.postAlarm(context, payload)) "alerted" else "blocked"
            store.updateHistory(id, outcome)
        }
        Runtime.changed()
    }
}

private fun CharSequence?.clean(maxLength: Int) = this?.toString()?.trim()?.take(maxLength).orEmpty()

@Suppress("DEPRECATION")
internal fun appLabel(context: Context, name: String): String = try {
    val manager = context.packageManager
    manager.getApplicationLabel(manager.getApplicationInfo(name, 0)).toString()
} catch (_: Exception) {
    name
}
