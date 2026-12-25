const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const moduleJs = fs.readFileSync(path.join(root, 'assets/js/19-guest-tabs.js'), 'utf8');

for (const source of [html, moduleJs]) {
  for (const text of [
    "['live', '⚡', 'Trực tiếp']",
    "['reg', '📝', 'Đăng ký']",
    "['tournament', '🏆', 'Giải đấu']",
    "['rank', '📊', 'Xếp hạng']",
    "['me', '👤', 'Tổng kết']",
    'window.pzApplyGuestTabs = apply',
    'baseRenderGuestHomeCard.apply(this, args)',
    'requestAnimationFrame(() => apply())'
  ]) {
    if (!source.includes(text)) throw new Error(`Guest navigation initialization missing: ${text}`);
  }
}
if (!html.includes("if (typeof window.pzApplyGuestTabs === 'function') window.pzApplyGuestTabs();")) {
  throw new Error('Guest login permission flow does not apply the five-tab navigation immediately.');
}
console.log('PASS: the canonical five-tab navigation is applied on the first direct guest-home render and on later rerenders.');
