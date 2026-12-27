/* PEAKZONE native call bridge. PWA remains the main app; Capacitor builds may
 * register PushKit/CallKit (iOS) and FCM/CallStyle (Android) tokens here.
 */
(function () {
  'use strict';
  if (window.__PZ_NATIVE_CALL_BRIDGE__) return;
  window.__PZ_NATIVE_CALL_BRIDGE__ = true;
  const endpoint = '/functions/v1/pz-send-native-call';
  const getContext = () => window.PZLobbyCommunityContext?.() || null;
  const apiKey = () => typeof SUPABASE_KEY !== 'undefined' ? SUPABASE_KEY : window.SUPABASE_KEY || '';
  const supabaseUrl = () => (typeof SUPABASE_URL !== 'undefined' ? SUPABASE_URL : window.SUPABASE_URL || '').replace(/\/$/,'');
  async function nativeApi(payload) {
    const c = getContext();
    if (!c?.token) return { ok:false, sent:0, skipped:'no_active_lobby' };
    const response = await fetch(supabaseUrl() + endpoint, {
      method:'POST',
      headers:{ 'Content-Type':'application/json', apikey:apiKey() },
      // The Edge Function verifies the short-lived lounge token server-side.
      // A Supabase publishable/anon API key is not a user JWT and must not be
      // sent as a Bearer token when gateway JWT verification is enabled.
      body:JSON.stringify({ ...payload, p_token:c.token, ...(c.ownerToken ? { p_owner:String(c.ownerToken) } : {}) })
    });
    const data = await response.json().catch(()=>({}));
    if (!response.ok || !data.ok) throw new Error(data.error || `Native call API ${response.status}`);
    return data;
  }
  window.pzSendNativeCallPush = async function (call) {
    if (!call?.toMemberId || !call?.callId) return { ok:false, sent:0, skipped:'invalid_call' };
    return nativeApi({ action:'call_invite', target_member_id:String(call.toMemberId), call_id:String(call.callId), video:!!call.video });
  };
  window.pzCancelNativeCallPush = async function (call) {
    if (!call?.toMemberId || !call?.callId) return { ok:false, sent:0, skipped:'invalid_call' };
    return nativeApi({ action:'cancel_invite', target_member_id:String(call.toMemberId), call_id:String(call.callId) });
  };
  window.pzRegisterNativeCallDevice = async function (platform, tokenType, deviceToken) {
    if (!platform || !tokenType || !deviceToken) return { ok:false };
    const c = getContext();
    // Device push registration currently maps devices to a guest phone_hash.
    // Do not attempt that guest-only operation for owner-lounge sessions.
    if (c?.isOwnerLounge) return { ok:false, registered:false, skipped:'owner_device_registration_not_supported' };
    return nativeApi({ action:'register_device', platform, token_type:tokenType, device_token:String(deviceToken), app_id:'com.vantri.peakzone' });
  };

  function isNative() {
    try { return !!(window.Capacitor && (window.Capacitor.isNativePlatform?.() || window.Capacitor.getPlatform?.() === 'ios' || window.Capacitor.getPlatform?.() === 'android')); }
    catch (_) { return false; }
  }
  function plugin() { return window.Capacitor?.Plugins?.PeakZoneCallKit || window.Capacitor?.Plugins?.PeakZoneNativeCalls || null; }
  async function registerNativeTokens() {
    if (!isNative()) return { registered:false, skipped:'not_native' };
    try { if (localStorage.getItem('pz_native_call_notifications_permission') !== '1') return { registered:false, skipped:'permission_not_enabled' }; } catch (_) { return { registered:false, skipped:'storage_unavailable' }; }
    const p = plugin(); if (!p) return { registered:false, skipped:'plugin_missing' };
    const platform = String(window.Capacitor?.getPlatform?.() || '').toLowerCase();
    try {
      if (platform === 'ios' && p.getVoipToken) {
        const result = await p.getVoipToken();
        const token = result?.token || result?.value || '';
        if (token) {
          const registered = await window.pzRegisterNativeCallDevice('ios','ios_voip',token);
          if (registered?.registered) localStorage.setItem('pz_native_call_notifications_enabled','1');
          return registered;
        }
      }
      if (platform === 'android' && p.getFcmToken) {
        const result = await p.getFcmToken();
        const token = result?.token || result?.value || '';
        if (token) {
          const registered = await window.pzRegisterNativeCallDevice('android','android_fcm',token);
          if (registered?.registered) localStorage.setItem('pz_native_call_notifications_enabled','1');
          return registered;
        }
      }
    } catch (error) { console.warn('[PEAKZONE native call token registration]',error); return { registered:false, error:String(error?.message||error) }; }
    return { registered:false, skipped:'token_not_available' };
  }
  window.pzRegisterCurrentNativeCallDevice = registerNativeTokens;
  window.pzRequestNativeCallNotifications = async function () {
    if (!isNative()) return { granted:false, skipped:'not_native' };
    const p = plugin();
    if (!p?.requestNotificationPermission || !p?.getNotificationPermission) throw new Error('Chưa tích hợp quyền thông báo native.');
    let permissionState = await p.getNotificationPermission();
    if (!permissionState?.granted) {
      let alreadyAsked = false;
      try { alreadyAsked = localStorage.getItem('pz_native_permission_prompted_v1') === '1'; } catch (_) {}
      if (alreadyAsked) throw new Error('Bạn đã được hỏi quyền thông báo một lần. Hãy bật thông báo PEAKZONE trong Cài đặt điện thoại.');
      try { localStorage.setItem('pz_native_permission_prompted_v1','1'); } catch (_) {}
      permissionState = await p.requestNotificationPermission();
    }
    if (!permissionState?.granted) throw new Error('Bạn chưa cho phép thông báo PEAKZONE trong cài đặt điện thoại.');
    const platform = String(window.Capacitor?.getPlatform?.() || '').toLowerCase();
    let fullScreen = null;
    if (platform === 'android' && p.canUseFullScreenIntent) {
      fullScreen = await p.canUseFullScreenIntent();
      if (!fullScreen?.granted && p.openFullScreenIntentSettings) {
        let asked = false; try { asked = localStorage.getItem('pz_fullscreen_call_settings_prompted') === '1'; } catch (_) {}
        if (!asked && window.confirm('Để cuộc gọi PEAKZONE có thể hiện toàn màn hình khi khóa máy trên Android 14+, hãy bật quyền “Full-screen notifications” cho PEAKZONE. Mở cài đặt ngay?')) {
          try { localStorage.setItem('pz_fullscreen_call_settings_prompted','1'); } catch (_) {}
          await p.openFullScreenIntentSettings();
        } else {
          try { localStorage.setItem('pz_fullscreen_call_settings_prompted','1'); } catch (_) {}
        }
      }
    }
    try { localStorage.setItem('pz_native_call_notifications_permission','1'); } catch (_) {}
    const registration = await registerNativeTokens();
    if (registration?.registered) {
      try { localStorage.setItem('pz_native_call_notifications_enabled','1'); } catch (_) {}
    }
    return { ...permissionState, fullScreen, registration };
  };

  let nativeListenersAttached = false;
  function attachNativeListeners() {
    if (!isNative() || nativeListenersAttached) return;
    const p=plugin(); if(!p?.addListener)return;
    nativeListenersAttached = true;
    const registerEmittedToken = (platform, type, event) => window.pzRegisterNativeCallDevice(platform,type,event?.token)
      .then(result => { if (result?.registered) localStorage.setItem('pz_native_call_notifications_enabled','1'); return result; })
      .catch(console.warn);
    try { p.addListener('voipToken', event => registerEmittedToken('ios','ios_voip',event)); } catch (_) {}
    try { p.addListener('fcmToken', event => registerEmittedToken('android','android_fcm',event)); } catch (_) {}
    const dispatchAction = event => {
      const action=String(event?.action||''), callId=String(event?.callId||''), callerMemberId=String(event?.callerMemberId||'');
      if (!action || action === 'none' || !callId) return;
      window.dispatchEvent(new CustomEvent('pz-native-call-action',{detail:{action,callId,callerMemberId,callerName:String(event?.callerName||'Thành viên'),video:event?.video!==false}}));
    };
    try { p.addListener('callAction', dispatchAction); } catch (_) {}
    try { p.getPendingCallAction?.().then(dispatchAction).catch(()=>{}); } catch (_) {}
  }
  window.addEventListener('pz-lobby-ready', () => { attachNativeListeners(); registerNativeTokens(); });
  document.addEventListener('DOMContentLoaded', () => { attachNativeListeners(); registerNativeTokens(); });
})();
