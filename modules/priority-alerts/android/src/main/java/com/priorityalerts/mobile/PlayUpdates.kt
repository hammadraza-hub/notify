package com.priorityalerts.mobile

import android.app.Activity
import android.content.Context
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallException
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallErrorCode
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability
import expo.modules.kotlin.Promise

internal object UpdateStatus {
    fun progress(status: Int): String? = when (status) {
        InstallStatus.PENDING, InstallStatus.DOWNLOADING -> "downloading"
        InstallStatus.DOWNLOADED -> "ready"
        InstallStatus.INSTALLING -> "installing"
        InstallStatus.INSTALLED -> "current"
        InstallStatus.CANCELED -> "cancelled"
        InstallStatus.FAILED -> "failed"
        else -> null
    }

    fun check(status: Int, availability: Int, allowed: Boolean): String {
        // Failed and cancelled attempts must not prevent a fresh request.
        if (status != InstallStatus.FAILED && status != InstallStatus.CANCELED) {
            progress(status)?.let { return it }
        }
        return when (availability) {
            UpdateAvailability.UPDATE_AVAILABLE -> if (allowed) "available" else "restricted"
            UpdateAvailability.UPDATE_NOT_AVAILABLE -> "current"
            else -> "failed"
        }
    }

    fun failure(code: Int?) = when (code) {
        InstallErrorCode.ERROR_APP_NOT_OWNED -> "unlinked"
        InstallErrorCode.ERROR_PLAY_STORE_NOT_FOUND, InstallErrorCode.ERROR_API_NOT_AVAILABLE -> "unsupported"
        InstallErrorCode.ERROR_INSTALL_NOT_ALLOWED -> "restricted"
        else -> "failed"
    }
}

internal class PlayUpdates(context: Context, emit: (String) -> Unit) {
    private val manager = AppUpdateManagerFactory.create(context.applicationContext)
    private val options = AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build()
    private val listener = InstallStateUpdatedListener { state ->
        UpdateStatus.progress(state.installStatus())?.let(emit)
    }

    fun observe() = manager.registerListener(listener)
    fun stop() = manager.unregisterListener(listener)

    fun request(action: String, activity: Activity?, promise: Promise) {
        require(action in setOf("check", "start", "complete"))
        fun failed(error: Exception?) {
            promise.resolve(UpdateStatus.failure((error as? InstallException)?.errorCode))
        }
        // Each Play consent flow needs fresh, single-use AppUpdateInfo.
        manager.appUpdateInfo.addOnCompleteListener { task ->
            if (!task.isSuccessful) {
                failed(task.exception)
                return@addOnCompleteListener
            }
            try {
                val info = task.result
                val status = UpdateStatus.check(info.installStatus(), info.updateAvailability(),
                    info.isUpdateTypeAllowed(options))
                when {
                    action == "check" -> promise.resolve(status)
                    activity == null || activity.isFinishing || activity.isDestroyed || !activity.hasWindowFocus() ->
                        promise.resolve("failed")
                    action == "start" && status == "available" -> {
                        activity.intent.putExtra("skipReviewVisit", true)
                        manager.startUpdateFlow(info, activity, options).addOnCompleteListener { result ->
                            if (!result.isSuccessful) failed(result.exception)
                            else promise.resolve(when (result.result) {
                                Activity.RESULT_OK -> "downloading"
                                Activity.RESULT_CANCELED -> "cancelled"
                                else -> "failed"
                            })
                        }
                    }
                    action == "complete" && status == "ready" ->
                        manager.completeUpdate().addOnCompleteListener { result ->
                            if (result.isSuccessful) promise.resolve("installing") else failed(result.exception)
                        }
                    else -> promise.resolve(status)
                }
            } catch (error: Exception) {
                failed(error)
            }
        }
    }
}
