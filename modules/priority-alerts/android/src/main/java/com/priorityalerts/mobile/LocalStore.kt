package com.priorityalerts.mobile

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.os.Handler
import android.os.Looper
import java.util.Locale
import java.util.concurrent.Executors

internal object Runtime {
    val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    @Volatile var connected = false
        private set
    @Volatile var changes: (() -> Unit)? = null
    @Volatile var lastCapture = "No watched notification processed since start"
        private set

    fun captureResult(result: String) {
        lastCapture = result
        changed()
    }

    fun connection(active: Boolean) {
        connected = active
        changed()
    }

    fun changed() {
        main.post { changes?.invoke() }
    }
}

internal enum class AlertMode(val id: String) {
    ALL("all"), KEYWORDS("keywords"), HISTORY("history");

    fun shouldAlert(match: String?) = this == ALL || (this == KEYWORDS && match != null)

    companion object {
        fun parse(value: String) = requireNotNull(entries.find { it.id == value }) { "Unknown alert mode." }
    }
}

internal class Preferences(context: Context) {
    private val data = context.getSharedPreferences("monitor", Context.MODE_PRIVATE)
    val enabled get() = data.getBoolean("enabled", false)
    val allApps get() = data.getBoolean("allApps", false)
    val selectedApps: Set<String> get() = data.getStringSet("selected", emptySet())?.toSet().orEmpty()
    val keywords: List<String> get() = splitKeywords(data.getString("keywords", "urgent, asap, emergency").orEmpty())
    val fullScreen get() = data.getBoolean("fullScreen", false)
    // Preserve the previous explicit opt-out (an empty keyword list) on upgrade.
    val alertMode: AlertMode get() = data.getString("alertMode", null)?.let { AlertMode.parse(it) }
        ?: if (keywords.isEmpty()) AlertMode.HISTORY else AlertMode.ALL

    fun watches(packageName: String) = enabled && (allApps || packageName in selectedApps)

    fun save(enabled: Boolean, allApps: Boolean, selectedApps: Set<String>, keywords: String, fullScreen: Boolean, alertMode: AlertMode) {
        check(data.edit().putBoolean("enabled", enabled).putBoolean("allApps", allApps)
            .putString("alertMode", alertMode.id)
            .putStringSet("selected", selectedApps).putString("keywords", keywords)
            .putBoolean("fullScreen", fullScreen).commit())
    }
}

internal fun splitKeywords(input: String) = input.split(',', '\n')
    .map { it.trim().lowercase(Locale.ROOT) }
    .filter { it.isNotBlank() && it.length <= 80 }
    .distinct()
    .take(25)

internal fun matchingKeyword(text: String, keywords: List<String>): String? {
    val normalized = text.lowercase(Locale.ROOT)
    return keywords.firstOrNull { word ->
        Regex("(?<![\\p{L}\\p{N}_])" + Regex.escape(word) + "(?![\\p{L}\\p{N}_])")
            .containsMatchIn(normalized)
    }
}

internal data class Incoming(
    val source: String,
    val notificationKey: String,
    val title: String,
    val body: String,
    val postedAt: Long,
    val messageTimestamp: Long?,
    val conversationId: String?,
    val conversationName: String?,
)

internal data class Reminder(
    val id: Long,
    val title: String,
    val source: String?,
    val due: Long,
    val loud: Boolean,
    val state: String,
    val revision: Long,
) {
    fun asMap() = mapOf(
        "id" to id, "title" to title, "source" to source, "due" to due,
        "loud" to loud, "state" to state, "revision" to revision,
    )
}

