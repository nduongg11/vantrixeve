package com.vantri.peakzone.calls

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.app.NotificationManager

class PeakZoneCallActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.getStringExtra("pz_action") ?: return
        val callId = intent.getStringExtra("pz_call_id") ?: return
        val launch = Intent(context, com.vantri.peakzone.MainActivity::class.java).apply {
            putExtra("pz_action", action)
            putExtra("pz_call_id", callId)
            putExtra("pz_caller_member_id", intent.getStringExtra("pz_caller_member_id") ?: "")
            putExtra("pz_caller_name", intent.getStringExtra("pz_caller_name") ?: "Thành viên")
            putExtra("pz_video", intent.getBooleanExtra("pz_video", false))
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        context.startActivity(launch)
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(callId.hashCode())
    }
}
