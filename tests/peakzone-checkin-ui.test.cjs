const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.match(lobby, /data-time-cancel aria-label="Đóng cửa sổ chọn khung giờ"/,
  'time picker needs an explicit close button');
assert.match(lobby, /data-time-cancel style="flex:0 0 34%;[\s\S]*?ĐÓNG/,
  'time picker needs a visible cancel/close action');
assert.match(lobby, /if \(ev\.target === modal \|\| ev\.target\.closest\('\[data-time-cancel\]'\)\) \{ close\(\); return; \}/,
  'backdrop and close buttons must resolve the picker as cancelled');
assert.match(lobby, /modal\.onkeydown = ev => \{\s*if \(ev\.key === 'Escape'\)/,
  'Escape key must close the picker');
assert.match(lobby, /#pzl \.start\{width:100%;background:linear-gradient\([\s\S]*?min-height:76px[\s\S]*?border:2px solid #facc15/,
  'start ticket button must be larger and framed with color');
assert.match(lobby, /#pzl \.pzl-checkin-edit\{display:block;width:100%[\s\S]*?border:2px solid #facc15!important[\s\S]*?min-height:58px!important/,
  'check-in button must be full width, larger and colored');
assert.match(index, /22-peakzone-lobby\.js\?v=20261226-checkin-slot-ui-04/,
  'lobby script cache version must be updated');

console.log('PASS: larger colored check-in/start button; visible time picker close/cancel and Escape; cache bust updated.');
