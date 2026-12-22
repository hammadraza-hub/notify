package com.priorityalerts.mobile

import android.app.Activity
import android.app.KeyguardManager
import android.content.Intent
import expo.modules.kotlin.Promise
import org.json.JSONArray
import org.json.JSONObject

internal class SettingsFiles {
    @Volatile var unlocked=false
    @Volatile private var pending:Promise?=null
    private var task=""
    private var preview:JSONObject?=null

    @Suppress("DEPRECATION")
    fun start(activity:Activity, action:String, promise:Promise) {
        if(pending!=null) { promise.reject("busy","Finish the previous action first.",null); return }
        val options=Options(activity)
        try {
            if(action=="apply") {
                val config=requireNotNull(preview)
                preview=null
                Runtime.worker.execute {
                    try { promise.resolve(Options(activity).importConfig(config,true)) }
                    catch(e:Exception){ promise.reject("import","Could not restore these settings.",e) }
                }
                return
            }
            val intent=when(action) {
                "auth" -> requireNotNull(activity.getSystemService(KeyguardManager::class.java)
                    .createConfirmDeviceCredentialIntent("Priority Alerts","Unlock saved messages")) { "Set a secure Android screen lock first." }
                "import" -> Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                else -> {
                    require(action in listOf("json","csv","rules"))
                    require(!options.lock || unlocked) { "Unlock saved messages first." }
                    val ext=if(action=="csv") "csv" else "json"
                    val name=if(action=="rules") "rules" else "history"
                    Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(if(ext=="csv") "text/csv" else "application/json")
                        .putExtra(Intent.EXTRA_TITLE,"priority-$name.$ext")
                }
            }
            task=action
            pending=promise
            activity.startActivityForResult(intent,21807)
        } catch(e:Exception) {pending=null;promise.reject("settings",e.message ?: "Action unavailable.",e)}
    }

    fun result(activity:Activity, code:Int, result:Int, data:Intent?) {
        if(code!=21807) return
        val promise=pending ?: return
        val action=task
        pending=null
        if(result!=Activity.RESULT_OK) { promise.resolve("");return }
        if(action=="auth") { unlocked=true; promise.resolve("ok"); Runtime.changed();return }
        val destination=data?.data
        if(destination==null || destination.scheme!="content") {promise.reject("uri","Choose a document provider.",null);return}
        val context=activity.applicationContext
        Runtime.worker.execute {
            try {
                val options=Options(context)
                if(action=="import") {
                    val bytes=ByteArray(262145)
                    var length=0
                    requireNotNull(context.contentResolver.openInputStream(destination)).use { stream ->
                        while(length<bytes.size) {
                            val n=stream.read(bytes,length,bytes.size-length)
                            if(n<=0) break
                            length+=n
                        }
                    }
                    require(length in 1..262144)
                    val obj=JSONObject(String(bytes,0,length,Charsets.UTF_8))
                    val summary=options.importConfig(obj,false)
                    preview=obj
                    promise.resolve(summary)
                } else {
                    requireNotNull(context.contentResolver.openOutputStream(destination,"wt")).bufferedWriter().use { writer ->
                        if(action=="rules") writer.write(options.backup().toString(2))
                        else {
                            val store=LocalStore.get(context)
                            val fields=listOf("source","app","received","title","body","matched","outcome")
                            val csv=action=="csv"
                            writer.write(if(csv) fields.joinToString(",")+"\r\n" else "[")
                            var count=0
                            while(true) {
                                val rows=store.history("",100,count)
                                if(rows.isEmpty()) break
                                for(row in rows) {
                                    if(csv) writer.write(fields.joinToString(","){ csvCell(row[it]?.toString().orEmpty()) }+"\r\n")
                                    else {
                                        if(count>0) writer.write(",")
                                        writer.write(JSONObject(row).toString())
                                    }
                                    count++
                                }
                            }
                            if(!csv) writer.write("]")
                        }
                    }
                    promise.resolve("Saved")
                }
            } catch(e:Exception) { promise.reject("document","Check file format, permissions and storage. The operation could not be completed.",e) }
        }
    }

    private fun csvCell(s:String):String {
        val prefix=if(s.trimStart().firstOrNull() in listOf('=','+','-','@')) "'" else ""
        return "\""+prefix+s.replace("\"","\"\"")+"\""
    }
}
