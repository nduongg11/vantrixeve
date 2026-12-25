const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const core = fs.readFileSync(path.join(root, 'assets/js/01-core-app.js'), 'utf8');
const allUi = `${html}\n${lobby}\n${core}`;

function assert(ok, message) { if (!ok) throw new Error(message); }

assert(!/data-do=["']leave["']/.test(lobby), 'Lobby header must not render a room-leave button');
assert(!/aria-label=["']Thoát phòng hiện tại["']/.test(html), 'Guest home must not render a room-exit action');
assert(!/data-exit/.test(html), 'Session result card must not render an exit button');
assert(!/THOÁT PHÒNG|Thoát phòng<\/button>|Kết thúc xé vé của tôi/.test(allUi), 'No guest-facing room-exit or session-finish button labels may remain');
assert(html.includes('Chạm ra ngoài khung này hoặc nhấn Esc để đóng.'), 'Session result card must remain dismissible without an exit button');
assert(html.includes('20261225-stage3-queue-session-01'), 'Lobby bundle cache version must be bumped');

console.log('PASS: explicit room-exit buttons removed from guest home, lobby header, billing and session-result UI; session result remains dismissible; lobby cache version bumped.');
