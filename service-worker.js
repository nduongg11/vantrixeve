/* PEAKZONE Service Worker – web push fallback for calls and venue updates. */
'use strict';

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch (_) { payload = { body: event.data ? event.data.text() : '' }; }

  const isCall = payload.kind === 'call';
  const isChat = payload.kind === 'chat';
  const callId = String(payload.call_id || '');
  if (payload.kind === 'call_cancel' && callId) {
    event.waitUntil(self.registration.getNotifications({ tag: `pz-call-${callId}` }).then(items => items.forEach(item => item.close())));
    return;
  }
  const url = isCall && callId
    ? `/?pz_call=${encodeURIComponent(callId)}${payload.room_code ? `&pz_room=${encodeURIComponent(payload.room_code)}` : ''}`
    : (payload.url || '/');
  const options = {
    body: String(payload.body || (isCall ? 'Bạn có cuộc gọi đến.' : 'Bạn có thông báo mới từ sân.')),
    icon: String(payload.icon || '/assets/icons/peakzone-v3-transparent-192.png'),
    badge: '/assets/icons/peakzone-v3-transparent-48.png',
    image: isCall && /^https:\/\//i.test(String(payload.caller_avatar || '')) ? payload.caller_avatar : undefined,
    tag: String(payload.tag || (callId ? `pz-call-${callId}` : 'pz-notice')),
    data: {
      url, kind: isCall ? 'call' : (isChat ? 'chat' : 'notice'), callId,
      callerName: String(payload.caller_name || ''),
      callerAvatar: String(payload.caller_avatar || ''),
      callerMemberId: String(payload.caller_member_id || ''),
      callMode: String(payload.call_mode || 'audio'),
      expiresAt: String(payload.expires_at || '')
    },
    silent: false,
    vibrate: isCall ? [400, 180, 400, 180, 800] : (isChat ? [180, 100, 180] : [250, 120, 250]),
    renotify: isCall || isChat,
    requireInteraction: isCall && payload.require_interaction !== false,
    actions: isCall ? [
      { action: 'open-call', title: 'Mở để nhận cuộc gọi' },
      { action: 'dismiss-call', title: 'Bỏ qua' }
    ] : []
  };
  const expires = Date.parse(options.data.expiresAt || '');
  if (isCall && expires && expires <= Date.now()) return;
  event.waitUntil((async () => {
    if (isCall || isChat) {
      const windows = await self.clients.matchAll({ type:'window', includeUncontrolled:true });
      const visibleAndFocused = windows.some(client => client.visibilityState === 'visible' && client.focused === true);
      if (visibleAndFocused) return; // In-app realtime already handles foreground messages/calls.
    }
    await self.registration.showNotification(String(payload.title || (isCall ? 'Cuộc gọi đến' : 'PEAKZONE')), options);
  })());
});

self.addEventListener('notificationclick', event => {
  const data = event.notification?.data || {};
  event.notification.close();
  const declineCall = event.action === 'dismiss-call' && data.kind === 'call' && data.callId;
  let target = self.location.origin + '/';
  try {
    const parsed = new URL(data.url || '/', self.location.origin);
    if (parsed.origin === self.location.origin) {
      if (declineCall) { parsed.searchParams.set('pz_call_decline', data.callId); if (data.callerMemberId) parsed.searchParams.set('pz_caller_member', data.callerMemberId); }
      target = parsed.href;
    }
  } catch (_) {}
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type:'window', includeUncontrolled:true });
    for (const client of windows) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client && client.url !== target) await client.navigate(target);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
