package com.priorityalerts.mobile

import android.Manifest
import android.app.Activity
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.format.DateFormat
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.util.Calendar

class PriorityAlertsModule : Module() {
    private val files = SettingsFiles()
    private var lastExactPermission: Boolean? = null
    private val notifyChanged: () -> Unit = { sendEvent("onChanged", Bundle.EMPTY) }
    private val billing = lazy {
        PremiumBilling(requireContext().applicationContext) { state -> sendEvent("onPremium", state) }
    }
    private val updates = lazy {
        PlayUpdates(requireContext()) { status ->
            sendEvent("onPlayUpdate", Bundle().apply { putString("status", status) })
        }
    }

    override fun definition() = ModuleDefinition {
        Name("PriorityAlerts")
        Events("onChanged", "onPlayUpdate", "onPremium")

        View(AppIconView::class) {
            Prop("sourcePackage") { view: AppIconView, source: String ->
                view.setSource(source)
            }
        }

        OnStartObserving("onChanged") { Runtime.changes = notifyChanged }
        OnStopObserving("onChanged") { clearObserver() }
        OnStartObserving("onPlayUpdate") { updates.value.observe() }
        OnStopObserving("onPlayUpdate") { if (updates.isInitialized()) updates.value.stop() }
        OnDestroy {
            if (billing.isInitialized()) billing.value.close()
            clearObserver()
            if (updates.isInitialized()) updates.value.stop()
        }

        AsyncFunction("premium") { action: String, value: String ->
            billing.value.action(action, value, appContext.currentActivity)
        }.runOnQueue(Queues.MAIN)

        AsyncFunction("playUpdate") { action: String, promise: Promise ->
            updates.value.request(action, appContext.currentActivity, promise)
        }.runOnQueue(Queues.MAIN)

        OnActivityEntersBackground {
            files.unlocked=false
            Runtime.changed()
        }
        OnActivityResult { activity, result ->
            files.result(activity,result.requestCode,result.resultCode,result.data)
        }
        AsyncFunction("document") { action:String, promise:Promise ->
            files.start(checkNotNull(appContext.currentActivity),action,promise)
        }.runOnQueue(Queues.MAIN)
        OnActivityEntersForeground {
            appContext.reactContext?.let(::reconcileSchedules)
            Runtime.changed()
        }

        AsyncFunction("getState") {
            deviceState(requireContext())
        }.runOnQueue(Queues.MAIN)

        Function("reviewShown") { AppReview.shown() }

        AsyncFunction("deviceAction") { action: String, source: String? ->
            val activity = checkNotNull(appContext.currentActivity) { "Priority Alerts is not visible." }
            handleDeviceAction(activity, action, source)
        }.runOnQueue(Queues.MAIN)

        AsyncFunction("pickReminderDate") { initial: Double, promise: Promise ->
            val activity = checkNotNull(appContext.currentActivity) { "Priority Alerts is not visible." }
            pickReminderDate(activity, initial.toLong(), promise)
        }.runOnQueue(Queues.MAIN)

        AsyncFunction("storeAction") { action: String, data: String, promise: Promise ->
            val context = requireContext().applicationContext
            Runtime.worker.execute {
                try {
                    promise.resolve(handleStoreAction(context, action, JSONObject(data)))
                } catch (error: IllegalArgumentException) {
                    promise.reject("invalid_input", error.message, error)
                } catch (error: Exception) {
                    promise.reject("storage", "Could not complete this action.", error)
                }
            }
        }

        AsyncFunction("backendCommand") { request: String, promise: Promise ->
            val context = requireContext().applicationContext
            Runtime.worker.execute {
                try {
                    val command=runCatching { JSONObject(request).optString("command") }.getOrNull()
                    if(Options(context).lock && !files.unlocked && command?.startsWith("followups.")==true)
                        throw IllegalArgumentException("Unlock saved messages first.")
                    when (command) {
                        "watch.apps.get" -> RustBackend.syncWatchedApps(context)
                        "followups.get" -> RustBackend.syncFollowUps(context, LocalStore.get(context).reminders())
                        "backend.diagnostics" -> {
                            RustBackend.syncWatchedApps(context)
                            RustBackend.syncFollowUps(context, LocalStore.get(context).reminders())
                        }
                    }
                    promise.resolve(RustBackend.dispatch(context, request))
                } catch (error: Exception) {
                    promise.reject("backend", "Could not complete the Rust command.", error)
                }
            }
        }
    }

    private fun requireContext() =
        checkNotNull(appContext.reactContext) { "Android is not ready." }

    private fun clearObserver() {
        if (Runtime.changes === notifyChanged) Runtime.changes = null
    }

    private fun reconcileSchedules(context: Context) {
        val exact = Reminders.exactAllowed(context)
        if (lastExactPermission == exact) return
        lastExactPermission = exact
        val application = context.applicationContext
        Runtime.worker.execute {
            runCatching { Reminders.recover(application) }.onFailure {
                Log.w("PriorityAlerts", "Could not restore some reminders")
            }
        }
    }

