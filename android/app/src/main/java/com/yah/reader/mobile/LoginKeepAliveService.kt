package com.yah.reader.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper

/**
 * Keeps the process in the foreground while the official WeRead login page is
 * waiting for the WeChat confirmation. Android otherwise freezes a cached app
 * after a few seconds in the background, which aborts the page's getLoginInfo
 * request and loses the login result.
 */
class LoginKeepAliveService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private val stopRunnable = Runnable { stopSelf() }

  override fun onCreate() {
    super.onCreate()
    val channelId = "yah_login_keepalive"
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (manager.getNotificationChannel(channelId) == null) {
        manager.createNotificationChannel(
          NotificationChannel(
            channelId,
            "登录等待",
            NotificationManager.IMPORTANCE_LOW
          )
        )
      }
    }

    val launch = Intent(this, MainActivity::class.java)
    val pending = PendingIntent.getActivity(
      this,
      0,
      launch,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val builder =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(this, channelId)
      } else {
        Notification.Builder(this)
      }
    val notification = builder
      .setContentTitle("YAH 正在等待微信登录")
      .setContentText("扫码确认后回到 YAH 完成登录")
      .setSmallIcon(android.R.drawable.stat_notify_sync)
      .setOngoing(true)
      .setContentIntent(pending)
      .build()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(1001, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } else {
      startForeground(1001, notification)
    }
    handler.postDelayed(stopRunnable, 5 * 60 * 1000L)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    handler.removeCallbacks(stopRunnable)
    handler.postDelayed(stopRunnable, 5 * 60 * 1000L)
    return START_STICKY
  }

  override fun onDestroy() {
    handler.removeCallbacks(stopRunnable)
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
