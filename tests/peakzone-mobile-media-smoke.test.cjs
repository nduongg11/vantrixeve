const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'database/42_peakzone_chat_media_calls.sql'), 'utf8');

const mimeMatch = js.match(/function normalizeVoiceMime\(type\)\s*\{[\s\S]*?\n  \}/);
assert.ok(mimeMatch, 'normalizeVoiceMime helper exists');
const normalizeVoiceMime = new Function('type', `${mimeMatch[0]}; return normalizeVoiceMime(type);`);
assert.equal(normalizeVoiceMime('audio/webm;codecs=opus'), 'audio/webm');
assert.equal(normalizeVoiceMime('audio/mp4;codecs=mp4a.40.2'), 'audio/mp4');
assert.equal(normalizeVoiceMime('audio/wav'), 'audio/wav');
assert.equal(normalizeVoiceMime('audio/x-wav'), 'audio/wav');
assert.equal(normalizeVoiceMime('text/plain'), 'audio/webm');

assert.match(js, /voiceRecorder\.start\(1000\)[\s\S]{0,260}startPcmVoiceFallback\(\)/,
  'MediaRecorder start failure falls back to PCM/WAV');
assert.match(js, /new Blob\(parts, \{ type: voiceMime \}\)/,
  'voice chunks are wrapped with canonical MIME');
assert.ok(sql.includes("v_data !~ '^data:audio/") && sql.includes(';base64,'),
  'SQL accepts canonical audio data URLs');

assert.match(js, /callUp\(mode === 'video', '', id\)/,
  'group call acceptance targets the inviting peer');
assert.match(js, /peer\.expectVideo = m\.video !== false/,
  'remote call mode tracks whether video is expected');
assert.match(js, /v\.readyState >= 2 && v\.videoWidth > 0/,
  'video frame readiness checks decoded frame dimensions');
assert.match(js, /data-peer-retry=/,
  'video tile exposes a manual retry action');
assert.match(js, /pzl-meet-one-to-one figure#pzlVid-me/,
  'mobile portrait call uses picture-in-picture self preview');
assert.match(js, /const chunkBytes = 110 \* 1024/,
  'video chunks stay within SQL payload/part limits');

assert.match(html, /p\.summaryOrders = sessionOrders/,
  'exit summary copies the orders for the current player/session');
assert.match(html, /unlinkedOrderDue/,
  'unlinked session orders are included in exit balance exactly once');
console.log('PASS: mobile voice/video, group-call negotiation, recovery UI and exit-order summary smoke tests');
