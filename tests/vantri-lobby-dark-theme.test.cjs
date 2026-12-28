const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

test('Sảnh Trà đá uses premium navy theme and cannot overflow viewport', () => {
  const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(lobby, /FINAL VÂN TRÌ LOUNGE THEME/);
  assert.match(lobby, /background:\s*radial-gradient\(ellipse at 12% -8%,#123f70/);
  assert.match(lobby, /grid-template-columns:repeat\(4,minmax\(0,1fr\)\)!important/);
  assert.match(lobby, /overflow-x:hidden!important/);
  assert.match(lobby, /#ff9d0a/);
  assert.match(index, /22-peakzone-lobby\.js[^\"']*v=20261228-chat-group-time-01/);
});

test('21:00 notice names exactly the three restricted operations and keeps social features active', () => {
  const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
  assert.match(lobby, /Sau 21:00 chỉ tạm khóa điểm danh, xé vé và gọi đồ mới/);
  assert.match(lobby, /chat, gọi thoại\/video, xem và giao lưu vẫn hoạt động/);
});

test('all three deployment copies of the lobby bundle are identical', () => {
  const files = [
    path.join(root, '22-peakzone-lobby.js'),
    path.join(root, 'assets/js/22-peakzone-lobby.js'),
    path.join(root, 'assets/js/assets/js/22-peakzone-lobby.js')
  ];
  const contents = files.map(file => fs.readFileSync(file, 'utf8'));
  assert.ok(contents.every(value => value === contents[0]));
});
