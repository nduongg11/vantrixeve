package com.vantri.peakzone

import android.content.Intent
import com.getcapacitor.BridgeActivity
import com.vantri.peakzone.calls.PeakZoneCallPlugin

// Merge these overrides into the generated MainActivity.kt.
class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        registerPlugin(PeakZoneCallPlugin::class.java)
        super.onCreate(savedInstanceState)
        PeakZoneCallPlugin.deliverAction(this, intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        PeakZoneCallPlugin.deliverAction(this, intent)
    }
}
