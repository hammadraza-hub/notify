package com.priorityalerts.mobile

import android.Manifest
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val ownUri get() = Uri.parse("package:$packageName")
    private var showReminders = false
    private var lastExact: Boolean? = null

    override fun configureFlutterEngine(engine: FlutterEngine) {
        // This app has no Flutter plugins to auto-register. Its channels are wired below.
        Alerts.channels(this)
        showReminders = intent.getBooleanExtra("showReminders", false)
        val messenger = engine.dartExecutor.binaryMessenger
        MethodChannel(messenger, "priority_alerts/native").setMethodCallHandler(::handle)
        EventChannel(messenger, "priority_alerts/changes").setStreamHandler(object : EventChannel.StreamHandler {
            override fun onListen(arguments: Any?, sink: EventChannel.EventSink) {
                Runtime.changes = { sink.success(true) }
            }
            override fun onCancel(arguments: Any?) { Runtime.changes = null }
        })
    }

    override fun onResume() {
        super.onResume()
        val exact = Reminders.exactAllowed(this)
        if (lastExact != exact) {
            lastExact = exact
            val context = applicationContext
            Runtime.worker.execute {
                runCatching { Reminders.recover(context) }.onFailure {
                    Log.w("PriorityAlerts", "Could not restore some reminders")
                }
            }
        }
        Runtime.changed()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.getBooleanExtra("showReminders", false)) showReminders = true
        Runtime.changed()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        Runtime.changed()
    }

    private fun handle(call: MethodCall, reply: MethodChannel.Result) {
        try {
            when (call.method) {
                "state" -> reply.success(deviceState())
                "listenerSettings" -> openSettings(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS), reply)
                "postingPermission" -> {
                    if (Build.VERSION.SDK_INT >= 33 &&
                        checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
                        !getPreferences(MODE_PRIVATE).getBoolean("asked_posting", false)) {
                        getPreferences(MODE_PRIVATE).edit().putBoolean("asked_posting", true).apply()
                        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 101)
                        reply.success(true)
                    } else {
                        openSettings(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, packageName), reply)
                    }
                }
                "exactSettings" -> {
                    if (Build.VERSION.SDK_INT >= 31) {
                        openSettings(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, ownUri), reply)
                    } else reply.success(true)
                }
                "fullScreenSettings" -> {
                    if (Build.VERSION.SDK_INT >= 34) {
                        openSettings(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, ownUri), reply)
                    } else reply.success(true)
                }
                "testAlarm" -> {
                    startActivity(RingingActivity.intent(this, AlarmPayload("test", "Test alarm", null)))
                    reply.success(true)
                }
                "openSource" -> {
                    val source = call.argument<String>("source").orEmpty()
                    val intent = packageManager.getLaunchIntentForPackage(source)
                    if (intent != null) startActivity(intent)
                    reply.success(intent != null)
                }
                else -> Runtime.worker.execute {
                    try {
                        val result = background(call)
                        runOnUiThread {
                            if (result === Unsupported) reply.notImplemented() else reply.success(result)
                        }
                    } catch (error: IllegalArgumentException) {
                        runOnUiThread { reply.error("invalid_input", error.message, null) }
                    } catch (_: Exception) {
                        runOnUiThread { reply.error("storage", "Could not complete this action.", null) }
                    }
                }
            }
        } catch (_: Exception) {
            reply.error("device", "Android could not open this screen.", null)
        }
    }

    private fun openSettings(intent: Intent, reply: MethodChannel.Result) {
        try {
            startActivity(intent)
            reply.success(true)
        } catch (_: android.content.ActivityNotFoundException) {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, ownUri))
            reply.success(true)
        }
    }

    private fun deviceState(): Map<String, Any> {
        val preferences = Preferences(this)
        val listener = ComponentName(this, CaptureService::class.java)
        val enabled = if (Build.VERSION.SDK_INT >= 27) {
            getSystemService(NotificationManager::class.java).isNotificationListenerAccessGranted(listener)
        } else {
            Settings.Secure.getString(contentResolver, "enabled_notification_listeners")
                .orEmpty().split(':').mapNotNull(ComponentName::unflattenFromString).contains(listener)
        }
        return mapOf(
            "access" to enabled,
            "connected" to Runtime.connected,
            "posting" to Alerts.canPost(this, Alerts.urgent),
            "reminderPosting" to Alerts.canPost(this, Alerts.reminders),
            "exact" to Reminders.exactAllowed(this),
            "fullScreenAllowed" to Alerts.canFullScreen(this),
            "fullScreen" to preferences.fullScreen,
            "enabled" to preferences.enabled,
            "allApps" to preferences.allApps,
            "selected" to preferences.selectedApps.sorted(),
            "keywords" to preferences.keywords,
            "showReminders" to showReminders,
        ).also { showReminders = false }
    }

    private object Unsupported

    private fun background(call: MethodCall): Any? {
        val context = applicationContext
        val store = LocalStore.get(context)
        return when (call.method) {
            "apps" -> listApps()
            "history" -> store.history(call.argument<String>("query").orEmpty(),
                (call.argument<Int>("limit") ?: 50).coerceIn(1, 100),
                (call.argument<Int>("offset") ?: 0).coerceIn(0, 2000))
            "reminders" -> store.reminders().map { it.asMap() }
            "configure" -> {
                val prefs = Preferences(context)
                val selected = call.argument<List<String>>("selected")?.toSet() ?: prefs.selectedApps
                val all = call.argument<Boolean>("allApps") ?: prefs.allApps
                val enabled = call.argument<Boolean>("enabled") ?: prefs.enabled
                require(!enabled || all || selected.isNotEmpty()) { "Choose at least one app first." }
                val words = call.argument<String>("keywords") ?: prefs.keywords.joinToString(", ")
                prefs.save(enabled, all, selected, words, call.argument<Boolean>("fullScreen") ?: prefs.fullScreen)
                Runtime.changed()
                true
            }
            "deleteHistory" -> { store.deleteHistory(id(call)); Runtime.changed(); true }
            "clearHistory" -> { store.clearHistory(); Runtime.changed(); true }
            "newReminder" -> {
                val title = call.argument<String>("title")?.trim()?.take(160).orEmpty()
                require(title.isNotEmpty()) { "Give the reminder a name." }
                val due = (call.argument<Number>("due") ?: 0L).toLong()
                require(due > System.currentTimeMillis()) { "Choose a time in the future." }
                val item = store.addReminder(title, call.argument<String>("source"), due,
                    call.argument<Boolean>("loud") == true)
                val exact = Reminders.schedule(context, item)
                Runtime.changed()
                mapOf("exact" to exact)
            }
            "snoozeReminder" -> {
                val item = store.moveReminder(id(call), System.currentTimeMillis() + Alerts.fiveMinutes)
                requireNotNull(item) { "This reminder no longer exists." }
                Alerts.cancel(context, "reminder:${item.id}")
                val exact = Reminders.schedule(context, item)
                Runtime.changed()
                mapOf("exact" to exact)
            }
            "finishReminder", "deleteReminder" -> {
                val id = id(call)
                if (call.method == "finishReminder") store.finishReminder(id) else store.deleteReminder(id)
                Reminders.cancel(context, id)
                Runtime.changed()
                true
            }
            else -> Unsupported
        }
    }

    private fun id(call: MethodCall): Long = requireNotNull(call.argument<Number>("id")) {
        "Missing item ID."
    }.toLong()

    @Suppress("DEPRECATION")
    private fun listApps(): List<Map<String, String>> {
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val visible = packageManager.queryIntentActivities(launcher, 0).map { it.activityInfo.packageName }
        val packages = (visible + Preferences(this).selectedApps).filter { it != packageName }.distinct()
        return packages.map { mapOf("package" to it, "name" to appLabel(this, it)) }
            .sortedBy { it["name"]?.lowercase() }
    }
}
