package com.priorityalerts.mobile

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.MediaPlayer
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import com.priorityalerts.bridge.R

class RingingActivity : Activity() {
    companion object {
        private var active: RingingActivity? = null

        internal fun intent(context: Context, payload: AlarmPayload) =
            payload.into(Intent(context, RingingActivity::class.java))
                .setData(uri(payload.key, "alarm"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

        internal fun stopIfShowing(key: String) {
            Handler(Looper.getMainLooper()).post {
                active?.takeIf { it.payload?.key == key }?.finish()
            }
        }
    }

    private val backgroundColor = Color.rgb(23, 34, 23)
    private val brandGreen = Color.rgb(20, 168, 0)
    private val brandInk = Color.rgb(9, 40, 4)
    private var payload: AlarmPayload? = null
    private var player: MediaPlayer? = null
    private val timer = Handler(Looper.getMainLooper())
    private var actionTaken = false
    private val stop = Runnable { releaseSound() }
    private val play = Runnable { startSound() }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val alert = AlarmPayload.from(intent) ?: run { finish(); return }
        payload = alert
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        buildScreen(alert)
    }

    private fun buildScreen(alert: AlarmPayload) {
        val locked = getSystemService(KeyguardManager::class.java).isKeyguardLocked
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(26), dp(44), dp(26), dp(38))
            setBackgroundColor(backgroundColor)
        }
        root.addView(TextView(this).apply {
            text = "PRIORITY ALERTS"
            textSize = 13f
            letterSpacing = 0.2f
            gravity = Gravity.CENTER
            setTextColor(brandGreen)
            typeface = Typeface.DEFAULT_BOLD
        })
        root.addView(TextView(this).apply {
            text = if (locked) "Priority alert" else alert.title
            textSize = 33f
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            maxLines = 4
            typeface = Typeface.DEFAULT_BOLD
            setPadding(0, dp(22), 0, dp(28))
        })
        root.addView(button("Dismiss", true) { close(Alerts.dismiss) })
        if (alert.key != "test") root.addView(button("Snooze 5 minutes", false) { close(Alerts.snooze) })
        if (!locked && alert.source != null) {
            root.addView(button("Open source app", false) {
                val launch = packageManager.getLaunchIntentForPackage(alert.source)
                close(Alerts.dismiss)
                if (launch != null) runCatching { startActivity(launch) }
            })
        }
        setContentView(root)
    }

    private fun button(label: String, strong: Boolean, action: () -> Unit) = Button(this).apply {
        text = label
        textSize = 17f
        isAllCaps = false
        typeface = Typeface.DEFAULT_BOLD
        setTextColor(if (strong) brandInk else Color.WHITE)
        background = GradientDrawable().apply {
            cornerRadius = dp(16).toFloat()
            setColor(if (strong) brandGreen else Color.rgb(47, 64, 45))
        }
        backgroundTintList = ColorStateList.valueOf(if (strong) brandGreen else Color.rgb(47, 64, 45))
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(52)).apply {
            topMargin = dp(12)
        }
        setOnClickListener { action() }
    }

    override fun onStart() {
        super.onStart()
        if (payload == null) return
        active?.takeIf { it !== this }?.finish()
        active = this
        timer.postDelayed(play, if (payload?.key == "test") 0 else 2100)
        timer.postDelayed(stop, 45_000)
    }

    private fun startSound() {
        if (actionTaken || isFinishing) return
        val manager = getSystemService(android.app.NotificationManager::class.java)
        val mode = manager.currentInterruptionFilter
        if (mode == android.app.NotificationManager.INTERRUPTION_FILTER_NONE ||
            mode == android.app.NotificationManager.INTERRUPTION_FILTER_PRIORITY) return
        runCatching {
            player = MediaPlayer.create(this, R.raw.priority_ping, Alerts.alarmAudio(), 0)
            player?.isLooping = true
            player?.start()
        }.onFailure { releaseSound() }
    }

    private fun releaseSound() {
        player?.release()
        player = null
    }

    private fun close(action: String) {
        if (actionTaken) return
        actionTaken = true
        releaseSound()
        val alert = payload
        val context = applicationContext
        if (alert != null) Runtime.worker.execute { handleAlertAction(context, alert, action) }
        finish()
    }

    override fun onStop() {
        timer.removeCallbacks(play)
        timer.removeCallbacks(stop)
        releaseSound()
        if (active === this) active = null
        super.onStop()
    }

    @Deprecated("Use the default back behavior when no alarm is active.")
    override fun onBackPressed() = close(Alerts.dismiss)

    private fun dp(value: Int) = (resources.displayMetrics.density * value).toInt()
}
