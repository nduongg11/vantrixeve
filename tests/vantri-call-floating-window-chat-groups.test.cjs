const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('index.html');
const lobby = read('assets/js/22-peakzone-lobby.js');
const callUi = read('assets/js/32-vantri-call-ui.js');

test('video calls can become a draggable floating window and return to the call pane', () => {
  assert.match(html, /32-vantri-call-ui\.js\?v=20261228-call-floating-pip-controls-01/);
  assert.match(callUi, /data-pz-call-float/);
  assert.match(callUi, /data-pz-call-maximize/);
  assert.match(callUi, /function makeFloatingCallWindow\(\)/);
  assert.match(callUi, /function bindCallWindowDrag\(floating\)/);
  assert.match(callUi, /setPointerCapture\(event\.pointerId\)/);
  assert.match(callUi, /body\.appendChild\(videos\)/);
  assert.match(callUi, /body\.appendChild\(bar\)/);
  assert.match(callUi, /window\.PZOpenCallPane/);
  assert.match(lobby, /window\.PZOpenCallPane = \(\) => show\('call', \{ noHistory:true \}\)/);
});

test('call controls start hidden, appear on tap, use SVG icons and a red end button', () => {
  assert.match(callUi, /pz-call-controls-visible/);
  assert.match(callUi, /setCallControlsVisible\(!wasVisible,true\)/);
  assert.match(callUi, /function normalizeCallIcons\(bar\)/);
  assert.match(callUi, /button\.classList\.contains\('off'\)/);
  assert.match(callUi, /\.pzl-meet-end \{background:linear-gradient\(145deg,#f04444,#bd1733\)/);
  assert.match(callUi, /pointer-events:auto!important;isolation:isolate/);
  assert.doesNotMatch(callUi, /pz-call-float-backdrop/);
});

test('direct-call remote video is the main layer and self-preview is a draggable top-right inset', () => {
  assert.match(callUi, /figure\.pzl-meet-tile:not\(#pzlVid-me\)[\s\S]*?inset:0!important/);
  assert.match(callUi, /#pzlVideos #pzlVid-me \{[\s\S]*?right:14px!important/);
  assert.match(callUi, /function bindSelfPreviewDrag\(root\)/);
  assert.match(callUi, /tile\.style\.setProperty\('left'/);
});

test('chat timestamps render once for each consecutive sender group and message text wraps fully', () => {
  assert.match(html, /22-peakzone-lobby\.js\?v=20261228-chat-group-time-01/);
  assert.match(lobby, /function sameChatMessageGroup\(previous, current\)/);
  assert.match(lobby, /const groupTime = showGroupTime \?/);
  assert.match(lobby, /chatMessageHtml\(m, favoriteChatMessages\(\), !sameChatMessageGroup\(previousMessage, m\)\)/);
  assert.match(lobby, /const stateMarkup = \(stateText \|\| \(mine && m\.directTo\)\)/);
  assert.match(callUi, /\.pzl-chat-text \{display:block!important;max-width:100%!important;white-space:pre-wrap!important;overflow-wrap:anywhere!important;word-break:break-word!important;/);
});
