const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'assets/js/30-vantri-chat-redesign.js'), 'utf8');

test('Vân Trì chat redesign is loaded and keeps the real chat and LiveKit actions wired', () => {
  assert.match(html, /30-vantri-chat-redesign\.js\?v=/);
  for (const selector of ['data-vt-chat-filter', 'data-vt-chat-compose', 'data-vt-chat-community', 'data-vt-chat-filter-toggle', 'data-vt-chat-nav=\"home\"', 'data-vt-chat-nav=\"wait\"', 'data-vt-chat-nav=\"chat\"', 'data-vt-chat-nav=\"games\"', 'data-vt-chat-nav=\"profile\"', 'data-chat-call=\"mic\"', 'data-chat-call=\"video\"', 'data-chat-image-pick=\"1\"', 'data-chat-sticker-toggle=\"1\"']) {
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
  assert.match(ui, /window\.PZOpenCommunity\?\.\(\)/, 'community banner should open the real community screen');
  assert.match(ui, /window\.PZOpenGamesHub\(\)/, 'games navigation should use the existing games destination');
  assert.doesNotMatch(ui, /banner\.dataset\.chatPeer\s*=\s*'group'/, 'community banner must not be miswired as the group conversation');
});

test('list filters preserve the actual group, friend and call-history row types', () => {
  assert.match(lobby, /data-chat-kind="group"/);
  assert.match(lobby, /last\?\.kind === 'call_log' \? 'call' : 'friend'/);
  assert.match(ui, /activeFilter === 'groups'/);
  assert.match(ui, /activeFilter === 'friends'/);
  assert.match(ui, /activeFilter === 'calls'/);
});

test('Vân Trì chat controls use a consistent inline SVG icon set like the supplied reference', () => {
  for (const key of ['all', 'groups', 'friends', 'calls']) {
    const button = ui.match(new RegExp(`<button[^>]*data-vt-chat-filter="${key}"[\\s\\S]*?<\\/button>`));
    assert.ok(button, `missing ${key} filter button`);
    assert.match(button[0], /<svg[\s\S]*?<\/svg>/, `${key} filter should use an SVG icon`);
  }
  assert.match(ui, /vt-chat-community-art[\s\S]*?<svg/, 'community banner should use a pickleball illustration');
  assert.match(ui, /searchIcon\.innerHTML\s*=\s*'<svg/, 'search should use a vector magnifier');
  assert.match(ui, /compose\.innerHTML\s*=\s*'<svg/, 'compose action should use a vector pencil');
  assert.match(ui, /data-vt-chat-nav="games"[\s\S]*?M8 4h8v3a4 4 0 0 1-8 0/, 'games tab should use a trophy icon');
  assert.match(ui, /vt-chat-list-logo[\s\S]*?<img[^>]*alt="Vân Trì Pickleball Club"/, 'header should show the Vân Trì club mark');
});
