const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const community = fs.readFileSync(path.join(root, 'assets/js/25-peakzone-community.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.match(community, /Cộng đồng Vân Trì[\s\S]*Kết nối · Chia sẻ · Cùng phát triển/);
assert.match(community, /data-pzc-search-toggle[\s\S]*data-pzc-notifications/);
assert.match(community, /data-pzc-filter="\$\{id\}"/);
for (const label of ['Tất cả', 'Tin tức', 'Chia sẻ', 'Hỏi đáp', 'Khác']) {
  assert.ok(community.includes(label), `missing community category ${label}`);
}
assert.match(community, /data-pzc-compose-open/);
assert.match(community, /data-pzc-camera/);
assert.match(community, /name="media"/);
assert.match(community, /data-pzc-post-menu/);
assert.match(community, /data-pzc-reaction-toggle/);
assert.match(community, /data-pzc-comments/);
assert.match(community, /data-pzc-share/);
assert.match(community,/class="pzc-bottom-nav"[\s\S]*data-pzc-nav="home"[\s\S]*data-pzc-nav="chat"[\s\S]*data-pzc-nav="compose"[\s\S]*data-pzc-nav="video"[\s\S]*data-pzc-nav="profile"/);
assert.match(community, /@media\(max-width:560px\)/);
assert.match(community, /env\(safe-area-inset-top/);
assert.match(community, /env\(safe-area-inset-bottom/);
require('./assets.js').asset('25-peakzone-community.js');
console.log('PASS: Vân Trì community app-shell, topic tabs, quick composer, post actions, bottom navigation and mobile safe-area styles.');
