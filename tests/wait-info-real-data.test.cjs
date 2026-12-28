const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'assets/js/vantri-home.js'), 'utf8');
const start = source.indexOf('  function waitingMarkup() {');
const end = source.indexOf('\n  function render() {', start);
assert(start >= 0 && end > start, 'waitingMarkup must exist');
const waitingMarkupSource = source.slice(start, end).trim();
const helperStart = source.indexOf('  const findMyActiveMatch = ');
const helperEnd = source.indexOf('  const matchPlayerLabel = ', helperStart);
assert(helperStart >= 0 && helperEnd > helperStart, 'findMyActiveMatch must exist');
const helperExpression = source.slice(helperStart, helperEnd).trim()
  .replace(/^const findMyActiveMatch = /, '')
  .replace(/;\s*$/, '');

function renderWith(fixture) {
  const helpers = {
    window: {PZVerifiedPhoneHtml: require('../assets/js/peakzone-dupr-display.js').verifiedNameHtml},
    getMe: () => fixture.me,
    ownLobbyRow: () => (fixture.members || []).find(person => String(person?.id || '') === String(fixture.me?.id || ''))
      || (fixture.members || []).find(person => String(person?.phone || '').replace(/\D/g, '') === String(fixture.me?.phone || '').replace(/\D/g, ''))
      || null,
    waitingPlayers: () => fixture.waiting || [],
    roomCourts: () => fixture.courts || [],
    roomMatches: () => fixture.matches || [],
    actionState: () => fixture.status || { ready:false, blocked:false, disabled:false, sub:'Test' },
    safeRoom: () => fixture.room,
    appState: () => fixture.app || { players:[] },
    phoneDigits: value => String(value || '').replace(/\D/g, ''),
    getMembers: () => fixture.members || [],
    currentQueueStart: () => fixture.queueStart || 0,
    asArray: value => Array.isArray(value) ? value : [],
    isOnline: person => person?.online === true,
    getName: person => person?.name || 'Thành viên',
    avatarStatic: () => '<span>AV</span>',
    avatar: () => '<span>AV</span>',
    iconSvg: () => '<i></i>',
    waitingAvatarMarkup: list => `<span>${list.length}</span>`,
    actionMarkup: () => '<button>Action</button>',
    esc: value => String(value ?? ''),
  };
  const context = vm.createContext(helpers);
  context.findMyActiveMatch = vm.runInContext(`(${helperExpression})`, context);
  context.matchPlayerLabel = (ids, app) => (ids || []).map(id => {
    const player = (app?.players || []).find(row => String(row.id) === String(id));
    return player?.name || 'Thành viên';
  }).join(' & ') || 'Chưa có dữ liệu';
  const fn = vm.runInContext(`(${waitingMarkupSource.replace(/^function waitingMarkup/, 'function')})`, context);
  return fn();
}

const base = {
  me: { id:'member-1', room:'VT01', phone:'0900000001', queueStatus:'active' },
  room: { id:'room-1', code:'VT01', name:'Phòng Vân Trì', maxSlots:12, courts:['Sân 1'], courtMatchTypes:{'Sân 1':'MS'} },
  members: [{ id:'member-1', phone:'0900000001', online:true, queue_status:'active', queue_started_at:'2026-12-28T00:00:00.000Z', time_slots:['18:00 - 20:00'] }],
  courts:['Sân 1'], waiting:[{ id:'p1', lobbyMemberId:'member-1', name:'Người chơi 1', lobbyOnline:true }],
  matches:[], app:{ players:[] }, status:{ ready:true, blocked:false, disabled:false, sub:'Đang chờ' },
  queueStart:Date.parse('2026-12-28T00:00:00.000Z')
};

let html = renderWith(base);
assert.match(html, /Sân 1/);
assert.match(html, /2 người/);
assert.match(html, /Đơn nam/);
assert.match(html, /data-since="/);
assert.match(html, /Thời gian chờ/);
assert.doesNotMatch(html, /data-vt="exit"/);
assert.doesNotMatch(html, /vt-wait-exit/);

const live = structuredClone(base);
live.room.courts = ['Sân 1','Sân 2'];
live.courts = ['Sân 1','Sân 2'];
live.room.courtMatchTypes['Sân 2'] = 'WD';
live.app.players = [{ id:'player-1', roomId:'room-1', lobbyMemberId:'member-1', phone:'0900000001', name:'Người chơi 1' }];
live.matches = [{ id:'m1', roomId:'room-1', courtName:'Sân 2', matchType:'WD', teamA:['player-1','player-2'], teamB:['player-3','player-4'] }];
html = renderWith(live);
assert.match(html, /Sân 2/);
assert.match(html, /4 người/);
assert.match(html, /Đôi nữ/);
assert.match(html, /Trận của bạn/);
assert.match(html, /Đang thi đấu/);
assert.doesNotMatch(html, /data-since="/);
assert.doesNotMatch(html, /Bắt đầu chờ theo máy chủ/);
assert.match(html, /Đội hình trận hiện tại/);

// The server queue status is authoritative even if the local ready flag is stale.
const serverInMatch = structuredClone(base);
serverInMatch.members[0].queue_status = 'in_match';
serverInMatch.matches = [];
html = renderWith(serverInMatch);
assert.match(html, /Đang thi đấu/);
assert.match(html, /Máy chủ xác nhận bạn đang thi đấu/);
assert.match(html, /Đang cập nhật sân thi đấu/);
assert.doesNotMatch(html, /data-since="/);
assert.doesNotMatch(html, /Thời gian chờ/);

// Match can be resolved through the stable Lobby member ID before the player row exists.
const synthetic = structuredClone(base);
synthetic.matches = [{ id:'m-synthetic', roomId:'room-1', courtName:'Sân 1', matchType:'MS', teamA:['p_lbm_room-1_member-1'], teamB:['player-2'] }];
synthetic.app.players = [];
html = renderWith(synthetic);
assert.match(html, /Đang thi đấu/);
assert.doesNotMatch(html, /data-since="/);

// Other rooms' live matches remain real room data, not demo values.
const full = structuredClone(base);
full.room.courts = ['Sân 1','Sân 2'];
full.courts = ['Sân 1','Sân 2'];
full.matches = [
  { id:'m1', roomId:'room-1', courtName:'Sân 1', matchType:'OD', teamA:['a','b'], teamB:['c','d'] },
  { id:'m2', roomId:'room-1', courtName:'Sân 2', matchType:'MS', teamA:['e'], teamB:['f'] }
];
html = renderWith(full);
assert.match(html, /Sân 1/);
assert.match(html, /Trận đang diễn ra<\/span><b>2<\/b>/);
assert.match(html, /<b>2<\/b>/);

const notReady = structuredClone(base);
notReady.status = { ready:false, blocked:false, disabled:false, sub:'Chưa bắt đầu' };
notReady.me.queueStatus = 'checked_in';
notReady.members[0].queue_status = 'checked_in';
notReady.queueStart = 0;
html = renderWith(notReady);
assert.match(html, /Chưa bắt đầu/);
assert.doesNotMatch(html, /data-since="/);

console.log('PASS: 25 live wait-info and in-match assertions');
