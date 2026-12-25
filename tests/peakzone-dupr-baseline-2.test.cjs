const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const engine = require('../assets/js/peakzone-dupr-engine.js');
const display = require('../assets/js/peakzone-dupr-display.js');
const sql64 = read('database/64_peakzone_dupr_baseline_2_0.sql');
const tournamentEdge = read('supabase/functions/pz-tournaments/index.ts');
const dispatch = read('supabase/functions/pz-auto-dispatch/index.ts');
const quickDispatch = read('supabase/functions/quick-pz-auto-dispatch/index.ts');
const html = read('index.html');

assert.equal(engine.DEFAULT_RATING, 2.0);
const base = id => ({ id, name: id });
const singles = engine.calculateMatch({
  matchId: 'baseline-single-2', source: 'xeve', mode: 'singles',
  teamA: [base('A')], teamB: [base('B')], scoreA: 11, scoreB: 9
});
assert.equal(singles.teamRatingA, 2.0);
assert.equal(singles.teamRatingB, 2.0);
assert.ok(singles.playerUpdates.every(x => x.ratingSource === 'default'));
const doubles = engine.calculateMatch({
  matchId: 'baseline-double-2', source: 'tournament', mode: 'doubles',
  teamA: [base('A1'), base('A2')], teamB: [base('B1'), base('B2')], scoreA: 11, scoreB: 8
});
assert.equal(doubles.teamRatingA, 2.0);
assert.equal(doubles.teamRatingB, 2.0);
assert.equal(display.rating(base('A'), 'singles'), 2.0);
assert.equal(display.rating(base('A'), 'doubles'), 2.0);
assert.match(display.playerNameHtml(base('A'), 'both'), /2\.000/);
assert.match(html, /placeholder="Đơn \(nền 2\.000 khi có trận\)" value=""/);
assert.match(html, /placeholder="Đôi \(nền 2\.000 khi có trận\)" value=""/);
for (const edge of [dispatch, quickDispatch]) {
  assert.match(edge, /return 2\.0;/);
  assert.match(edge, /effectiveDupr\(b, 'singles'\)/);
}
assert.match(tournamentEdge, /const baseline=2\.0;/);
assert.match(tournamentEdge, /source:existing!=null\?'peakzone_state\.players':'baseline_2\.000'/);
assert.match(sql64, /ELSE 2\.000 END;/);
assert.match(sql64, /pg_get_functiondef/);
assert.match(sql64, /peakzone-dupr-v1\.2\.0/);
assert.match(sql64, /does not backfill/i);
console.log('PASS: baseline 2.000 is shared for singles/doubles, display and server fallbacks; pre-existing explicit ratings remain untouched.');
