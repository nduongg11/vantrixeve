const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const revenueJs = fs.readFileSync(path.join(root, 'assets/js/13-revenue-close.js'), 'utf8');
const coreJs = fs.readFileSync(path.join(root, 'assets/js/01-core-app.js'), 'utf8');

// The report print / Excel strings must not inject nested scripts into the document.
for (const source of [html, revenueJs]) {
  assert(!/w\.document\.write\(`[^`]*<script\b/i.test(source), 'Nested script found inside print document template.');
  assert(!/downloadXls\(`[^`]*<script\b/i.test(source), 'Nested script found inside Excel document template.');
}
assert(html.includes('<script id="pz-fixed-app-zoom-v1">'), 'Zoom controller must be a standalone script block.');
assert((html.match(/<script\b/g) || []).length === (html.match(/<\/script>/g) || []).length, 'Inline script tags are not balanced.');

// Gender defaults: female 2.00, male/unselected 2.50; manual edits are preserved.
for (const source of [html, coreJs]) {
  assert(source.includes("const rating = gender === 'F' ? '2.00' : '2.50';"), 'Gender-based DUPR defaults are missing.');
  assert(source.includes("input.dataset.pzAutoDefault !== '0'"), 'Gender change should preserve manually entered DUPR.');
  assert(source.includes("input.dataset.pzAutoDefault = '0'"), 'Manual DUPR input should disable auto-overwrite.');
  assert(source.includes("['f', 'female', 'woman', 'women', 'nu', 'nữ', '2'].includes(gender)"), 'Female fallback is missing from effectiveDupr.');
}

// Athlete deletion is owner-only, blocks active players, and carries shift accounting.
for (const source of [html, coreJs]) {
  assert(source.includes("const canDeleteAthlete = session.role === 'admin';"), 'Delete control must be owner-only.');
  assert(source.includes('function deleteAthleteFromVenue(key)'), 'Athlete delete handler is missing.');
  const start = source.indexOf('function deleteAthleteFromVenue(key)');
  const body = source.slice(start, start + 2600);
  assert(body.includes("session.role !== 'admin'"), 'Delete handler must enforce owner role.');
  assert(body.includes('busyPlayerIds()'), 'Delete handler must protect players in live matches.');
  assert(body.includes('targets.forEach(carryOutPlayer)'), 'Delete handler must preserve shift accounting.');
}

console.log('PASS: revenue templates, script integrity, gender-based DUPR defaults and owner-only athlete deletion.');
