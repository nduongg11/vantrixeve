package com.vantri.peakzone.calls

import android.content.Intent
import android.Manifest
import android.os.Build
import android.app.NotificationManager
import android.net.Uri
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.PermissionState
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.firebase.messaging.FirebaseMessaging

@CapacitorPlugin(
    name = "PeakZoneCallKit",
    permissions = [Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS])]
)
class PeakZoneCallPlugin : Plugin() {
    companion object {
        @Volatile private var active: PeakZoneCallPlugin? = null
        private const val PREFS = "peakzone_native_calls"
        private const val PENDING = "pending_call_action"
        @Volatile private var pendingActionJson: String? = null

        fun takePendingAction(): String? = pendingActionJson.also { pendingActionJson = null }

        fun emitFcmToken(token: String) {
            active?.notifyListeners("fcmToken", JSObject().put("token", token))
        }

        fun deliverAction(context: android.content.Context, contextIntent: Intent?) {
            val action = contextIntent?.getStringExtra("pz_action") ?: return
            val callId = contextIntent.getStringExtra("pz_call_id") ?: return
            val value = JSObject().apply {
                put("action", action)
                put("callId", callId)
                put("callerMemberId", contextIntent.getStringExtra("pz_caller_member_id") ?: "")
                put("callerName", contextIntent.getStringExtra("pz_caller_name") ?: "Thành viên")
                put("video", contextIntent.getBooleanExtra("pz_video", false))
            }
            val plugin = active
            if (plugin != null) {
                // Retain until the WebView has attached its listener; cold-start call
                // actions can arrive before the JavaScript bridge is ready.
                plugin.notifyListeners("callAction", value, true)
            } else {
                pendingActionJson = value.toString()
                context.getSharedPreferences(PREFS, 0).edit().putString(PENDING, value.toString()).apply()
            }
        }
    }

    override fun load() {
        super.load()
        active = this
    }

    @PluginMethod
    fun getNotificationPermission(call: PluginCall) {
        val granted = Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < 33) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        when (getPermissionState("notifications")) {
            PermissionState.GRANTED -> call.resolve(JSObject().put("granted", true))
            PermissionState.DENIED -> call.resolve(JSObject().put("granted", false))
            else -> requestPermissionForAlias("notifications", call, "notificationPermissionCallback")
        }
    }

    @PermissionCallback
    private fun notificationPermissionCallback(call: PluginCall) {
        call.resolve(JSObject().put("granted", getPermissionState("notifications") == PermissionState.GRANTED))
    }

    @PluginMethod
    fun canUseFullScreenIntent(call: PluginCall) {
        val allowed = Build.VERSION.SDK_INT < 34 || getContext().getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
        call.resolve(JSObject().put("granted", allowed))
    }

    @PluginMethod
    fun openFullScreenIntentSettings(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= 34) {
            val intent = Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try { context.startActivity(intent); call.resolve(JSObject().put("opened", true)) }
            catch (error: Exception) { call.reject("Không mở được cài đặt hiển thị cuộc gọi: ${error.message}") }
        } else call.resolve(JSObject().put("opened", false))
    }

    @PluginMethod
    fun getFcmToken(call: PluginCall) {
        FirebaseMessaging.getInstance().token
            .addOnSuccessListener { token -> call.resolve(JSObject().put("token", token)) }
            .addOnFailureListener { error -> call.reject("Không lấy được FCM token: ${error.message}") }
    }

    @PluginMethod
    fun endCall(call: PluginCall) {
        val callId = call.getString("callId") ?: ""
        if (callId.isBlank()) { call.reject("callId không hợp lệ"); return }
        context.getSystemService(NotificationManager::class.java).cancel(callId.hashCode())
        context.sendBroadcast(Intent(PeakZoneIncomingCallActivity.ACTION_CANCEL).setPackage(context.packageName).putExtra("pz_call_id", callId))
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun getPendingCallAction(call: PluginCall) {
        val prefs = context.getSharedPreferences(PREFS, 0)
        val raw = takePendingAction() ?: prefs.getString(PENDING, null)
        if (raw == null) call.resolve(JSObject().put("action", "none"))
        else {
            prefs.edit().remove(PENDING).apply()
            call.resolve(JSObject(raw))
        }
    }
}
