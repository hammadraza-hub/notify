package com.priorityalerts.mobile

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import android.util.Log
import com.priorityalerts.bridge.R

internal data class AlarmPayload(val key: String, val title: String, val source: String?) {
    fun into(intent: Intent) = intent.putExtra("alertKey", key)
        .putExtra("alertTitle", title).putExtra("alertSource", source)

    companion object {
        fun from(intent: Intent): AlarmPayload? {
            val key = intent.getStringExtra("alertKey") ?: return null
            return AlarmPayload(key, intent.getStringExtra("alertTitle") ?: "Priority alert",
                intent.getStringExtra("alertSource"))
        }
    }
}

internal object Alerts {
    // Android fixes a channel's default sound at creation. Reuse the original free channel.
    fun urgent(context: Context): String = when (val tone = Premium.tone(context)) {
        "priority_ping" -> if (Options(context).vibrate) "urgent_alerts" else "urgent_alerts_no_vibration"
        else -> "urgent_alerts_$tone" + if (Options(context).vibrate) "" else "_no_vibration"
    }
    const val reminders = "message_reminders"
    const val dismiss = "dismiss"
    const val snooze = "snooze"
    const val done = "done"
    fun snoozeText(context:Context):String {
        val options=Options(context)
        return if(options.roman) "${options.snooze} min baad" else "Snooze ${options.snooze} min"
    }

    fun channels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(urgent(context), when (Premium.tone(context)) {
                "aurora" -> "Urgent alarms · Aurora"
                "harbor" -> "Urgent alarms · Harbor"
                else -> "Urgent alarms"
            }, NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Message alerts and reminders with alarm sound."
                val tone = Uri.parse("android.resource://${context.packageName}/raw/${Premium.tone(context)}")
                setSound(tone, alarmAudio())
                if (Options(context).vibrate) vibrationPattern = longArrayOf(0, 350, 180, 350)
                enableVibration(Options(context).vibrate)
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            },
        )
        manager.createNotificationChannel(
            NotificationChannel(reminders, "Reminders", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Reminders you schedule in Priority Alerts."
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            },
        )
    }

    fun alarmAudio(): AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

    fun canPost(context: Context, channel: String): Boolean {
        val manager = context.getSystemService(NotificationManager::class.java)
        return manager.areNotificationsEnabled() &&
            manager.getNotificationChannel(channel)?.importance != NotificationManager.IMPORTANCE_NONE
    }

    fun soundConfigured(context: Context): Boolean {
        val channel = context.getSystemService(NotificationManager::class.java)
            .getNotificationChannel(urgent(context)) ?: return false
        return channel.importance >= NotificationManager.IMPORTANCE_DEFAULT && channel.sound != null
    }

    fun canFullScreen(context: Context): Boolean =
        Build.VERSION.SDK_INT < 34 ||
            context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()

    fun postAlarm(context: Context, payload: AlarmPayload): Boolean {
        channels(context)
        val urgent = urgent(context)
        if (!canPost(context, urgent)) return false
        val screen = RingingActivity.intent(context, payload)
        val open = PendingIntent.getActivity(context, 0, screen, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val dismissIntent = action(context, payload, dismiss)
        val options=Options(context)
        val builder = Notification.Builder(context, urgent)
            .setSmallIcon(if(payload.key.startsWith("reminder:")) icon(options) else R.drawable.ic_status)
            .setColor(colour(options))
            .setContentTitle(if(options.lock) "Priority Alerts" else payload.title.ifBlank { "Urgent alert" })
            .setContentText(if(options.roman) "Alarm kholne ke liye tap karein" else "Tap to open the alarm")
            .setCategory(Notification.CATEGORY_ALARM)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicNotification(context, urgent, "Priority alert"))
            .setContentIntent(open)
            .setDeleteIntent(dismissIntent)
            .setTimeoutAfter(120_000)
            .setOnlyAlertOnce(true)
            .addAction(Notification.Action.Builder(null, "Dismiss", dismissIntent).build())
        if (payload.key != "test") {
            builder.addAction(Notification.Action.Builder(null, snoozeText(context), action(context, payload, snooze)).build())
        }
        if (payload.key != "test" && Preferences(context).fullScreen && canFullScreen(context)) {
            builder.setFullScreenIntent(open, true)
        }
        return notify(context, payload.key, builder.build())
    }

    private fun icon(options:Options)=when(options.data.optString("icon")) {
        "Star" -> android.R.drawable.btn_star_big_on
        "Clock" -> android.R.drawable.ic_lock_idle_alarm
        else -> R.drawable.ic_status
    }
    private fun colour(options:Options)=when(options.data.optString("colour")) {
        "Blue" -> 0xff0095fd.toInt()
        "Orange" -> 0xfffe8504.toInt()
        "Purple" -> 0xff7351ba.toInt()
        else -> 0
    }

    fun postReminder(context: Context, item: Reminder) {
        val options=Options(context)
        val payload = AlarmPayload("reminder:${item.id}", item.title, item.source)
        if (item.loud) {
            postAlarm(context, payload)
            return
        }
        channels(context)
        if (!canPost(context, reminders)) return
        val open = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { launch ->
            launch.setData(uri(payload.key, "open")).putExtra("showReminders", true)
            launch.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
        val notification = Notification.Builder(context, reminders)
            .setSmallIcon(icon(options)).setColor(colour(options))
            .setContentTitle(if(options.lock) "Priority Alerts" else item.title)
            .setContentText(if(options.roman) "Reminder ka waqt aa gaya hai" else "Your reminder is due")
            .setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicNotification(context, reminders, "Reminder due"))
            .setContentIntent(open)
            .setAutoCancel(true)
            .addAction(Notification.Action.Builder(null, "Done", action(context, payload, done)).build())
            .addAction(Notification.Action.Builder(null, snoozeText(context), action(context, payload, snooze)).build())
            .build()
        notify(context, payload.key, notification)
    }

    private fun publicNotification(context: Context, channel: String, title: String) =
        Notification.Builder(context, channel).setSmallIcon(R.drawable.ic_status).setContentTitle(title).build()

    private fun notify(context: Context, key: String, value: Notification): Boolean = try {
        context.getSystemService(NotificationManager::class.java).notify(key, 1, value)
        true
    } catch (_: SecurityException) {
        false
    }

    fun action(context: Context, payload: AlarmPayload, name: String): PendingIntent =
        PendingIntent.getBroadcast(context, 0, payload.into(Intent(context, AlertActionReceiver::class.java))
            .setAction(name).setData(uri(payload.key, name)),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun cancel(context: Context, key: String) {
        context.getSystemService(NotificationManager::class.java).cancel(key, 1)
        RingingActivity.stopIfShowing(key)
    }
}

