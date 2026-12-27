const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'assets/js/vantri-home.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function check(condition, message) {
  if (!condition) throw new Error(message);
  process.stdout.write(`PASS ${message}\n`);
}

check(js.includes("#pzl.vt-profile-mode > :not(#vtProfile)"), 'Sảnh Trà Đá profile hides the old chat/game panes');
check(js.includes("profileHost.classList.add('vt-profile-mode')"), 'Sảnh profile enters its isolated full-screen mode');
check(js.includes("$('pzl')?.classList.remove('vt-profile-mode')"), 'closing the Sảnh profile restores the lobby shell');
check(js.includes("#mainApp #guestHomeCard .pz-guest-bottom-nav button[onclick*=\"gSecProfile\"]"), 'PeakZone native profile button targets gSecProfile');
check(js.includes("window.scrollGuestSection?.('gSecProfile', button)"), 'PeakZone profile remains in the native guest page');
check(js.includes("#pzHomeBottomNav [data-home-tab=\"me\"]"), 'Sảnh Trà Đá profile navigation remains separate');
check(!js.includes("#guestHomeCard .pz-guest-bottom-nav [data-tab=\"me\"]"), 'PeakZone navigation is not hijacked by Vân Trì profile handler');
check(html.includes('profile=20261228-profile-isolation-01'), 'new script URL invalidates the previous cached profile handler');
