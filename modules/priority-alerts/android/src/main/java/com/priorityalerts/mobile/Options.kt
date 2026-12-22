package com.priorityalerts.mobile

import android.app.job.*
import android.content.ComponentName
import android.content.Context
import org.json.JSONObject
import java.util.Calendar

internal class Options(val context: Context) {
    private val prefs = context.getSharedPreferences("alert_options", Context.MODE_PRIVATE)
    val data = JSONObject(prefs.getString("settings", "{}") ?: "{}")
    val snooze get() = data.optInt("snooze", 5).coerceIn(1, 60)
    val lock get() = data.optBoolean("lock")
    val keepText get() = data.optBoolean("keepText", true)
    val days get() = data.optInt("days", 7).coerceIn(1, 90)
    val vibrate get() = data.optBoolean("vibrate", true)
    val roman get() = when(data.optString("language","system")) {
        "system" -> java.util.Locale.getDefault().language == "ur"
        else -> data.optString("language") == "ur"
    }
    private fun window(start: Int, end: Int): Boolean {
        val now = Calendar.getInstance()
        val minutes = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE)
        return if (start <= end) minutes in start until end else minutes >= start || minutes < end
    }
    val quiet get() = data.optBoolean("quiet") && window(data.optInt("quietStart",1320), data.optInt("quietEnd",420))
    fun matches(entry: Incoming, key: String): Boolean {
        val rules = data.optJSONArray(key) ?: return false
        val work = window(data.optInt("workStart",540),data.optInt("workEnd",1020))
        return (0 until rules.length()).any {
            val rule = rules.getJSONObject(it)
            val value = rule.getString("value")
            val time = rule.getString("time")
            (time == "any" || (time == "work") == work) && when(rule.getString("field")) {
                "sender" -> entry.title.equals(value,true)
                "chat" -> entry.conversationName?.equals(value,true) == true
                else -> entry.body.contains(value,true) || entry.title.contains(value,true)
            }
        }
    }
    fun follow(entry: Incoming, app: String, store: LocalStore) {
        val mode = data.optString("followMode","off")
        if (mode == "off" || !matches(entry,"followRules")) return
        val due = if (mode == "pending") 0L else System.currentTimeMillis() + data.optInt("delay",15)*60000L
        val item = store.addReminder(if (roman) "$app par jawab dein" else "Reply in $app", entry.source,due,false)
        if (due != 0L) Reminders.schedule(context,item)
        RustBackend.reconcileFollowUps(context)
    }

    // Only these keys may enter a settings backup. Never restore permissions or monitoring consent.
    private val portable = setOf("workStart","workEnd","alarmRules","followRules","followMode","delay",
        "snooze","vibrate","volume","repeats","profile","icon","colour","quiet","quietStart","quietEnd")
    fun backup(): JSONObject {
        val config = JSONObject()
        portable.forEach { if (data.has(it)) config.put(it,data.get(it)) }
        val p=Preferences(context)
        return JSONObject().put("format","priority-alerts/1").put("options",config)
            .put("apps",org.json.JSONArray(p.selectedApps.sorted())).put("allApps",p.allApps)
            .put("keywords",org.json.JSONArray(p.keywords)).put("mode",p.alertMode.id)
    }
    fun importConfig(obj:JSONObject,apply:Boolean):String {
        require(obj.getString("format")=="priority-alerts/1")
        val config=obj.getJSONObject("options")
        require(config.keys().asSequence().all { it in portable })
        val apps=obj.getJSONArray("apps")
        val words=obj.getJSONArray("keywords")
        require(apps.length()<=2000 && words.length()<=25)
        val packages=(0 until apps.length()).map { apps.getString(it) }.toSet()
        require(packages.all { it.matches(Regex("[A-Za-z0-9_.]{1,255}")) })
        val keywords=(0 until words.length()).map { words.getString(it) }
        require(keywords.all { it.isNotBlank() && it.length<=80 && !it.contains(',') && !it.contains('\n') })
        val mode=AlertMode.parse(obj.getString("mode"))
        val all=obj.getBoolean("allApps")
        val current=Preferences(context)
        require(!current.enabled || all || packages.isNotEmpty()) { "Pause monitoring before importing an empty selection." }
        portable.forEach { data.remove(it) }
        merge(config)
        if(apply) {
            val previous=prefs.getString("settings","{}")
            persist()
            try {
                current.save(current.enabled,all,packages,keywords.joinToString(", "),current.fullScreen,mode)
            } catch (e:Exception) {
                prefs.edit().putString("settings",previous).commit()
                throw e
            }
            RustBackend.invalidateWatchedApps()
            Runtime.changed()
        }
        val scope=if(all) "ALL eligible apps" else "${packages.size} watched apps"
        return "$scope · ${keywords.size} keywords · ${mode.id} mode\n${config.optJSONArray("alarmRules")?.length() ?: 0} alarm rules · follow-ups ${config.optString("followMode","off")}\nReplaces app selection, keywords, rules and alarm preferences. Existing chat filters stay on this phone."
    }
    fun merge(changes:JSONObject) {
        for(k in changes.keys()) {
            val v=changes.get(k)
            val valid=when(k) {
                "quiet","keepText","heartbeat","vibrate","lock","wallpaper" -> v is Boolean
                "snooze" -> v is Int && v in 1..60
                "days" -> v in listOf(1,3,7,14,30,90)
                "delay" -> v is Int && v in 1..1440
                "quietStart","quietEnd","workStart","workEnd" -> v is Int && v in 0..1439
                "volume" -> v is Int && v in 10..100
                "repeats" -> v is Int && v in 0..10
                "theme" -> v in listOf("light","dark","system")
                "language" -> v in listOf("system","en","ur")
                "icon" -> v in listOf("Bell","Star","Clock")
                "colour" -> v in listOf("Default","Blue","Orange","Purple")
                "profile" -> v in listOf("Default","Gentle","Strong","Custom")
                "followMode" -> v in listOf("off","pending","schedule")
                "alarmRules","followRules" -> v is org.json.JSONArray && v.length()<=50 && (0 until v.length()).all {
                    val rule=v.getJSONObject(it)
                    rule.getString("field") in listOf("sender","chat","words") &&
                        rule.getString("time") in listOf("any","work","outside") &&
                        rule.getString("value").trim().length in 1..80 && rule.length()==3
                }
                else -> false
            }
            require(valid) { "Invalid setting: $k" }
            data.put(k,v)
        }
        require(data.optInt("quietStart",1320)!=data.optInt("quietEnd",420) &&
            data.optInt("workStart",540)!=data.optInt("workEnd",1020)) { "Choose different start and end times." }
    }
    fun persist() {
        check(prefs.edit().putString("settings",data.toString()).commit())
    }
}

class ListenerCheckJob: JobService() {
    override fun onStartJob(params:JobParameters):Boolean {
        if(Options(this).data.optBoolean("heartbeat")) CaptureService.reconnectIfNeeded(this,CaptureService.hasAccess(this))
        return false
    }
    override fun onStopJob(params:JobParameters)=false
    companion object {
        fun update(context:Context, enabled:Boolean) {
            val scheduler=context.getSystemService(JobScheduler::class.java)
            if(!enabled) scheduler.cancel(31780)
            else check(scheduler.schedule(JobInfo.Builder(31780,ComponentName(context, ListenerCheckJob::class.java))
                .setPeriodic(30*60_000L).setPersisted(true).build())==JobScheduler.RESULT_SUCCESS)
        }
    }
}
