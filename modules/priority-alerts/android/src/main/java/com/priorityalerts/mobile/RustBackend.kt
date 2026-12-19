package com.priorityalerts.mobile

import org.json.JSONObject
import android.content.Context

internal object RustBackend {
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
        if (!prefs.getBoolean("restored", false)) {
            val saved = prefs.getString("state", null)
            if (!saved.isNullOrBlank()) {
                dispatchNative(JSONObject().put("version", 1).put("id", "restore")
                    .put("command", "watch.state.restore").put("args", JSONObject().put("state", JSONObject(saved))).toString())
            }
            prefs.edit().putBoolean("restored", true).apply()
        }
        val result = dispatchNative(request)
        if (command == "watch.apps.set" || command == "watch.chats.set" || command == "followups.upsert" || command == "followups.delete" || command == "followups.clear") {
            val snapshot = dispatchNative(JSONObject().put("version", 1).put("id", "snapshot")
                .put("command", "watch.state.snapshot").toString())
            runCatching {
                val data = JSONObject(snapshot).getJSONObject("data")
                prefs.edit().putString("state", data.toString()).apply()
            }
        }
        return result
    }
}
