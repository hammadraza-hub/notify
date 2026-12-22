package com.priorityalerts.mobile

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.PowerManager

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {
  private var countVisit = true

  override fun onCreate(savedInstanceState: Bundle?) {
    countVisit = savedInstanceState == null && !intent.getBooleanExtra("showReminders", false)
    // Set the theme to AppTheme BEFORE onCreate to support
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    setTheme(R.style.AppTheme)
    super.onCreate(null)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  override fun onNewIntent(intent: Intent) {
    countVisit = intent.action == Intent.ACTION_MAIN && !intent.getBooleanExtra("showReminders", false)
    setIntent(intent)
    super.onNewIntent(intent)
    PriorityAlertsUi.changed()
  }

  override fun onResume() {
    super.onResume()
    val returningFromAction = intent.getBooleanExtra("skipReviewVisit", false)
    intent.removeExtra("skipReviewVisit")
    if (countVisit && !returningFromAction) AppReview.onOpen(this)
    countVisit = false
  }

  override fun onStop() {
    // A focus change or permission dialog alone is not a new visit.
    countVisit = !isChangingConfigurations && getSystemService(PowerManager::class.java).isInteractive
    super.onStop()
  }

  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    PriorityAlertsUi.changed()
  }

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    * @see <a href="https://developer.android.com/reference/android/app/Activity#onBackPressed()">onBackPressed</a>
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }
}
