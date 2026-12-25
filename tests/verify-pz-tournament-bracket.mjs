import assert from 'node:assert/strict';

function nextPower(n) { let p = 1; while (p < n) p *= 2; return p; }
function buildOpeningRound(teamCount) {
  const size = nextPower(teamCount);
  const slots = Array.from({ length: size }, (_, i) => i < teamCount ? `team-${i + 1}` : null);
  const matches = [];
  for (let i = 0; i < size / 2; i++) {
    const a = slots[i], b = slots[size - 1 - i];
    matches.push({ a, b, bye: Boolean(a) !== Boolean(b), winner: a && !b ? a : b && !a ? b : null });
  }
  return { size, matches };
}

for (const teams of [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 16, 17, 24, 31, 32]) {
  const { size, matches } = buildOpeningRound(teams);
  const entrants = matches.flatMap(m => [m.a, m.b]).filter(Boolean);
  assert.equal(entrants.length, teams, `${teams} teams: participant count`);
  assert.equal(new Set(entrants).size, teams, `${teams} teams: duplicate participant`);
  assert.equal(matches.filter(m => m.bye).length, size - teams, `${teams} teams: BYE count`);
  assert.equal(matches.filter(m => m.a && m.b).length, (teams - (size - teams)) / 2, `${teams} teams: actual opening games`);
  for (const m of matches) if (m.bye) assert.ok(m.winner, `${teams} teams: BYE should advance a team`);
}

function groupLabel(index) {
  let n = index + 1, label = '';
  while (n > 0) { const r = (n - 1) % 26; label = String.fromCharCode(65 + r) + label; n = Math.floor((n - 1) / 26); }
  return label;
}
assert.equal(groupLabel(0), 'A');
assert.equal(groupLabel(25), 'Z');
assert.equal(groupLabel(26), 'AA');
assert.equal(groupLabel(51), 'AZ');

console.log('PASS: bracket opening round, BYE counts, no missing/duplicate teams, and group labels.');
