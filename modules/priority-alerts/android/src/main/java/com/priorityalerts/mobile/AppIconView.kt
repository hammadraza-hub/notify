package com.priorityalerts.mobile

import android.content.Context
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class AppIconView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
    private var sourcePackage: String? = null
    private var request: Job? = null

    fun setSource(source: String) {
        if (sourcePackage == source) return
        request?.cancel()
        sourcePackage = source
        foreground = null
        if (isAttachedToWindow) loadIcon()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (foreground == null) loadIcon()
    }

    override fun onDetachedFromWindow() {
        request?.cancel()
        super.onDetachedFromWindow()
    }

    private fun loadIcon() {
        val source = sourcePackage ?: return
        val packages = context.packageManager
        request = appContext.mainQueue.launch {
            foreground = withContext(Dispatchers.IO) {
                try {
                    packages.getApplicationIcon(source)
                } catch (_: Exception) {
                    // A history entry can outlive the installed app.
                    packages.defaultActivityIcon
                }
            }
        }
    }
}
