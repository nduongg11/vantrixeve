const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const touchups = fs.readFileSync(path.join(root, 'assets/js/31-vantri-ui-touchups.js'), 'utf8');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/pz-lobby-livekit-token/index.ts'), 'utf8');
const config = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');

test('LiveKit auth refreshes the correct guest/owner heartbeat before requesting a token', () => {
  const helper = lobby.slice(lobby.indexOf('async function refreshLiveKitLobbyPresence'), lobby.indexOf('async function requestLiveKitAccess'));
  assert.match(helper, /pz_lobby_owner_ping/);
  assert.match(helper, /pz_lobby_ping/);
  assert.match(helper, /pz_lobby_resume/);
  assert.match(lobby, /await refreshLiveKitLobbyPresence\(\);/);
});

test('publishable key is not sent as a JWT bearer and gateway verification is disabled for custom-token auth', () => {
  const request = lobby.slice(lobby.indexOf('async function requestLiveKitAccess'), lobby.indexOf('function liveKitLocalTracks'));
  assert.doesNotMatch(request, /Authorization:\s*`Bearer \$\{SUPABASE_KEY\}`/);
  assert.match(request, /apikey:\s*SUPABASE_KEY/);
  assert.match(config, /\[functions\.pz-lobby-livekit-token\][\s\S]*?verify_jwt\s*=\s*false/);
});

test('Edge Function differentiates invalid member auth from database/RPC errors', () => {
  assert.match(edge, /VIDEO_AUTH_RPC_ERROR/);
  assert.match(edge, /OWNER_SESSION_INVALID/);
  assert.match(edge, /MEMBER_NOT_ACTIVE/);
});

test('image/video attachments render outside chat bubbles; text messages retain their normal bubble', () => {
  assert.match(lobby, /const mediaMessage = !!\(stickerImage \\|\| m\.imageData \\|\| m\.videoUrl\)/);
  assert.match(lobby, /pzl-chat-media-message/);
  assert.match(lobby, /<div class=\"pzl-chat-bubble\">/);
  assert.match(touchups, /pzl-chat-media-message/);
  assert.match(touchups, /background:transparent!important/);
  assert.match(touchups, /box-shadow:none!important/);
});

test('HTML cache keys are bumped for the active lobby and call UI runtime modules', () => {
  assert.match(html, /22-peakzone-lobby\.js\?v=20261228-chat-group-time-01/);
  assert.match(html, /32-vantri-call-ui\.js\?v=20261228-call-floating-pip-controls-01/);
  assert.match(html, /media-outside-bubble/);
});
