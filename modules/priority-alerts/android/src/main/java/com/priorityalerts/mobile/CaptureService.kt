package com.priorityalerts.mobile

import android.app.Notification
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import java.security.MessageDigest

class CaptureService : NotificationListenerService() {
    companion object {
        private var nextRetry = 0L

        fun hasAccess(context: Context): Boolean {
            val listener = ComponentName(context, CaptureService::class.java)
            return if (Build.VERSION.SDK_INT >= 27) {
                context.getSystemService(NotificationManager::class.java).isNotificationListenerAccessGranted(listener)
            } else {
                Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners")
                    .orEmpty().split(':').mapNotNull(ComponentName::unflattenFromString).contains(listener)
            }
        }

        // Android may disconnect the listener after an update even while access is granted.
        @Synchronized fun reconnectIfNeeded(context: Context, access: Boolean) {
            if (!access || Runtime.connected || !Preferences(context).enabled) return
            val now = SystemClock.elapsedRealtime()
            if (now < nextRetry) return
            nextRetry = now + 15_000L
            try {
                NotificationListenerService.requestRebind(ComponentName(context, CaptureService::class.java))
            } catch (_: RuntimeException) {
                Log.w("PriorityAlerts", "Android declined listener reconnection")
            }
        }
    }

    override fun onListenerConnected() = Runtime.connection(true)
    override fun onListenerDisconnected() {
        Runtime.connection(false)
        reconnectIfNeeded(this, hasAccess(this))
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val context = applicationContext
        if (sbn.packageName == context.packageName || !Preferences(context).watches(sbn.packageName)) return
        val entry = try {
            extract(sbn) ?: return
        } catch (_: Exception) {
            Runtime.captureResult("Could not read notification")
            return
        }
        Runtime.worker.execute {
            try {
                capture(context, entry)
            } catch (_: Exception) {
                Runtime.captureResult("Processing error")
                Log.w("PriorityAlerts", "A notification could not be saved")
            }
        }
    }

    private fun extract(sbn: StatusBarNotification): Incoming? {
        val notification = sbn.notification
        if (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0 ||
            (notification.flags and Notification.FLAG_ONGOING_EVENT != 0 &&
                notification.category != Notification.CATEGORY_MESSAGE) ||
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
        val heading = extras.getCharSequence(Notification.EXTRA_TITLE).clean(250)
        val title = sender.clean(250).ifEmpty { heading }
        val body = message?.text.clean(4000)
            .ifEmpty { extras.getCharSequence(Notification.EXTRA_BIG_TEXT).clean(4000) }
            .ifEmpty { extras.getCharSequence(Notification.EXTRA_TEXT).clean(4000) }
            .ifEmpty { extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.lastOrNull().clean(4000) }
        if (title.isEmpty() && body.isEmpty()) {
            Runtime.captureResult("No readable notification text")
            return null
        }
        val conversationId = if (Build.VERSION.SDK_INT >= 26) {
            notification.shortcutId?.trim()?.takeIf { it.isNotEmpty() }
        } else null
        val conversationName = messaging?.conversationTitle.clean(250)
            .ifEmpty { extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE).clean(250) }
            .ifEmpty { heading }.takeIf { it.isNotEmpty() }
        return Incoming(sbn.packageName, sbn.key, title, body, sbn.postTime,
            message?.timestamp?.takeIf { it > 0 }, conversationId, conversationName)
    }

    private fun capture(context: Context, entry: Incoming) {
        val preferences = Preferences(context)
        if (!preferences.watches(entry.source)) return
        if (!RustBackend.acceptsChat(context, entry)) {
            Runtime.captureResult("Chat filter did not accept this notification")
            return
        }
        val app = appLabel(context, entry.source)
        val mode = preferences.alertMode
        val match = if (mode == AlertMode.KEYWORDS)
            matchingKeyword(entry.title + "\n" + entry.body, preferences.keywords) else null
        val hash = MessageDigest.getInstance("SHA-256").digest(
            listOf(entry.notificationKey, entry.messageTimestamp ?: "", entry.title, entry.body)
                .joinToString("\u0000").toByteArray(),
        ).joinToString("") { "%02x".format(it) }
        val store = LocalStore.get(context)
        val options=Options(context)
        val historyEntry=if(options.keepText) entry else entry.copy(title="",body="")
        val id = store.addHistory(historyEntry, app, hash, match.takeIf { options.keepText }) ?: return
        runCatching { options.follow(entry,app,store) }.onFailure { Runtime.captureResult("Could not create follow-up") }
        val filtered=(options.data.optJSONArray("alarmRules")?.length() ?: 0)>0 && !options.matches(entry,"alarmRules")
        if(options.quiet || filtered) {
            store.updateHistory(id,if(options.quiet) "quiet" else "filtered")
            Runtime.captureResult(if(options.quiet) "Saved during quiet hours" else "Saved outside alarm rules")
        } else if (!mode.shouldAlert(match)) {
            Runtime.captureResult(if (mode == AlertMode.HISTORY) "Saved to History · History only"
                else "Saved to History · No urgent keyword")
        } else {
            val payload = AlarmPayload("history:$id", "Urgent alert from $app", entry.source)
            val outcome = if (Alerts.postAlarm(context, payload)) "alerted" else "blocked"
            store.updateHistory(id, outcome)
            Runtime.captureResult(if (outcome == "alerted") "Saved to History · Alert posted" else "Saved to History · Alert blocked")
        }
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
