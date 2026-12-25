/* PeakZone — Thẻ "KẾT QUẢ BUỔI CHƠI" (thiết kế lại theo ảnh mẫu)
   Một nguồn duy nhất: buildResultSVG(data) -> SVG. Xem trước và ảnh tải về đều dùng đúng SVG này. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const FONT = "'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
  const esc2 = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mctx = document.createElement('canvas').getContext('2d');
  const tw = (t, weight, size, italic) => { mctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px Arial, Helvetica, sans-serif`; return mctx.measureText(String(t)).width; };

  function fit(text, weight, size, maxW, min) {
    min = min || 14; let s = size;
    while (s > min && tw(text, weight, s) > maxW) s -= 1;
    let t = String(text);
    if (tw(t, weight, s) > maxW) { while (t.length > 1 && tw(t + '…', weight, s) > maxW) t = t.slice(0, -1); t += '…'; }
    return { text: t, size: s };
  }
  function wrapLines(text, weight, size, maxW, maxLines, italic) {
    const words = String(text).split(/\s+/).filter(Boolean), out = []; let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (tw(test, weight, size, italic) <= maxW || !line) line = test; else { out.push(line); line = w; }
    }
    if (line) out.push(line);
    if (out.length > maxLines) {
      const kept = out.slice(0, maxLines); let last = kept[maxLines - 1];
      while (last.length > 1 && tw(last + '…', weight, size, italic) > maxW) last = last.slice(0, -1);
      kept[maxLines - 1] = last + '…'; return kept;
    }
    return out;
  }

  /* ---------- Icon (vẽ bằng SVG thuần, không dùng emoji để ảnh luôn giống nhau) ---------- */
  const I = {
    logo: (x, y, s) => `<g transform="translate(${x},${y}) scale(${s})"><path d="M0 44 L26 6 L38 24 L47 12 L74 44 Z" fill="url(#gLogo)"/><path d="M26 6 L33 16 L26 14 L19 17 Z" fill="#eaf4ff" opacity=".95"/><path d="M47 12 L53 21 L47 19 L42 22 Z" fill="#eaf4ff" opacity=".9"/></g>`,
    trophy: (x, y, s) => `<g transform="translate(${x},${y}) scale(${s})">
      <path d="M-35 16 C-60 14 -62 40 -42 50 C-36 53 -32 54 -29 54" fill="none" stroke="url(#gGold)" stroke-width="7" stroke-linecap="round"/>
      <path d="M35 16 C60 14 62 40 42 50 C36 53 32 54 29 54" fill="none" stroke="url(#gGold)" stroke-width="7" stroke-linecap="round"/>
      <path d="M-36 6 H36 V34 C36 62 18 78 0 82 C-18 78 -36 62 -36 34 Z" fill="url(#gGold)" stroke="#b87400" stroke-width="2"/>
      <path d="M-26 12 H-14 V36 C-14 56 -20 66 -26 70 C-32 60 -30 30 -26 12 Z" fill="#fff" opacity=".35"/>
      <rect x="-8" y="82" width="16" height="14" fill="url(#gGold)" stroke="#b87400" stroke-width="1.5"/>
      <path d="M-30 96 H30 L35 110 H-35 Z" fill="url(#gGold)" stroke="#b87400" stroke-width="2"/>
      <path d="M0 22 L5 34 L18 35 L8 43 L12 56 L0 48 L-12 56 L-8 43 L-18 35 L-5 34 Z" fill="#fff6c9" opacity=".9"/></g>`,
    star: (x, y, s, fill) => `<g transform="translate(${x},${y}) scale(${s})"><path d="M0 -20 L6 -6 L21 -5 L10 5 L13 20 L0 12 L-13 20 L-10 5 L-21 -5 L-6 -6 Z" fill="${fill || 'url(#gGold)'}" stroke="#b87400" stroke-width="1.5" stroke-linejoin="round"/></g>`,
    pin: (x, y, s) => `<g transform="translate(${x},${y}) scale(${s})"><path d="M0 -16 C-9 -16 -16 -9 -16 0 C-16 11 0 26 0 26 C0 26 16 11 16 0 C16 -9 9 -16 0 -16 Z" fill="#ffc83d"/><circle cy="-1" r="6" fill="#0c1a4a"/></g>`,
    bars: (x, y, s, c) => `<g transform="translate(${x},${y}) scale(${s})" fill="${c}"><rect x="-13" y="2" width="7" height="12" rx="1.5"/><rect x="-3.5" y="-6" width="7" height="20" rx="1.5"/><rect x="6" y="-14" width="7" height="28" rx="1.5"/></g>`,
    paddle: (c1, c2) => `<g><rect x="-4.5" y="22" width="9" height="26" rx="4" fill="${c2}"/><ellipse cx="0" cy="0" rx="22" ry="26" fill="${c1}" stroke="${c2}" stroke-width="3"/><ellipse cx="-6" cy="-8" rx="7" ry="10" fill="#fff" opacity=".16"/><g fill="${c2}" opacity=".55"><circle cx="-7" cy="-4" r="2"/><circle cx="3" cy="-4" r="2"/><circle cx="-2" cy="5" r="2"/><circle cx="8" cy="5" r="2"/><circle cx="-8" cy="11" r="2"/></g></g>`,
    crossed: (x, y, s) => `<g transform="translate(${x},${y}) scale(${s})"><g transform="rotate(-38) translate(-10,-4)">${I.paddle('#2f6fe4', '#1b469b')}</g><g transform="rotate(38) translate(10,-4)">${I.paddle('#3a7df0', '#1b469b')}</g></g>`,
    single: (x, y, s) => `<g transform="translate(${x},${y}) scale(${s}) rotate(28)">${I.paddle('#8466f0', '#4b34a8')}</g>`,
    medal: (x, y, s) => `<g transform="translate(${x},${y}) scale(${s})"><path d="M-14 -34 L-4 -8 L6 -8 L-4 -34 Z" fill="#e0524a"/><path d="M14 -34 L4 -8 L-6 -8 L4 -34 Z" fill="#2f6fe4"/><circle cx="0" cy="8" r="22" fill="url(#gGold)" stroke="#b87400" stroke-width="2"/><circle cx="0" cy="8" r="15" fill="none" stroke="#fff6c9" stroke-width="1.5" opacity=".8"/><path d="M0 -3 L3.6 4.6 L12 5.6 L5.8 11.4 L7.5 19.6 L0 15.6 L-7.5 19.6 L-5.8 11.4 L-12 5.6 L-3.6 4.6 Z" fill="#fff6c9"/></g>`,
    bottle: (x, y, s, c1, c2) => `<g transform="translate(${x},${y}) scale(${s})"><rect x="-7" y="-34" width="14" height="8" rx="2" fill="${c2}"/><path d="M-7 -26 H7 V-18 L15 -8 V28 A7 7 0 0 1 8 35 H-8 A7 7 0 0 1 -15 28 V-8 L-7 -18 Z" fill="${c1}" stroke="${c2}" stroke-width="2"/><rect x="-15" y="2" width="30" height="14" fill="${c2}" opacity=".35"/><path d="M-10 -6 V26" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".45"/></g>`,
    confetti: (x, y, s) => `<g transform="translate(${x},${y}) scale(${s})"><path d="M-22 26 L-6 -14 L14 6 Z" fill="#ffc83d" stroke="#d98d00" stroke-width="2" stroke-linejoin="round"/><path d="M-14 8 L-2 -6 M-8 18 L8 2" stroke="#d9534f" stroke-width="3" stroke-linecap="round"/><circle cx="12" cy="-16" r="3.5" fill="#ff5da2"/><circle cx="24" cy="-2" r="3" fill="#39d0ff"/><circle cx="2" cy="-26" r="3" fill="#7be26b"/><rect x="18" y="-26" width="8" height="3.5" rx="1.5" fill="#ffd23f" transform="rotate(35 22 -24)"/><rect x="-2" y="-14" width="7" height="3" rx="1.5" fill="#b07bff" transform="rotate(-30 1 -12)"/><path d="M8 -4 q6 -8 14 -4" fill="none" stroke="#ff5da2" stroke-width="2.5" stroke-linecap="round"/></g>`,
    heart: (x, y, s) => `<g transform="translate(${x},${y}) scale(${s})"><path d="M0 8 C-14 -2 -12 -14 -4 -14 C-1 -14 0 -11 0 -10 C0 -11 1 -14 4 -14 C12 -14 14 -2 0 8 Z" fill="#ff5da2"/></g>`,
    check: (x, y, s) => `<g transform="translate(${x},${y}) scale(${s})"><path d="M-9 1 L-3 7 L10 -8" fill="none" stroke="#4ade80" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></g>`,
    laurel: (cx, cy, dir, s, c1, c2) => {
      let out = `<g transform="translate(${cx},${cy}) scale(${dir * s},${s})"><path d="M2 34 C-14 20 -16 -14 4 -36" fill="none" stroke="${c2}" stroke-width="2.5" stroke-linecap="round"/>`;
      for (let i = 0; i < 7; i++) {
        const t = i / 6, px = -12 * Math.sin(t * Math.PI * 0.95) + 2, py = 32 - 66 * t, rot = -62 + 14 * i;
        out += `<ellipse cx="${(px - 6).toFixed(1)}" cy="${py.toFixed(1)}" rx="10" ry="4.2" transform="rotate(${rot} ${(px - 6).toFixed(1)} ${py.toFixed(1)})" fill="${c1}"/>`;
        out += `<ellipse cx="${(px + 6).toFixed(1)}" cy="${(py - 6).toFixed(1)}" rx="9" ry="3.8" transform="rotate(${rot - 70} ${(px + 6).toFixed(1)} ${(py - 6).toFixed(1)})" fill="${c1}" opacity=".85"/>`;
      }
      return out + '</g>';
    }
  };

  function sectionHeader(y, text, color, iconFn) {
    const spacing = 2, w = tw(text, 700, 22) + text.length * spacing, cx = 450, iconW = 40;
    const left = cx - (w + iconW) / 2, textX = left + iconW;
    return `${iconFn(left + 14, y)}
      <text x="${textX}" y="${y + 8}" font-size="22" font-weight="700" letter-spacing="${spacing}" fill="${color}">${esc2(text)}</text>
      <line x1="28" y1="${y}" x2="${left - 14}" y2="${y}" stroke="#2c4796" stroke-width="2"/>
      <line x1="${textX + w + 14}" y1="${y}" x2="872" y2="${y}" stroke="#2c4796" stroke-width="2"/>`;
  }

  function deltaPill(rightLimit, x, cy, delta) {
    const v = Math.round(delta * 1000) / 1000;
    const dir = v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
    const txt = dir === 'flat' ? '0.000' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(3);
    const pal = { up: ['#0d4a35', '#22c55e', '#4ade80'], down: ['#5a1424', '#ef4444', '#f87171'], flat: ['#27324f', '#64748b', '#cbd5e1'] }[dir];
    const fs = 21, w = Math.min(rightLimit - x, tw(txt, 700, fs) + 54), h = 38, y = cy - h / 2;
    const tri = dir === 'up' ? `<polygon points="${x + 17},${cy + 6} ${x + 31},${cy + 6} ${x + 24},${cy - 7}" fill="${pal[2]}"/>`
      : dir === 'down' ? `<polygon points="${x + 17},${cy - 6} ${x + 31},${cy - 6} ${x + 24},${cy + 7}" fill="${pal[2]}"/>`
      : `<rect x="${x + 17}" y="${cy - 2}" width="14" height="4" rx="2" fill="${pal[2]}"/>`;
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="19" fill="${pal[0]}" stroke="${pal[1]}" stroke-width="1.6"/>${tri}<text x="${x + 38}" y="${cy + 7.5}" font-size="${fs}" font-weight="700" fill="${pal[2]}">${txt}</text>`;
  }

  function duprCard(x0, y0, w, h, kind, label, value, delta) {
    const dbl = kind === 'dbl';
    const stroke = dbl ? '#2f8cff' : '#8b6cf5', grad = dbl ? 'gDbl' : 'gSgl', lc = dbl ? '#3fb4ff' : '#a78bfa';
    const tx = x0 + 132, vs = value.toFixed(3), vw = tw(vs, 800, 54);
    return `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="22" fill="url(#${grad})" stroke="${stroke}" stroke-width="2.2"/>
      ${dbl ? I.crossed(x0 + 68, y0 + 72, 1.05) : I.single(x0 + 68, y0 + 70, 1.15)}
      <text x="${tx}" y="${y0 + 38}" font-size="23" font-weight="700" fill="${lc}">${esc2(label)}</text>
      <text x="${tx}" y="${y0 + 98}" font-size="54" font-weight="800" fill="#ffffff">${vs}</text>
      ${deltaPill(x0 + w - 12, tx + vw + 14, y0 + 78, delta)}
      <text x="${tx}" y="${y0 + 128}" font-size="17" fill="#8aa0e6">Điểm DUPR hiện tại</text>`;
  }

  /* ---------- Dựng toàn bộ thẻ ---------- */
  window.pzBuildResultSVG = function buildResultSVG(d) {
    const innerW = 844, X0 = 28;
    // Dòng lời nhắn: caption người chơi (nếu có) thay cho dòng "Hẹn gặp lại"
    const capLines = d.caption ? wrapLines('“' + d.caption + '”', 600, 18, 610, 3, true) : [];
    const congH = 86 + Math.max(0, capLines.length - 1) * 24;
    const yCong = 852, H = yCong + congH + 34, W = 900, PAD = 20;
    const name = fit(d.name || 'Người chơi', 800, 36, d.avatar ? 640 : 780, 20);
    const venue = fit(d.venue || 'Sân Pickleball Vân Trì', 600, 25, 640, 16);
    const title = fit(String(d.title || 'TÂN THỦ').toUpperCase(), 800, 42, 500, 22);
    const venueW = tw(venue.text, 600, venue.size);
    const pinX = 450 - venueW / 2 - 26;

    // Ô thống kê
    const gap = 14, tileW = (innerW - gap * 3) / 4, yT = 626, tileH = 106;
    const tiles = [
      { label: 'Số trận', val: String(d.matches ?? 0), icon: (cx, cy) => I.medal(cx, cy, 0.95) },
      { label: 'Húp', val: String(d.won ?? 0), icon: (cx, cy) => I.bottle(cx, cy, 0.9, '#ffd23f', '#c98f00') },
      { label: 'Nộp', val: String(d.lost ?? 0), icon: (cx, cy) => I.bottle(cx, cy, 0.9, '#3fa5ff', '#1d63b8') },
      { label: 'Xếp hạng', val: d.rank ? '#' + String(d.rank).padStart(2, '0') : '—', icon: (cx, cy) => I.trophy(cx, cy - 26, 0.46) }
    ].map((t, i) => {
      const x = X0 + i * (tileW + gap), vs = fit(t.val, 800, 50, tileW - 92, 26);
      return `<rect x="${x}" y="${yT}" width="${tileW}" height="${tileH}" rx="20" fill="#0e2263" stroke="#2f4fa8" stroke-width="1.8"/>
        ${t.icon(x + 40, yT + 54)}
        <text x="${x + 80}" y="${yT + 42}" font-size="21" font-weight="600" fill="#dbe3ff">${esc2(t.label)}</text>
        <text x="${x + 80}" y="${yT + 88}" font-size="${vs.size}" font-weight="800" fill="#ffffff">${esc2(vs.text)}</text>`;
    }).join('');

    // Avatar (chỉ ảnh – không có ảnh thì không hiện gì)
    const hasAv = !!d.avatar, nameX = hasAv ? 190 : 52;
    const avatar = hasAv ? `<circle cx="107" cy="292" r="54" fill="url(#gRing)"/><circle cx="107" cy="292" r="48" fill="#0a1a52"/>
      <image href="${d.avatar}" xlink:href="${d.avatar}" x="59" y="244" width="96" height="96" preserveAspectRatio="xMidYMid slice" clip-path="url(#clipAv)"/>` : '';

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W + PAD * 2}" height="${H + PAD * 2}" viewBox="0 0 ${W + PAD * 2} ${H + PAD * 2}" font-family="${FONT}">
<defs>
  <linearGradient id="gBg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d1d57"/><stop offset=".55" stop-color="#0a1647"/><stop offset="1" stop-color="#081039"/></linearGradient>
  <linearGradient id="gOuter" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#050a24"/><stop offset="1" stop-color="#0a1a47"/></linearGradient>
  <linearGradient id="gGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0a6"/><stop offset=".45" stop-color="#ffc933"/><stop offset="1" stop-color="#d98d00"/></linearGradient>
  <linearGradient id="gLogo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7cc8ff"/><stop offset="1" stop-color="#2f6fe4"/></linearGradient>
  <linearGradient id="gRing" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#47d5ff"/><stop offset="1" stop-color="#2b6bff"/></linearGradient>
  <linearGradient id="gDbl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0f3a86"/><stop offset="1" stop-color="#0a2159"/></linearGradient>
  <linearGradient id="gSgl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2d1f78"/><stop offset="1" stop-color="#1a1458"/></linearGradient>
  <linearGradient id="gPanel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#12296f"/><stop offset="1" stop-color="#0d1c58"/></linearGradient>
  <linearGradient id="gBanner" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3a2a08"/><stop offset=".5" stop-color="#4b3508"/><stop offset="1" stop-color="#3a2a08"/></linearGradient>
  <clipPath id="clipAv"><circle cx="107" cy="292" r="48"/></clipPath>
</defs>
<rect width="${W + PAD * 2}" height="${H + PAD * 2}" fill="url(#gOuter)"/>
<g transform="translate(${PAD},${PAD})">
  <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="38" fill="url(#gBg)" stroke="#3f6fe0" stroke-width="2.5"/>
  ${I.logo(30, 22, 0.78)}
  <text x="96" y="56" font-size="27" font-weight="700" fill="#8fb6ff">PeakZone</text>
  <rect x="666" y="19" width="152" height="42" rx="21" fill="#0d4a35" stroke="#22c55e" stroke-width="1.8"/>
  ${I.check(694, 40, 1)}
  <text x="714" y="47" font-size="21" font-weight="700" fill="#ffffff">Hoàn tất</text>
  ${I.laurel(392, 62, 1, 0.9, '#d9a520', '#b8860b')}${I.laurel(508, 62, -1, 0.9, '#d9a520', '#b8860b')}
  ${I.trophy(450, 8, 0.98)}
  <text x="450" y="168" text-anchor="middle" font-size="50" font-weight="800" letter-spacing="1.5" fill="#ffffff">KẾT QUẢ BUỔI CHƠI</text>
  <line x1="28" y1="204" x2="${pinX - 20}" y2="204" stroke="#2c4796" stroke-width="2"/>
  <line x1="${450 + venueW / 2 + 20}" y1="204" x2="872" y2="204" stroke="#2c4796" stroke-width="2"/>
  ${I.pin(pinX, 198, 0.9)}
  <text x="450" y="212" text-anchor="middle" font-size="${venue.size}" font-weight="600" fill="#a9bdf5">${esc2(venue.text)}</text>

  <rect x="${X0}" y="232" width="${innerW}" height="120" rx="22" fill="url(#gPanel)" stroke="#2f4fa8" stroke-width="1.8"/>
  ${avatar}
  <text x="${nameX}" y="${hasAv ? 288 : 298}" font-size="${name.size}" font-weight="800" fill="#ffffff">${esc2(name.text)}</text>
  <text x="${nameX}" y="${hasAv ? 328 : 334}" font-size="22" fill="#7f93d6">Người chơi</text>

  ${sectionHeader(391, 'CHỈ SỐ DUPR', '#4f9bff', (x, y) => I.bars(x, y, 1, '#3b8cff'))}
  ${duprCard(X0, 418, 415, 141, 'dbl', 'ĐÔI (Doubles)', d.dDbl, d.deltaD || 0)}
  ${duprCard(X0 + 429, 418, 415, 141, 'sgl', 'ĐƠN (Singles)', d.dSgl, d.deltaS || 0)}

  ${sectionHeader(594, 'THÀNH TÍCH BUỔI CHƠI', '#ffc83d', (x, y) => I.trophy(x, y - 14, 0.3))}
  ${tiles}

  <rect x="${X0}" y="752" width="${innerW}" height="82" rx="20" fill="url(#gBanner)" stroke="#f5c542" stroke-width="2.2"/>
  ${I.laurel(X0 + 52, 793, 1, 0.78, '#e0b030', '#b8860b')}${I.laurel(872 - 52, 793, -1, 0.78, '#e0b030', '#b8860b')}
  ${I.star(450 - (tw(title.text, 800, title.size) + title.text.length * 2) / 2 - 30, 783, 0.95)}
  <text x="450" y="797" text-anchor="middle" font-size="${title.size}" font-weight="800" letter-spacing="2" fill="#ffd34d">${esc2(title.text)}</text>
  <text x="450" y="821" text-anchor="middle" font-size="16" font-style="italic" fill="#f2d98a">Danh hiệu cá nhân của bạn</text>

  <rect x="${X0}" y="${yCong}" width="${innerW}" height="${congH}" rx="20" fill="#0f1f5c" stroke="#2f4fa8" stroke-width="1.8"/>
  ${I.confetti(X0 + 62, yCong + congH / 2 + 4, 1.05)}
  <text x="475" y="${yCong + 36}" text-anchor="middle" font-size="26" font-weight="800" font-style="italic" fill="#ffffff">Chúc mừng bạn đã hoàn thành buổi chơi!</text>
  ${capLines.length
    ? capLines.map((ln, i) => `<text x="475" y="${yCong + 64 + i * 24}" text-anchor="middle" font-size="18" font-weight="600" font-style="italic" fill="#f9a8d4">${esc2(ln)}</text>`).join('')
    : `<text x="451" y="${yCong + 66}" text-anchor="middle" font-size="19" font-style="italic" fill="#9db1ee">Hẹn gặp lại bạn tại sân!</text>${I.heart(575, yCong + 60, 1)}`}
</g>
</svg>`;
    return { svg, w: W + PAD * 2, h: H + PAD * 2 };
  };
  const toUrl = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

  /* ---------- Ảnh đại diện (lưu trong hồ sơ VĐV xuyên sân, không bắt buộc) ---------- */
  function readStore() { try { return loadGlobalAthletesStore(); } catch (e) { return {}; } }
  window.pzAvatarGet = key => { const s = readStore()[key]; return (s && typeof s.avatar === 'string') ? s.avatar : ''; };
  window.pzAvatarSet = function (key, dataUrl) {
    if (!key) return false;
    let store = readStore();
    if (!store[key]) {
      const p = (state.players || []).find(x => playerKey(x) === key);
      if (!p) return false;
      syncGlobalAthleteProfile(p); store = readStore();
    }
    if (!store[key]) return false;
    if (dataUrl) store[key].avatar = dataUrl; else delete store[key].avatar;
    try { saveGlobalAthletesStore(store); } catch (e) { return false; }
    return window.pzAvatarGet(key) === (dataUrl || '');
  };
  function fileToAvatar(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader(); fr.onerror = reject;
      fr.onload = () => {
        const im = new Image(); im.onerror = reject;
        im.onload = () => {
          const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
          const g = c.getContext('2d'), r = Math.max(S / im.width, S / im.height), w = im.width * r, h = im.height * r;
          g.fillStyle = '#0a1a52'; g.fillRect(0, 0, S, S); g.drawImage(im, (S - w) / 2, (S - h) / 2, w, h);
          resolve(c.toDataURL('image/jpeg', 0.85));
        };
        im.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }
  async function pickAvatar(input, key, after) {
    const f = input.files && input.files[0]; input.value = '';
    if (!f) return;
    if (!f.type.startsWith('image/')) { toast('Vui lòng chọn một file ảnh.', 'error'); return; }
    if (f.size > 12 * 1024 * 1024) { toast('Ảnh cần nhỏ hơn 12 MB.', 'error'); return; }
    try {
      const url = await fileToAvatar(f);
      if (!window.pzAvatarSet(key, url)) { toast('Không lưu được ảnh đại diện trên thiết bị này.', 'error'); return; }
      toast('Đã cập nhật ảnh đại diện.', 'success'); after();
    } catch (e) { toast('Không đọc được ảnh này, hãy thử ảnh khác.', 'error'); }
  }
  function clearAvatar(key, after) {
    if (!window.pzAvatarSet(key, '')) { toast('Không xóa được ảnh đại diện.', 'error'); return; }
    toast('Đã xóa ảnh đại diện — thẻ sẽ hiển thị không có ảnh.', 'success'); after();
  }
  function setThumb(imgId, key) {
    const im = $(imgId); if (!im) return;
    const a = key ? window.pzAvatarGet(key) : '';
    if (a) { im.src = a; im.classList.remove('hidden'); } else { im.removeAttribute('src'); im.classList.add('hidden'); }
  }
  const curKey = () => { const p = getCheckinPlayer(); return p ? playerKey(p) : ''; };
  window.pzAvatarPicked = input => { const k = curKey(); if (!k) { toast('Hãy chọn VĐV trước.', 'error'); input.value = ''; return; } pickAvatar(input, k, () => { setThumb('ciAvatarImg', k); window.updateCheckinPreview(); }); };
  window.pzAvatarClear = () => { const k = curKey(); if (!k) return; clearAvatar(k, () => { setThumb('ciAvatarImg', k); window.updateCheckinPreview(); }); };
  window.pzProfileAvatarPicked = input => { const k = window.currentProfileKey || (typeof currentProfileKey !== 'undefined' ? currentProfileKey : ''); if (!k) { input.value = ''; return; } pickAvatar(input, k, () => setThumb('apfAvatarImg', k)); };
  window.pzProfileAvatarClear = () => { const k = (typeof currentProfileKey !== 'undefined') ? currentProfileKey : ''; if (k) clearAvatar(k, () => setThumb('apfAvatarImg', k)); };

  /* ---------- Dữ liệu thẻ: giữ nguyên nguồn cũ, bổ sung DUPR tăng/giảm, xếp hạng, avatar ---------- */
  const baseCard = window.getCheckinCardData;
  window.getCheckinCardData = function () {
    const d = baseCard && baseCard.apply(this, arguments);
    if (!d) return d;
    const p = getCheckinPlayer(), key = playerKey(p), today = dayKeyOf(Date.now());
    let dS = 0, dD = 0;
    try {
      (readStore()[key]?.duprHistory || []).forEach(e => {
        if (!e || e.day !== today || !Number.isFinite(Number(e.delta))) return;
        if (e.mode === 'singles') dS += Number(e.delta); else if (e.mode === 'doubles') dD += Number(e.delta);
      });
    } catch (e) {}
    let rank = null;
    try { const me = lbSortPerf(lbCompute(state, { range: { from: today, to: today } }).rows, 'gw').find(r => r.k === key); rank = me ? me._rank : null; } catch (e) {}
    d.key = key; d.deltaD = Math.round(dD * 1000) / 1000; d.deltaS = Math.round(dS * 1000) / 1000; d.rank = rank;
    // Ảnh vừa chụp tại sân (nếu có) được ưu tiên; nếu không dùng ảnh đại diện trong hồ sơ; không có thì không hiện ảnh
    d.avatar = window.__pzCheckinPhotoDataUrl || window.pzAvatarGet(key) || '';
    d.venue = String(d.venue || '').replace(/\b(\S+)(\s+\1\b)+/gi, '$1').replace(/^Cụm\s+/i, '').trim() || 'Sân Pickleball Vân Trì';
    d.caption = ($('ciCaption')?.value || '').trim();
    return d;
  };

  /* ---------- Xem trước (cùng SVG với ảnh tải về) ---------- */
  let raf = 0;
  function render() {
    const img = $('ciResultImg'); if (!img) return;
    const d = window.getCheckinCardData(); if (!d) return;
    const r = window.pzBuildResultSVG(d);
    img.src = toUrl(r.svg);
    img.width = r.w; img.height = r.h;
    const x = $('ciResultClose'); if (x) x.style.top = (40 / r.h * 100) + '%';
    setThumb('ciAvatarImg', d.key);
  }
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };
  window.updateCheckinPreview = function () { render(); };
  window.updateCheckinCaptionPreview = schedule;
  ['captureCheckinPhoto', 'retakeCheckinPhoto'].forEach(n => {
    const f = window[n]; if (typeof f !== 'function') return;
    window[n] = function () { const r = f.apply(this, arguments); Promise.resolve(r).then(schedule, schedule); setTimeout(schedule, 150); return r; };
  });
  const baseProfile = window.openAthleteProfileModal;
  if (typeof baseProfile === 'function') window.openAthleteProfileModal = function (key) { const r = baseProfile.apply(this, arguments); setThumb('apfAvatarImg', key); return r; };

  /* ---------- Tải ảnh kết quả: xuất đúng SVG đang hiển thị ---------- */
  window.downloadCheckinImage = async function () {
    try {
      const d = window.getCheckinCardData();
      if (!d) { toast('Hãy chọn VĐV check-in trước khi tải ảnh!', 'error'); return; }
      const r = window.pzBuildResultSVG(d), S = 1.5;
      const img = new Image(); img.src = toUrl(r.svg); await img.decode();
      const c = document.createElement('canvas'); c.width = Math.round(r.w * S); c.height = Math.round(r.h * S);
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(async blob => {
        if (!blob) { toast('Không thể tạo ảnh kết quả!', 'error'); return; }
        const file = new File([blob], `peakzone-ket-qua-${Date.now()}.png`, { type: 'image/png' });
        if (navigator.canShare?.({ files: [file] })) {
          try { await navigator.share({ files: [file], title: 'Kết quả buổi chơi PeakZone' }); toast('Đã mở menu lưu / chia sẻ ảnh kết quả!', 'success'); return; }
          catch (err) { if (err?.name === 'AbortError') return; }
        }
        const url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2500);
        toast('Đã tải ảnh kết quả đúng như thẻ đang hiển thị!', 'success');
      }, 'image/png', 1);
    } catch (err) {
      console.error('Lỗi xuất ảnh kết quả:', err);
      toast('Không thể xuất ảnh kết quả. Vui lòng thử lại.', 'error');
    }
  };
})();
