package com.yah.reader.mobile

import android.content.Intent
import android.os.Build
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

class BackgroundWorkModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {

  override fun getName() = "BackgroundWork"

  @ReactMethod
  fun start(title: String, text: String) {
    dispatch(title, text)
  }

  @ReactMethod
  fun update(title: String, text: String) {
    dispatch(title, text)
  }

  private fun dispatch(title: String, text: String) {
    val intent = Intent(context, BackgroundWorkService::class.java).apply {
      putExtra("title", title)
      putExtra("text", text)
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
    } catch (_: Throwable) {
      // Background start restrictions can reject the service; the JS task
      // still runs while the app process is alive.
    }
  }

  @ReactMethod
  fun stop() {
    try {
      context.stopService(Intent(context, BackgroundWorkService::class.java))
    } catch (_: Throwable) {
      // Ignore.
    }
  }
}

class BackgroundWorkPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(BackgroundWorkModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