internal fun uri(key: String, name: String): Uri =
    Uri.Builder().scheme("priorityalerts").authority("local").appendPath(name).appendPath(key).build()

internal object Reminders {
    fun exactAllowed(context: Context): Boolean = Build.VERSION.SDK_INT < 31 ||
        context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    private fun intent(context: Context, id: Long): Intent = Intent(context, ReminderReceiver::class.java)
        .setData(uri(id.toString(), "due")).putExtra("id", id)

    fun schedule(context: Context, item: Reminder): Boolean {
        val manager = context.getSystemService(AlarmManager::class.java)
        val pending = PendingIntent.getBroadcast(context, 0, intent(context, item.id)
            .putExtra("revision", item.revision), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        if (exactAllowed(context)) {
            try {
                manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.due, pending)
                return true
            } catch (_: SecurityException) {
                // Permission can change between the check and scheduling.
            }
        }
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.due, pending)
        return false
    }

    fun cancel(context: Context, id: Long) {
        val pending = PendingIntent.getBroadcast(context, 0, intent(context, id),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_NO_CREATE)
        if (pending != null) {
            context.getSystemService(AlarmManager::class.java).cancel(pending)
            pending.cancel()
        }
        Alerts.cancel(context, "reminder:$id")
    }

    fun recover(context: Context) {
        val now = System.currentTimeMillis()
        LocalStore.get(context).reminders(onlyScheduled = true).filter { it.due > now }
            .forEach { schedule(context, it) }
        RustBackend.reconcileFollowUps(context)
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getLongExtra("id", 0L)
        val revision = intent.getLongExtra("revision", 0L)
        if (id <= 0L || revision <= 0L) return
        onWorker {
            val store = LocalStore.get(context)
            val item = store.reminder(id) ?: return@onWorker
            if (item.state != "scheduled" || item.revision != revision) return@onWorker
            if (item.due > System.currentTimeMillis()) {
                Reminders.schedule(context, item)
                return@onWorker
            }
            store.deliver(id, revision)?.let {
                RustBackend.reconcileFollowUps(context)
                Alerts.postReminder(context, it)
            }
            Runtime.changed()
        }
    }
}

class ScheduleRecoveryReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        onWorker { Reminders.recover(context) }
    }
}

class AlertActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val item = AlarmPayload.from(intent) ?: return
        val action = intent.action ?: return
        onWorker { handleAlertAction(context, item, action) }
    }
}

internal fun handleAlertAction(context: Context, item: AlarmPayload, action: String) {
    val reminderId = item.key.takeIf { it.startsWith("reminder:") }?.substringAfter(':')?.toLongOrNull()
    val store = LocalStore.get(context)
    when (action) {
        Alerts.snooze -> {
            val due = System.currentTimeMillis() + Options(context).snooze * 60_000L
            val scheduled = if (reminderId == null) store.addReminder(item.title, item.source, due, true)
                else store.reminder(reminderId)?.takeIf { it.state == "due" }?.let { store.moveReminder(it.id, due) }
            if (scheduled != null) Reminders.schedule(context, scheduled)
        }
        Alerts.done -> if (reminderId != null) {
            store.finishReminder(reminderId)
            Reminders.cancel(context, reminderId)
        }
    }
    RustBackend.reconcileFollowUps(context)
    Alerts.cancel(context, item.key)
    Runtime.changed()
}

private fun BroadcastReceiver.onWorker(block: () -> Unit) {
    val pending = goAsync()
    Runtime.worker.execute {
        try {
            block()
        } catch (_: Exception) {
            Log.w("PriorityAlerts", "Could not complete an alert action")
        } finally {
            pending.finish()
        }
    }
}
