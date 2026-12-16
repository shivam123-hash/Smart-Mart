package com.smart

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    createNotificationChannels()
    loadReactNative(this)
  }

  private fun createNotificationChannels() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java) ?: return

    val ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
    val ringtoneAttrs = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()

    val deliveryOfferChannel = NotificationChannel(
      "delivery_offer",
      "Delivery Offers",
      NotificationManager.IMPORTANCE_HIGH,
    ).apply {
      description = "High-priority ringing alerts for incoming delivery assignments"
      enableVibration(true)
      setSound(ringtoneUri, ringtoneAttrs)
    }

    val orderUpdatesChannel = NotificationChannel(
      "order_updates",
      "Order Updates",
      NotificationManager.IMPORTANCE_HIGH,
    ).apply {
      description = "Order confirmation, dispatch, and delivery notifications"
      enableVibration(true)
    }

    manager.createNotificationChannel(deliveryOfferChannel)
    manager.createNotificationChannel(orderUpdatesChannel)
  }
}
