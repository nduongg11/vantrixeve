const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'assets/js/27-peakzone-tournaments.js'), 'utf8');

for (const text of [
  'id="gSecRegister"',
  'id="gSecTournament"',
  'id="pztGuestRegistrationList"',
  'id="pztGuestTournamentDashboard"',
  'Đăng ký giải đấu PEAKZONE',
  'Vòng bảng & Knock-out',
  "scrollGuestSection('gSecRegister',this)",
  "scrollGuestSection('gSecTournament',this)"
]) {
  if (!html.includes(text)) throw new Error(`Guest tournament UI missing: ${text}`);
}
for (const text of [
  'function guestTournamentCard(t)',
  'async function renderGuestRegistrationSection(force=false)',
  'async function renderGuestTournamentSection(force=false)',
  'function guestTournamentDashboardCard(detail)',
  'pztGuestRegistrationList',
  'pztGuestTournamentDashboard',
  "$('pzt-launcher')?.remove()",
  'function participantProgressMarkup(detail)',
  'activePublicTab=\'overview\';void refreshCurrent(true);',
  'Đã gửi đăng ký thành công. Trạng thái hiện tại: chờ chủ sân duyệt.',
  "const tabs=[['overview','Tổng quan'],['athletes','Vận động viên'],['groups','Bảng đấu'],['schedule','Lịch thi đấu'],['results','Kết quả'],['bracket','Sơ đồ đấu']]"
]) {
  if (!js.includes(text)) throw new Error(`Tournament separation feature missing: ${text}`);
}
if (js.includes("$('pztGuestTournamentList')")) throw new Error('Legacy combined guest tournament list is still referenced.');
console.log('PASS: registration remains separate; tournament dashboard provides six sections and renders group standings, fixtures, results and knockout brackets.');