internal class LocalStore private constructor(private val context: Context) :
    SQLiteOpenHelper(context, "priority_alerts.db", null, 2) {
    companion object {
        @Volatile private var instance: LocalStore? = null
        fun get(context: Context): LocalStore = instance ?: synchronized(this) {
            instance ?: LocalStore(context.applicationContext).also { instance = it }
        }
        const val duplicateWindow = 12_000L
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""CREATE TABLE history (
            id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, app_label TEXT NOT NULL,
            title TEXT NOT NULL, body TEXT NOT NULL, received INTEGER NOT NULL,
            matched TEXT, outcome TEXT NOT NULL, flag TEXT NOT NULL DEFAULT ''
        )""")
        db.execSQL("CREATE INDEX history_received ON history (received DESC, id DESC)")
        db.execSQL("""CREATE TABLE seen (
            fingerprint TEXT PRIMARY KEY, expires INTEGER NOT NULL
        )""")
        db.execSQL("""CREATE TABLE reminders (
            id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, source TEXT, due INTEGER NOT NULL,
            loud INTEGER NOT NULL, state TEXT NOT NULL, revision INTEGER NOT NULL
        )""")
        db.execSQL("CREATE INDEX reminders_due ON reminders (state, due)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if(oldVersion<2) db.execSQL("ALTER TABLE history ADD COLUMN flag TEXT NOT NULL DEFAULT ''")
    }

    fun addHistory(event: Incoming, appLabel: String, fingerprint: String, matched: String?): Long? {
        val now = System.currentTimeMillis()
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.delete("seen", "expires <= ?", arrayOf(now.toString()))
            val inserted = db.insertWithOnConflict("seen", null, ContentValues().apply {
                put("fingerprint", fingerprint)
                put("expires", now + if (event.messageTimestamp == null) duplicateWindow else 600_000L)
            }, SQLiteDatabase.CONFLICT_IGNORE)
            if (inserted == -1L) return null
            val id = db.insertOrThrow("history", null, ContentValues().apply {
                put("source", event.source)
                put("app_label", appLabel)
                put("title", event.title)
                put("body", event.body)
                put("received", event.postedAt)
                put("matched", matched)
                put("outcome", if (matched == null) "saved" else "matched")
            })
            pruneHistory(db, now)
            db.setTransactionSuccessful()
            return id
        } finally {
            db.endTransaction()
        }
    }

    fun updateHistory(id: Long, outcome: String) {
        writableDatabase.update("history", ContentValues().apply { put("outcome", outcome) },
            "id = ?", arrayOf(id.toString()))
    }

    fun history(query: String, limit: Int, offset: Int): List<Map<String, Any?>> {
        pruneHistory(writableDatabase, System.currentTimeMillis())
        val parts = query.trim().lowercase(Locale.ROOT).take(160)
        val filter = if (parts.isBlank()) "" else
            " WHERE instr(lower(source || ' ' || app_label || ' ' || title || ' ' || body), ?) > 0"
        val args = if (filter.isEmpty()) emptyArray() else arrayOf(parts)
        return readableDatabase.rawQuery(
            "SELECT * FROM history$filter ORDER BY (flag='pinned') DESC, (flag='archived') ASC, received DESC, id DESC LIMIT $limit OFFSET $offset", args
        ).use { cursor ->
            buildList {
                while (cursor.moveToNext()) add(mapOf(
                    "id" to cursor.long("id"), "source" to cursor.string("source"),
                    "app" to cursor.string("app_label"), "title" to cursor.string("title"),
                    "body" to cursor.string("body"), "received" to cursor.long("received"),
                    "matched" to cursor.string("matched"), "outcome" to cursor.string("outcome"),
                    "flag" to cursor.string("flag"),
                ))
            }
        }
    }

    fun clearHistory() { writableDatabase.delete("history", null, null) }
    fun deleteHistory(id: Long) { writableDatabase.delete("history", "id = ?", arrayOf(id.toString())) }

    fun bookmark(id:Long, flag:String) {
        require(flag in listOf("pinned","archived",""))
        writableDatabase.update("history",ContentValues().apply {put("flag",flag)},"id = ?",arrayOf(id.toString()))
    }
    private fun pruneHistory(db: SQLiteDatabase, now: Long) {
        val keepHistory=Options(context).days*86_400_000L
        db.delete("history", "flag='' AND received < ?", arrayOf((now - keepHistory).toString()))
        db.execSQL("DELETE FROM history WHERE id IN (SELECT id FROM history WHERE flag='' ORDER BY received DESC, id DESC LIMIT -1 OFFSET 2000)")
    }

    fun addReminder(title: String, source: String?, due: Long, loud: Boolean): Reminder {
        val state = if (due == 0L) "pending" else "scheduled"
        val id = writableDatabase.insertOrThrow("reminders", null, ContentValues().apply {
            put("title", title)
            put("source", source)
            put("due", due)
            put("loud", if (loud) 1 else 0)
            put("state", state)
            put("revision", 1L)
        })
        return Reminder(id, title, source, due, loud, state, 1)
    }

    fun updateReminder(id: Long, title: String, source: String?, due: Long, loud: Boolean): Reminder? {
        val previous = reminder(id) ?: return null
        val revision = previous.revision + 1
        val state = if (due == 0L) "pending" else "scheduled"
        val changed = writableDatabase.update("reminders", ContentValues().apply {
            put("title", title)
            put("source", source)
            put("due", due)
            put("loud", if (loud) 1 else 0)
            put("state", state)
            put("revision", revision)
        }, "id = ? AND revision = ?", arrayOf(id.toString(), previous.revision.toString()))
        return if (changed == 1) Reminder(id, title, source, due, loud, state, revision) else null
    }

    fun reminder(id: Long): Reminder? =
        readableDatabase.query("reminders", null, "id = ?", arrayOf(id.toString()),
            null, null, null).use { if (it.moveToFirst()) it.toReminder() else null }

    fun reminders(onlyScheduled: Boolean = false): List<Reminder> =
        readableDatabase.query("reminders", null,
            if (onlyScheduled) "state = 'scheduled'" else null, null, null, null,
            "CASE state WHEN 'done' THEN 1 ELSE 0 END, due ASC").use {
            buildList { while (it.moveToNext()) add(it.toReminder()) }
        }

    fun deliver(id: Long, revision: Long): Reminder? {
        val item = reminder(id) ?: return null
        if (item.revision != revision || item.state != "scheduled") return null
        val changed = writableDatabase.update("reminders", ContentValues().apply { put("state", "due") },
            "id = ? AND revision = ? AND state = 'scheduled'", arrayOf(id.toString(), revision.toString()))
        return if (changed == 1) item.copy(state = "due") else null
    }

    fun moveReminder(id: Long, due: Long): Reminder? {
        val item = reminder(id) ?: return null
        val revision = item.revision + 1
        writableDatabase.update("reminders", ContentValues().apply {
            put("due", due)
            put("revision", revision)
            put("state", "scheduled")
        }, "id = ?", arrayOf(id.toString()))
        return item.copy(due = due, revision = revision, state = "scheduled")
    }

    fun finishReminder(id: Long) {
        writableDatabase.update("reminders", ContentValues().apply { put("state", "done") },
            "id = ?", arrayOf(id.toString()))
    }

    fun deleteReminder(id: Long) {
        writableDatabase.delete("reminders", "id = ?", arrayOf(id.toString()))
    }

    private fun Cursor.toReminder() = Reminder(long("id"), string("title").orEmpty(), string("source"),
        long("due"), long("loud") != 0L, string("state").orEmpty(), long("revision"))
}

private fun Cursor.string(key: String): String? = getString(getColumnIndexOrThrow(key))
private fun Cursor.long(key: String): Long = getLong(getColumnIndexOrThrow(key))