    private fun deviceState(context: Context): Map<String, Any> {
        Alerts.channels(context)
        reconcileSchedules(context)
        val preferences = Preferences(context)
        val access = CaptureService.hasAccess(context)
        CaptureService.reconnectIfNeeded(context, access)
        val intent = appContext.currentActivity?.intent
        val showReminders = intent?.getBooleanExtra("showReminders", false) == true
        if (showReminders) intent?.removeExtra("showReminders")
        val options=Options(context)
        val window=appContext.currentActivity?.window
        if(options.lock) window?.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
        else window?.clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
        return mapOf(
            "options" to options.data.toString(), "locked" to (options.lock && !files.unlocked),
            "roman" to options.roman,
            "accent" to if(Build.VERSION.SDK_INT>=31) String.format("#%06X",context.getColor(android.R.color.system_accent1_500) and 0xffffff) else "",
            "access" to access, "connected" to Runtime.connected,
            "lastCapture" to Runtime.lastCapture,
            "reviewPending" to AppReview.pending,
            "appVersion" to context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty(),
            "posting" to Alerts.canPost(context, Alerts.urgent(context)),
            "alertMode" to preferences.alertMode.id,
            "alertSound" to Alerts.soundConfigured(context),
            "reminderPosting" to Alerts.canPost(context, Alerts.reminders),
            "exact" to Reminders.exactAllowed(context),
            "fullScreenAllowed" to Alerts.canFullScreen(context),
            "fullScreen" to preferences.fullScreen, "enabled" to preferences.enabled,
            "allApps" to preferences.allApps, "selected" to preferences.selectedApps.sorted(),
            "keywords" to preferences.keywords, "showReminders" to showReminders,
        )
    }

