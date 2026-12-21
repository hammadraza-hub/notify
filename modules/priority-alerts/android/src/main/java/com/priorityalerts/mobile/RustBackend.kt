package com.priorityalerts.mobile

import org.json.JSONObject
import org.json.JSONArray
import android.content.Context
import android.util.Log

internal object RustBackend {
    private var restored = false
    private var appsSynced = false
    private val loadError: Throwable? = try {
        System.loadLibrary("priority_backend")
        null
    } catch (error: LinkageError) {
        error
    }
    private external fun dispatchNative(request: String): String
    @Synchronized fun dispatch(context: Context, request: String): String {
        if (loadError != null) return JSONObject()
            .put("version", 1).put("id", JSONObject.NULL).put("ok", false)
            .put("error", JSONObject().put("code", "backend_unavailable")
                .put("message", "Rust library is unavailable for this device.")).toString()
        val command = runCatching { JSONObject(request).optString("command") }.getOrDefault("")
        val prefs = context.getSharedPreferences("rust_watch_state", Context.MODE_PRIVATE)
        if (!restored) {
            val saved = prefs.getString("state", null)
            if (!saved.isNullOrBlank()) {
                val restoredState = dispatchNative(JSONObject().put("version", 1).put("id", "restore")
                    .put("command", "watch.state.restore").put("args", JSONObject().put("state", JSONObject(saved))).toString())
                if (!JSONObject(restoredState).optBoolean("ok")) return restoredState
            }
            restored = true
        }
        val changesState = command == "watch.apps.set" || command == "watch.chats.set" ||
            command == "followups.upsert" || command == "followups.delete" || command == "followups.clear"
        val previousState = if (changesState) {
            val snapshot = dispatchNative(JSONObject().put("version", 1).put("id", "before-change")
                .put("command", "watch.state.snapshot").toString())
            val response = JSONObject(snapshot)
            if (!response.optBoolean("ok")) return snapshot
            response.getJSONObject("data")
        } else null
        val result = dispatchNative(request)
        if (changesState && JSONObject(result).optBoolean("ok")) {
            val persisted = runCatching {
                val snapshot = dispatchNative(JSONObject().put("version", 1).put("id", "snapshot")
                .put("command", "watch.state.persist_snapshot").toString())
                val data = JSONObject(snapshot).getJSONObject("data")
                prefs.edit().putString("state", data.toString()).commit()
            }.getOrDefault(false)
            if (!persisted) {
                val rolledBack = runCatching {
                    val restore = dispatchNative(JSONObject().put("version", 1).put("id", "rollback")
                        .put("command", "watch.state.restore")
                        .put("args", JSONObject().put("state", previousState)).toString())
                    JSONObject(restore).optBoolean("ok")
                }.getOrDefault(false)
                if (!rolledBack) {
                    restored = false
                    appsSynced = false
                }
                return JSONObject().put("version", 1).put("id", JSONObject(request).optString("id"))
                    .put("ok", false).put("error", JSONObject().put("code", "persistence")
                        .put("message", if (rolledBack) "Could not save Rust backend state; change was rolled back."
                            else "Could not save Rust backend state; restart the app before retrying.")).toString()
            }
        }
        return result
    }

    @Synchronized fun invalidateWatchedApps() {
        appsSynced = false
    }

    @Synchronized fun syncWatchedApps(context: Context) {
        if (appsSynced) return
        val preferences = Preferences(context)
        val apps = JSONArray()
        preferences.selectedApps.sorted().forEach { packageName ->
            apps.put(JSONObject().put("package", packageName)
                .put("name", appLabel(context, packageName)))
        }
        val request = JSONObject().put("version", 1).put("id", "sync-watched-apps")
            .put("command", "watch.apps.set")
            .put("args", JSONObject().put("all_apps", preferences.allApps).put("apps", apps))
        val result = JSONObject(dispatch(context, request.toString()))
        check(result.optBoolean("ok")) { "Could not synchronize watched apps with Rust." }
        appsSynced = true
    }

    @Synchronized fun syncFollowUps(context: Context, reminders: List<Reminder>): Map<Long, String> {
        val items = JSONArray()
        reminders.forEach { reminder ->
            items.put(JSONObject().put("id", "sqlite-reminder:${reminder.id}")
                .put("title", reminder.title)
                .put("due_at_ms", if (reminder.state == "pending") JSONObject.NULL else reminder.due)
                .put("completed", reminder.state == "done")
                .put("revision", reminder.revision))
        }
        val request = JSONObject().put("version", 1).put("id", "sync-sqlite-reminders")
            .put("command", "followups.sync_sqlite")
            .put("args", JSONObject().put("items", items))
        val result = JSONObject(dispatch(context, request.toString()))
        check(result.optBoolean("ok")) {
            result.optJSONObject("error")?.optString("message") ?: "Could not synchronize follow-ups with Rust."
        }
        val statuses = result.getJSONObject("data").getJSONArray("items")
        return (0 until statuses.length()).associate { index ->
            val item = statuses.getJSONObject(index)
            item.getString("id").removePrefix("sqlite-reminder:").toLong() to item.getString("status")
        }
    }

    fun reconcileFollowUps(context: Context) {
        runCatching { syncFollowUps(context, LocalStore.get(context).reminders()) }
            .onFailure { Log.w("PriorityAlerts", "Could not reconcile follow-ups with Rust", it) }
    }

    fun acceptsChat(context: Context, entry: Incoming): Boolean {
        val saved = context.getSharedPreferences("rust_watch_state", Context.MODE_PRIVATE)
            .getString("state", null)
        val configured = runCatching { JSONObject(saved ?: "{}").optJSONArray("chats") }.getOrNull()
        val hasRule = configured != null && (0 until configured.length()).any { index ->
            val chat = configured.optJSONObject(index)
            chat?.optString("app_package") == entry.source && chat?.optBoolean("enabled", false) == true
        }
        if (!hasRule) return true
        return try {
            syncWatchedApps(context)
            val event = JSONObject().put("source_app", entry.source)
                .put("notification_id", entry.notificationKey)
                .put("conversation_id", entry.conversationId ?: JSONObject.NULL)
                .put("title", entry.conversationName ?: entry.title)
                .put("body", entry.body)
                .put("received_at_ms", entry.postedAt)
            val request = JSONObject().put("version", 1).put("id", "notification-match")
                .put("command", "watch.notification.match")
                .put("args", JSONObject().put("event", event))
            val result = JSONObject(dispatch(context, request.toString()))
            val data = result.optJSONObject("data")
            result.optBoolean("ok") && data?.optBoolean("matched") == true
        } catch (error: Exception) {
            Log.w("PriorityAlerts", "Could not check watched chat", error)
            false
        }
    }
}
