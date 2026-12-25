package com.vantri.peakzone.calls

import android.app.Activity
import android.content.Intent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.IntentFilter
import android.os.Bundle
import android.view.Gravity
import android.media.Ringtone
import android.media.RingtoneManager
import android.view.WindowManager
import android.widget.Button
import android.widget.ImageView
import android.graphics.BitmapFactory
import java.net.HttpURLConnection
import java.net.URL
import android.widget.LinearLayout
import android.widget.TextView

class PeakZoneIncomingCallActivity : Activity() {
    companion object { const val ACTION_CANCEL = "com.vantri.peakzone.CALL_CANCEL" }
    private val cancelReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val activeCallId = this@PeakZoneIncomingCallActivity.intent.getStringExtra("pz_call_id") ?: ""
            if (intent?.getStringExtra("pz_call_id") == activeCallId) finish()
        }
    }
    private var receiverRegistered = false
    private var incomingRingtone: Ringtone? = null

    @Suppress("UnspecifiedRegisterReceiverFlag")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        try {
            if (android.os.Build.VERSION.SDK_INT >= 33) registerReceiver(cancelReceiver, IntentFilter(ACTION_CANCEL), Context.RECEIVER_NOT_EXPORTED)
            else registerReceiver(cancelReceiver, IntentFilter(ACTION_CANCEL))
            receiverRegistered = true
        } catch (_: Exception) { }
        if (android.os.Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        startIncomingRingtone()
        val callId = intent.getStringExtra("pz_call_id") ?: ""
        val callerId = intent.getStringExtra("pz_caller_member_id") ?: ""
        val callerName = intent.getStringExtra("pz_caller_name") ?: "Thành viên PEAKZONE"
        val video = intent.getBooleanExtra("pz_video", false)
        val avatarUrl = intent.getStringExtra("pz_caller_avatar") ?: ""
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(36, 36, 36, 36)
            setBackgroundColor(android.graphics.Color.rgb(13, 29, 52))
        }
        layout.addView(TextView(this).apply { text = "PEAKZONE"; textSize = 20f; setTextColor(-1); gravity = Gravity.CENTER })
        val avatar = ImageView(this).apply { layoutParams = LinearLayout.LayoutParams(144, 144).apply { topMargin = 34; bottomMargin = 14 }; scaleType = ImageView.ScaleType.CENTER_CROP; setBackgroundColor(0xFF294767.toInt()) }
        layout.addView(avatar)
        if (avatarUrl.startsWith("https://")) Thread {
            try {
                val connection = (URL(avatarUrl).openConnection() as HttpURLConnection).apply { connectTimeout = 1800; readTimeout = 1800 }
                val bitmap = connection.inputStream.use { BitmapFactory.decodeStream(it) }
                if (bitmap != null) runOnUiThread { avatar.setImageBitmap(bitmap) }
            } catch (_: Exception) { }
        }.start()
        layout.addView(TextView(this).apply { text = callerName; textSize = 30f; setTextColor(-1); gravity = Gravity.CENTER; setPadding(0, 4, 0, 8) })
        layout.addView(TextView(this).apply { text = if (video) "Cuộc gọi video đến" else "Cuộc gọi thoại đến"; textSize = 16f; setTextColor(0xFFBBD4EC.toInt()); gravity = Gravity.CENTER })
        layout.addView(Button(this).apply { text = "NGHE MÁY"; setOnClickListener { act("answer", callId, callerId, callerName, video) } })
        layout.addView(Button(this).apply { text = "TỪ CHỐI"; setOnClickListener { act("decline", callId, callerId, callerName, video) } })
        setContentView(layout)
    }

    override fun onDestroy() {
        stopIncomingRingtone()
        if (receiverRegistered) try { unregisterReceiver(cancelReceiver) } catch (_: Exception) { }
        super.onDestroy()
    }

    private fun startIncomingRingtone() {
        try {
            val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            incomingRingtone = RingtoneManager.getRingtone(this, uri)
            if (android.os.Build.VERSION.SDK_INT >= 28) incomingRingtone?.isLooping = true
            incomingRingtone?.play()
        } catch (_: Exception) { }
    }

    private fun stopIncomingRingtone() {
        try { incomingRingtone?.stop() } catch (_: Exception) { }
        incomingRingtone = null
    }

    private fun act(action: String, callId: String, callerId: String, name: String, video: Boolean) {
        stopIncomingRingtone()
        getSystemService(android.app.NotificationManager::class.java).cancel(callId.hashCode())
        sendBroadcast(Intent(ACTION_CANCEL).setPackage(packageName).putExtra("pz_call_id", callId))
        startActivity(Intent(this, com.vantri.peakzone.MainActivity::class.java).apply {
            putExtra("pz_action", action); putExtra("pz_call_id", callId)
            putExtra("pz_caller_member_id", callerId); putExtra("pz_caller_name", name); putExtra("pz_video", video)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        })
        finish()
    }
}