    private fun handleDeviceAction(activity: Activity, action: String, source: String?): Boolean {
        val ownUri = Uri.parse("package:${activity.packageName}")
        when (action) {
            "listenerSettings" -> openSettings(activity, Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
            "postingPermission" -> {
                val permissions = activity.getPreferences(Activity.MODE_PRIVATE)
                if (Build.VERSION.SDK_INT >= 33 &&
                    activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
                    !permissions.getBoolean("asked_posting", false)) {
                    permissions.edit().putBoolean("asked_posting", true).apply()
                    activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 101)
                } else {
                    openSettings(activity, Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName))
                }
            }
            "exactSettings" -> if (Build.VERSION.SDK_INT >= 31) {
                openSettings(activity, Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, ownUri))
            }
            "fullScreenSettings" -> if (Build.VERSION.SDK_INT >= 34) {
                openSettings(activity, Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, ownUri))
            }
            "alertSoundSettings" -> openSettings(activity, Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
                .putExtra(Settings.EXTRA_CHANNEL_ID, Alerts.urgent(activity)))
            "testMessageAlert" -> {
                Alerts.cancel(activity, "test")
                check(Alerts.postAlarm(activity, AlarmPayload("test", "Test message alert", null))) {
                    "Allow Android notifications and enable Urgent alarms to test message alerts."
                }
            }
            "testAlarm" -> activity.startActivity(
                RingingActivity.intent(activity, AlarmPayload("test", "Test alarm", null)),
            )
            "openSource" -> {
                val launch = source?.let(activity.packageManager::getLaunchIntentForPackage) ?: return false
                activity.startActivity(launch)
            }
            else -> error("Unsupported device action")
        }
        // Returning from a settings screen or a test alarm is still the same visit.
        if (action != "testMessageAlert") activity.intent.putExtra("skipReviewVisit", true)
        return true
    }

    private fun openSettings(activity: Activity, intent: Intent) {
        try {
            activity.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:${activity.packageName}")))
        }
    }

    private fun pickReminderDate(activity: Activity, initial: Long, promise: Promise) {
        val minimum = System.currentTimeMillis()
        val date = Calendar.getInstance().apply { timeInMillis = initial.coerceAtLeast(minimum) }
        val picker = DatePickerDialog(activity, { _, year, month, day ->
            val timePicker = TimePickerDialog(activity, { _, hour, minute ->
                date.set(year, month, day, hour, minute, 0)
                date.set(Calendar.MILLISECOND, 0)
                promise.resolve(date.timeInMillis.toDouble())
            }, date.get(Calendar.HOUR_OF_DAY), date.get(Calendar.MINUTE), DateFormat.is24HourFormat(activity))
            timePicker.setOnCancelListener { promise.resolve(null) }
            timePicker.show()
        }, date.get(Calendar.YEAR), date.get(Calendar.MONTH), date.get(Calendar.DAY_OF_MONTH))
        picker.datePicker.minDate = minimum
        picker.setOnCancelListener { promise.resolve(null) }
        picker.show()
    }

    private fun handleStoreAction(context: Context, action: String, args: JSONObject): Any {
        val store = LocalStore.get(context)
        val options=Options(context)
        if(options.lock && !files.unlocked && action in setOf("history","reminders","clearHistory","bookmark","deleteHistory","deleteReminder","finishReminder","snoozeReminder","saveReminder"))
            throw IllegalArgumentException("Unlock saved messages first.")
        return when (action) {
            "bookmark" -> { store.bookmark(id(args),args.getString("flag")); Runtime.changed(); true }
            "options" -> {
                if(args.has("lock")) require(files.unlocked) { "Confirm your screen lock first." }
                options.merge(args)
                if(args.has("heartbeat")) ListenerCheckJob.update(context,options.data.getBoolean("heartbeat"))
                options.persist()
                if(args.optBoolean("lock")) files.unlocked=false
                Runtime.changed()
                true
            }
            "readReview" -> AppReview.read(context)
            "saveReview" -> AppReview.save(context, args.getInt("rating"), args.optString("comment"))
            "apps" -> listApps(context)
            "history" -> store.history(args.optString("query"), args.optInt("limit", 50).coerceIn(1, 100),
                args.optInt("offset").coerceAtLeast(0))
            "reminders" -> {
                val items = store.reminders()
                val statuses = runCatching { RustBackend.syncFollowUps(context, items) }.getOrElse {
                    Log.w("PriorityAlerts", "Could not classify follow-ups with Rust", it)
                    emptyMap()
                }
                items.map { it.asMap() + ("status" to statuses[it.id]) }
            }
            "configure" -> {
                val preferences = Preferences(context)
                val selected = args.optJSONArray("selected")?.let { list ->
                    (0 until list.length()).mapNotNull { list.optString(it).takeIf(String::isNotBlank) }.toSet()
                } ?: preferences.selectedApps
                val all = args.optBoolean("allApps", preferences.allApps)
                val enabled = args.optBoolean("enabled", preferences.enabled)
                require(!enabled || all || selected.isNotEmpty()) { "Choose at least one app first." }
                preferences.save(enabled, all, selected,
                    args.optString("keywords", preferences.keywords.joinToString(", ")),
                    args.optBoolean("fullScreen", preferences.fullScreen),
                    AlertMode.parse(args.optString("alertMode", preferences.alertMode.id)))
                RustBackend.invalidateWatchedApps()
                Runtime.changed()
                true
            }
            "deleteHistory" -> { store.deleteHistory(id(args)); Runtime.changed(); true }
            "clearHistory" -> { store.clearHistory(); Runtime.changed(); true }
            "newReminder", "saveReminder" -> {
                val title = args.optString("title").trim().take(160)
                val due = args.optLong("due")
                require(title.isNotEmpty()) { "Give the reminder a name." }
                require(due == 0L || due > System.currentTimeMillis()) { "Choose a time in the future." }
                val existingId = if (action == "saveReminder") args.optLong("id").takeIf { it > 0 } else null
                val existing = existingId?.let { requireNotNull(store.reminder(it)) { "This reminder no longer exists." } }
                val source = if (args.has("source")) args.optString("source").takeIf { it.isNotBlank() }
                    else existing?.source
                val loud = args.optBoolean("loud", existing?.loud ?: false)
                val item = if (existingId == null) store.addReminder(title, source, due, loud)
                    else requireNotNull(store.updateReminder(existingId, title, source, due, loud)) {
                        "This reminder changed. Reload and try again."
                    }
                if (existingId != null) Reminders.cancel(context, existingId)
                val exact = if (due == 0L) null else Reminders.schedule(context, item)
                RustBackend.reconcileFollowUps(context)
                Runtime.changed()
                mapOf("exact" to exact, "pending" to (due == 0L))
            }
            "snoozeReminder" -> {
                val item = requireNotNull(store.moveReminder(id(args), System.currentTimeMillis() + options.snooze * 60000L)) {
                    "This reminder no longer exists."
                }
                Reminders.cancel(context, item.id)
                val exact = Reminders.schedule(context, item)
                RustBackend.reconcileFollowUps(context)
                Runtime.changed()
                mapOf("exact" to exact)
            }
            "finishReminder", "deleteReminder" -> {
                val reminderId = id(args)
                if (action == "finishReminder") store.finishReminder(reminderId) else store.deleteReminder(reminderId)
                Reminders.cancel(context, reminderId)
                RustBackend.reconcileFollowUps(context)
                Runtime.changed()
                true
            }
            else -> error("Unsupported data action")
        }
    }

    private fun id(args: JSONObject) = args.optLong("id").also {
        require(it > 0) { "Missing item ID." }
    }

    @Suppress("DEPRECATION")
    private fun listApps(context: Context): List<Map<String, String>> {
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val visible = context.packageManager.queryIntentActivities(launcher, 0).map { it.activityInfo.packageName }
        return (visible + Preferences(context).selectedApps)
            .filter { it != context.packageName }.distinct()
            .map { mapOf("package" to it, "name" to appLabel(context, it)) }
            .sortedBy { it["name"]?.lowercase() }
    }
}

/** Permission results and reminder taps may arrive before the React screen subscribes. */
object PriorityAlertsUi {
    fun changed() = Runtime.changed()
}
