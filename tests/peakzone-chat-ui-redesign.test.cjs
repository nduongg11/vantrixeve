const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const lobby = fs.readFileSync(path.join(root, '22-peakzone-lobby.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'assets/js/30-vantri-chat-redesign.js'), 'utf8');

test('Vân Trì chat redesign is loaded and keeps the real chat and LiveKit actions wired', () => {
  assert.match(html, /30-vantri-chat-redesign\.js\?v=/);
  for (const selector of ['data-vt-chat-filter', 'data-vt-chat-compose', "banner.dataset.chatPeer = 'group'", 'data-chat-call="mic"', 'data-chat-call="video"', 'data-chat-image-pick="1"', 'data-chat-sticker-toggle="1"']) {
    assert.ok(ui.includes(selector), `missing UI control ${selector}`);
  }
  for (const callAction of ["d.call === 'mic-toggle'", "d.call === 'camera-toggle'", "d.call === 'speaker-toggle'", "d.call === 'fullscreen'", "d.call === 'end'"]) {
    assert.ok(lobby.includes(callAction), `missing existing call action ${callAction}`);
  }
  assert.match(lobby, /callConnectedAt = Date\.now\(\)/);
  assert.match(lobby, /elapsed\.dataset\.startedAt = callConnectedAt/);
  assert.match(ui, /repeat\(3,minmax\(0,1fr\)\)/, 'group video call should use a three-column participant grid');
  assert.match(ui, /pzl-audio-call-mode/, 'audio call should have a dedicated presentation');
  assert.match(ui, /pzl-video-call-mode/, 'video call should have a dedicated presentation');
});

test('list filters preserve the actual group, friend and call-history row types', () => {
  assert.match(lobby, /data-chat-kind="group"/);
  assert.match(lobby, /last\?\.kind === 'call_log' \? 'call' : 'friend'/);
  assert.match(ui, /activeFilter === 'groups'/);
  assert.match(ui, /activeFilter === 'friends'/);
  assert.match(ui, /activeFilter === 'calls'/);
});
