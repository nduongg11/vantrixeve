package com.vantri.peakzone.calls

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.drawable.Icon
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.graphics.drawable.IconCompat
import com.getcapacitor.BridgeActivity
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.net.HttpURLConnection
import java.net.URL

class PeakZoneFirebaseMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        super.onNewToken(token)
        // The WebView bridge registers this token after the member joins a lobby.
        PeakZoneCallPlugin.emitFcmToken(token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val data = message.data
        val callId = data["call_id"] ?: return
        if (data["call_action"] == "cancel") {
            getSystemService(NotificationManager::class.java).cancel(callId.hashCode())
            sendBroadcast(Intent(PeakZoneIncomingCallActivity.ACTION_CANCEL).setPackage(packageName).putExtra("pz_call_id", callId))
            return
        }
        val callerName = data["caller_name"] ?: "Thành viên PEAKZONE"
        val callerId = data["caller_member_id"] ?: ""
        val video = data["call_mode"] == "video"
        val expiresAt = (data["expires_at"] ?: "").toLongOrNull() ?: 0L
        if (expiresAt > 0 && expiresAt < System.currentTimeMillis()) return
        showIncomingCall(callId, callerId, callerName, data["caller_avatar"] ?: "", video)
    }

    private fun showIncomingCall(callId: String, callerId: String, name: String, avatarUrl: String, video: Boolean) {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(NotificationChannel("pz_calls", "Cuộc gọi PEAKZONE", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Thông báo cuộc gọi đến PEAKZONE"
                lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 400, 180, 400, 180, 800)
                setSound(android.provider.Settings.System.DEFAULT_NOTIFICATION_URI, android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build())
            })
        }
        val answerIntent = actionIntent("answer", callId, callerId, name, video, 101)
        val declineIntent = actionIntent("decline", callId, callerId, name, video, 102)
        val fullScreen = Intent(this, PeakZoneIncomingCallActivity::class.java).apply {
            putExtra("pz_call_id", callId); putExtra("pz_caller_member_id", callerId)
            putExtra("pz_caller_name", name); putExtra("pz_caller_avatar", avatarUrl); putExtra("pz_video", video)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        val fullScreenPending = PendingIntent.getActivity(this, callId.hashCode(), fullScreen, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val personIcon = loadAvatar(avatarUrl)?.let { IconCompat.createWithBitmap(it) }
        val person = Person.Builder().setName(name).setImportant(true).apply { if (personIcon != null) setIcon(personIcon) }.build()
        val builder = NotificationCompat.Builder(this, "pz_calls")
            .setSmallIcon(if (applicationInfo.icon != 0) applicationInfo.icon else android.R.drawable.sym_call_incoming)
            .setContentTitle("Cuộc gọi ${if (video) "video" else "thoại"} đến")
            .setContentText("$name đang gọi cho bạn")
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setFullScreenIntent(fullScreenPending, true)
            .setContentIntent(fullScreenPending)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setStyle(NotificationCompat.CallStyle.forIncomingCall(person, declineIntent, answerIntent))
        } else {
            builder.addAction(0, "Từ chối", declineIntent).addAction(0, "Nghe máy", answerIntent)
        }
        manager.notify(callId.hashCode(), builder.build())
    }

    private fun actionIntent(action: String, callId: String, callerId: String, name: String, video: Boolean, request: Int): PendingIntent {
        val intent = Intent(this, PeakZoneCallActionReceiver::class.java).apply {
            this.action = "com.vantri.peakzone.CALL_$action"
            putExtra("pz_action", action); putExtra("pz_call_id", callId)
            putExtra("pz_caller_member_id", callerId); putExtra("pz_caller_name", name); putExtra("pz_video", video)
        }
        return PendingIntent.getBroadcast(this, request + callId.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun loadAvatar(url: String): Bitmap? {
        if (!url.startsWith("https://")) return null
        return try {
            val conn = (URL(url).openConnection() as HttpURLConnection).apply { connectTimeout = 1800; readTimeout = 1800 }
            conn.inputStream.use { BitmapFactory.decodeStream(it) }
        } catch (_: Exception) { null }
    }
}
