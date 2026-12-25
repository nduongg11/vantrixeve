// PeakZone Pro — camera check-in (local-only photo capture)
(function () {
  let stream = null;
  let facing = 'user';
  window.__pzCheckinPhotoDataUrl = '';

  function status(message, isError = false) {
    const el = document.getElementById('ciCameraStatus');
    if (el) { el.textContent = message; el.className = 'text-[10px] ' + (isError ? 'text-rose-300' : 'text-slate-400'); }
  }
  function stopCamera() {
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    const video = document.getElementById('ciCameraVideo');
    if (video) { video.pause(); video.srcObject = null; video.classList.add('hidden'); }
  }
  window.startCheckinCamera = async function () {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      status('Thiết bị hoặc trình duyệt không hỗ trợ camera. Hãy dùng HTTPS và trình duyệt mới.', true); return;
    }
    stopCamera();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
      const video = document.getElementById('ciCameraVideo');
      video.srcObject = stream;
      video.style.transform = facing === 'user' ? 'scaleX(-1)' : 'none';
      video.classList.remove('hidden');
      document.getElementById('ciPhotoPreview')?.classList.add('hidden');
      document.getElementById('ciCameraPlaceholder')?.classList.add('hidden');
      await video.play();
      status(facing === 'user' ? 'Camera trước đang bật. Căn chỉnh khuôn mặt rồi nhấn “Chụp ảnh”.' : 'Camera sau đang bật. Căn chỉnh khung hình rồi nhấn “Chụp ảnh”.');
    } catch (err) {
      status(err && err.name === 'NotAllowedError' ? 'Bạn chưa cấp quyền camera. Hãy cho phép camera trong cài đặt trình duyệt.' : 'Không thể mở camera. Kiểm tra quyền camera hoặc thiết bị đang được ứng dụng khác sử dụng.', true);
    }
  };
  window.switchCheckinCamera = async function () {
    facing = facing === 'user' ? 'environment' : 'user';
    if (stream) await window.startCheckinCamera();
    else status(facing === 'user' ? 'Đã chọn camera trước. Nhấn “Mở camera” để sử dụng.' : 'Đã chọn camera sau. Nhấn “Mở camera” để sử dụng.');
  };
  window.captureCheckinPhoto = function () {
    const video = document.getElementById('ciCameraVideo');
    if (!stream || !video || !video.videoWidth) { status('Hãy mở camera trước khi chụp ảnh.', true); return; }
    // Chuẩn hóa ảnh chụp thành khung ngang 16:9, đồng nhất với khung camera
    // và khung ảnh trên thẻ check-in. Cắt giữa theo kiểu object-fit: cover.
    const canvas = document.getElementById('ciCameraCanvas');
    const targetW = 1600, targetH = 900, targetRatio = targetW / targetH;
    const sourceW = video.videoWidth, sourceH = video.videoHeight;
    let sx = 0, sy = 0, sw = sourceW, sh = sourceH;
    if (sourceW / sourceH > targetRatio) {
      sw = sourceH * targetRatio;
      sx = (sourceW - sw) / 2;
    } else {
      sh = sourceW / targetRatio;
      sy = (sourceH - sh) / 2;
    }
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    // Camera trước hiển thị và lưu ảnh theo kiểu gương; camera sau giữ nguyên chiều.
    if (facing === 'user') ctx.setTransform(-1, 0, 0, 1, targetW, 0);
    else ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, targetW, targetH);
    window.__pzCheckinPhotoDataUrl = canvas.toDataURL('image/jpeg', .9);
    const posterPhoto = document.getElementById('ciPosterPhoto');
    if (posterPhoto) { posterPhoto.src = window.__pzCheckinPhotoDataUrl; posterPhoto.classList.remove('hidden'); }
    document.getElementById('ciPosterPhotoPlaceholder')?.classList.add('hidden');
    const preview = document.getElementById('ciPhotoPreview');
    preview.src = window.__pzCheckinPhotoDataUrl;
    preview.classList.remove('hidden');
    video.classList.add('hidden');
    stopCamera();
    document.getElementById('ciCameraPlaceholder')?.classList.add('hidden');
    status('Đã chụp ảnh. Ảnh sẽ xuất hiện trên thẻ check-in khi bạn tải hoặc chia sẻ.');
  };
  window.retakeCheckinPhoto = function () {
    window.__pzCheckinPhotoDataUrl = '';
    const posterPhoto = document.getElementById('ciPosterPhoto');
    if (posterPhoto) { posterPhoto.removeAttribute('src'); posterPhoto.classList.add('hidden'); }
    document.getElementById('ciPosterPhotoPlaceholder')?.classList.remove('hidden');
    const preview = document.getElementById('ciPhotoPreview');
    if (preview) { preview.removeAttribute('src'); preview.classList.add('hidden'); }
    document.getElementById('ciCameraPlaceholder')?.classList.remove('hidden');
    status('Đang mở lại camera để bạn chụp ảnh mới...');
    window.startCheckinCamera();
  };
  // Stop camera when the check-in dialog is closed or the page is left.
  const originalCloseModal = window.closeModal;
  if (typeof originalCloseModal === 'function' && !originalCloseModal.__pzCameraWrapped) {
    const wrapped = function (id) { if (id === 'checkinModal') stopCamera(); return originalCloseModal.apply(this, arguments); };
    wrapped.__pzCameraWrapped = true;
    window.closeModal = wrapped;
  }
  window.addEventListener('pagehide', stopCamera);

  // ===== Dữ liệu thẻ check-in: LẤY TRỰC TIẾP TỪ STATE PEAKZONE (dùng chung cho xem trước & ảnh tải về) =====
  window.getCheckinCardData = function () {
    const p = getCheckinPlayer();
    if (!p) return null;
    const gs = window.session || session || {};
    const key = playerKey(p);
    const recs = (state.players || []).filter(x => x.approved !== false && playerKey(x) === key);
    if (!recs.length) recs.push(p);
    const room = getRoom(p.roomId) || (state.rooms || []).find(x => x.id === gs.roomId || x.code === gs.roomCode) || null;
    const activeMatches = (state.matches || []).filter(m => [...(m.teamA || []), ...(m.teamB || [])].some(id => recs.some(r => r.id === id)));
    // DUPR: lấy hồ sơ có điểm cao nhất (giống tab Hồ sơ VĐV)
    const dDbl = Math.max(...recs.map(r => effectiveDupr(r, 'doubles')));
    const dSgl = Math.max(...recs.map(r => effectiveDupr(r, 'singles')));
    // Thống kê THEO NGÀY (hôm nay): cùng công thức với Bảng xếp hạng, chỉ tính nhật ký hợp lệ của hôm nay
    const today = dayKeyOf(Date.now());
    let row = null;
    try { row = lbCompute(state, { range: { from: today, to: today } }).rows.find(r => r.k === key) || null; } catch (e) {}
    const matches = row ? row.gm : 0;
    const won = row ? row.hupQty : 0;
    const lost = row ? row.nopQty : 0;
    const court = activeMatches.length ? activeMatches[0].courtName : (room ? (courtsOfRoom(room)[0] || '') : '');
    return {
      name: p.name || 'Khách', dDbl, dSgl, matches, won, lost,
      roomCode: room ? room.code : '—', court,
      ..._cardTitles(won, lost, matches, key, today),
      venue: (state.settings && state.settings.venueName) || 'Sân Pickleball',
      date: new Date().toLocaleDateString('vi-VN')
    };
  };
  // Bộ danh hiệu trên thẻ check-in (tính theo dữ liệu trong ngày)
  const TITLES = {
    win: ['Thợ Săn Nước', 'Vua Thắng Kèo', 'Bậc Thầy Húp Nước', 'Trùm Thắng Độ', 'Chuyên Gia Húp', 'Thánh Húp', 'Vua Húp'],
    lose: ['Mạnh Thường Quân', 'Nhà Tài Trợ Sân', 'Đại Gia Bao Nước', 'Tay Chơi Hào Phóng', 'Bầu Sô Sân Vân Trì', 'Ông Trùm Giải Thưởng', 'Tủ nước di động', 'Chuyên nộp'],
    even: ['Thánh Hòa Vốn', 'Cân Kèo Tuyệt Đối', 'Bậc Thầy Cân Đối', 'Máy Tính Nộp-Húp', 'Chuyên Gia Bình Ổn', 'Đồng Cân Một Mực'],
    play: ['Thần Dink', 'Bức Tường Thép', 'Vua phá lưới',' Vua Smash', 'Chuyên Gia Reset', 'Vua Bếp', 'Drop Siêu Mượt', 'Máy Drive', 'Vua Lốp','Chuyên gia Erne', 'Thánh ATP', 'Đồng Đội Quốc Dân', 'Chậm Mà Chắc', 'Đại Sứ Vui Vẻ'],
    wait: ['Mầm Non Triển Vọng', 'Đang Sạc Năng Lượng', 'Cao Thủ Ẩn Mình', 'Cổ Động Viên Số 1', 'Soi Kèo Bên Lề','Quan Sát Viên', 'Chiến Thần Khởi Động', 'Radar Sân Đấu', 'Trợ Lý Chuyên Môn']
  };
  const WIN_BADGES = ['Chốt Kèo Không Lệch', 'Kẻ Thu Hoạch Chai', 'Vua Sân Đấu', 'Ăn Trọn Kèo Nước', 'Máy Hút Nước'];
  const STYLE_BADGES = ['Máy Drive', 'Cỗ Máy Tấn Công','Chốt Chặn Lưới' , 'Bậc Thầy Bắt Lưới', 'Vua Reset', 'Dao Cạo Biên', 'Dink Mềm Như Bún', 'Tia Chớp Volley', 'Phản Xạ 3.0', 'Vua Volley'];
  const FORM_BADGES = {
    unbeaten: ['Bất Bại Khung Giờ', 'Độc Cô Cầu Bại', 'Không Đối Thủ'],
    comeback: ['Lội Ngược Dòng', 'Cú Quay Xe Định Mệnh', 'Bản Lĩnh Đổi Chiều', 'Thánh Bẻ Kèo Phút Chót','Cá Lội Ngược Dòng'],
    endure: ['Bền Bỉ Cuối Buổi', 'Pin Trâu Giờ Cuối', 'Động Cơ Diesel', 'Ông Vua Thể Lực','Khỏe Như Voi']
  };
  const _pick = (list, seed) => { let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0; return list[h % list.length]; };
  // Kết quả từng trận hôm nay theo thứ tự thời gian: true = thắng
  function _results(key, today) {
    const byId = {}; (state.players || []).forEach(x => { byId[x.id] = x; });
    return (state.logs || []).filter(l => l.kind === 'match' && !l.undone && !l.cancelled && l.status !== 'cancelled'
        && (l.day || (l.ts ? dayKeyOf(l.ts) : '')) === today)
      .sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0))
      .map(l => {
        const has = (ids, rk) => (ids || []).some((id, i) => (byId[id] ? playerKey(byId[id]) : rk?.[i]?.k) === key);
        return has(l.winIds, l.rk?.w) ? true : has(l.loseIds, l.rk?.l) ? false : null;
      }).filter(r => r !== null);
  }
  function _cardTitles(won, lost, matches, key, today) {
    const seed = key + today;
    const group = won > lost ? 'win' : lost > won ? 'lose' : won > 0 ? 'even' : matches > 0 ? 'play' : 'wait';
    const badges = [];
    if (won > lost) badges.push('💰 ' + _pick(WIN_BADGES, 'w' + seed));
    if (matches > 0) badges.push('🏓 ' + _pick(STYLE_BADGES, 's' + seed));
    const r = _results(key, today), wins = r.filter(Boolean).length;
    if (r.length >= 3 && wins === r.length) badges.push('🔥 ' + _pick(FORM_BADGES.unbeaten, 'u' + seed));
    if (r.length >= 3 && r[0] === false && r[r.length - 1] && wins * 2 > r.length) badges.push('🔄 ' + _pick(FORM_BADGES.comeback, 'c' + seed));
    if (r.length >= 5) badges.push('🔋 ' + _pick(FORM_BADGES.endure, 'e' + seed));
    return { title: _pick(TITLES[group], seed), badges };
  }
  function _renderBadges(badges) {
    const anchor = document.getElementById('ciPreviewMatches')?.closest('.grid'); if (!anchor) return;
    let box = document.getElementById('ciPreviewBadges');
    if (!box) { box = document.createElement('div'); box.id = 'ciPreviewBadges'; anchor.before(box); }
    box.className = badges.length ? 'flex flex-wrap justify-center gap-1.5' : 'hidden';
    box.innerHTML = badges.map(b => `<span class="rounded-full border border-amber-300 bg-amber-400/15 px-3 py-1 text-xs font-bold text-amber-200">${esc(b)}</span>`).join('');
  }
  const _metaText = d => `DUPR Đôi ${d.dDbl.toFixed(3)} · Đơn ${d.dSgl.toFixed(3)} · Phòng ${d.roomCode}${d.court ? ' · ' + d.court : ''}`;
  window.updateCheckinPreview = function () {
    const d = window.getCheckinCardData(); if (!d) return;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('ciPreviewVenue', d.venue); set('ciPreviewVenueFooter', d.venue);
    set('ciPreviewDate', `SÂN · ${d.date}`);
    set('ciPreviewName', d.name); set('ciPreviewMeta', _metaText(d));
    set('ciPreviewTitle', `✦ ${d.title}`);
    set('ciPreviewMatches', d.matches); set('ciPreviewWon', `+${d.won}`); set('ciPreviewLost', `-${d.lost}`);
    _renderBadges(d.badges);
    updateCheckinCaptionPreview();
  };

  // Vẽ lại thẻ check-in bằng canvas theo ĐÚNG bố cục & dữ liệu của thẻ xem trước (#ciPosterCard),
  // nên ảnh tải về luôn giống thẻ đang hiển thị (không phụ thuộc foreignObject/SVG).
  window.downloadCheckinImage = async function () {
    const $ = id => document.getElementById(id);
    if (!$('ciPosterCard')) { if (typeof toast === 'function') toast('Không tìm thấy thẻ check-in để xuất ảnh!', 'error'); return; }
    try {
      const FONT = '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif';
      try { await Promise.all(['400 14px','700 14px','900 14px'].map(f => document.fonts.load(f + ' Inter'))); } catch (e) {}
      if (document.fonts?.ready) await document.fonts.ready;

      // ---- Dữ liệu lấy trực tiếp từ thẻ xem trước ----
      const cd = window.getCheckinCardData();
      if (!cd) { if (typeof toast === 'function') toast('Hãy chọn VĐV check-in trước khi tải ảnh!', 'error'); return; }
      const cap = ($('ciCaption')?.value || '').trim();
      const D = {
        date: `SÂN · ${cd.date}`, venue: cd.venue.toUpperCase(), title: `✦ ${cd.title}`,
        name: cd.name.toUpperCase(), meta: _metaText(cd),
        matches: String(cd.matches), won: `+${cd.won}`, lost: `-${cd.lost}`,
        note: cap ? `“${cap}”` : '“Caption giao lưu của bạn sẽ hiển thị tại đây.”', venueFooter: cd.venue
      };
      const photoUrl = window.__pzCheckinPhotoDataUrl || '';
      let photo = null;
      if (photoUrl) {
        photo = new Image(); photo.src = photoUrl;
        try { await photo.decode(); } catch (e) { photo = null; }
      }

      // ---- Hệ tọa độ logic 540px, xuất ×2 = 1080px ----
      const W = 540, PAD = 20, CW = W - PAD * 2, SCALE = 2;
      const mc = document.createElement('canvas').getContext('2d');
      const setFont = (c, w, s, italic) => { c.font = `${italic ? 'italic ' : ''}${w} ${s}px ${FONT}`; };
      const wrap = (c, text, maxW) => {
        const out = [];
        String(text).split('\n').forEach(par => {
          let line = '';
          par.split(/\s+/).filter(Boolean).forEach(word => {
            const test = line ? line + ' ' + word : word;
            if (c.measureText(test).width <= maxW || !line) line = test; else { out.push(line); line = word; }
          });
          out.push(line);
        });
        return out;
      };

      const venueFont = 36, venueLH = 38;
      setFont(mc, 900, venueFont);
      const venueLines = wrap(mc, D.venue, CW - 56).slice(0, 3);
      setFont(mc, 700, 14, true);
      const noteLines = wrap(mc, D.note, CW).slice(0, 6);
      const noteH = Math.max(40, noteLines.length * 20);

      const yPill = 44, pillH = 22;
      const yVenue = yPill + pillH + 14;
      const yVenueEnd = yVenue + venueLines.length * venueLH;
      const ySub = yVenueEnd + 8;
      const yPhoto = ySub + 16 + 14;
      const photoH = CW * 9 / 16;
      setFont(mc, 700, 12);
      const badgeRows = [];
      cd.badges.forEach(t => {
        const w = mc.measureText(t).width + 22, row = badgeRows[badgeRows.length - 1];
        if (row && row.w + 6 + w <= CW) { row.items.push([t, w]); row.w += 6 + w; }
        else badgeRows.push({ w, items: [[t, w]] });
      });
      const yBadges = yPhoto + photoH + 10;
      const yStats = yBadges + badgeRows.length * 28 + (badgeRows.length ? 6 : 2);
      const statH = 72;
      const yNote = yStats + statH + 12;
      const yFooter = yNote + noteH + 12;
      const H = Math.round(yFooter + 14 + PAD);

      const canvas = document.createElement('canvas');
      canvas.width = W * SCALE; canvas.height = Math.round(H * SCALE);
      const ctx = canvas.getContext('2d');
      ctx.scale(SCALE, SCALE);
      ctx.textBaseline = 'alphabetic';

      const rr = (x, y, w, h, r) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else { ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); } };
      const spacing = v => { if ('letterSpacing' in ctx) ctx.letterSpacing = v; };

      // Nền: linear-gradient(145deg) + radial hồng góc phải trên
      ctx.fillStyle = '#06111e'; ctx.fillRect(0, 0, W, H);
      rr(0, 0, W, H, 16);
      const ang = 145 * Math.PI / 180, dx = Math.sin(ang), dy = -Math.cos(ang);
      const len = Math.abs(W * dx) + Math.abs(H * dy);
      const lg = ctx.createLinearGradient(W / 2 - dx * len / 2, H / 2 - dy * len / 2, W / 2 + dx * len / 2, H / 2 + dy * len / 2);
      lg.addColorStop(0, '#06111e'); lg.addColorStop(0.62, '#0a1728'); lg.addColorStop(1, '#101c18');
      ctx.fillStyle = lg; ctx.fill();
      ctx.save(); ctx.clip();
      const rad = Math.hypot(W, H) * 0.36;
      const rg = ctx.createRadialGradient(W, 0, 0, W, 0, rad);
      rg.addColorStop(0, '#3b1835'); rg.addColorStop(1, 'rgba(59,24,53,0)');
      ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
      ctx.restore();
      rr(1, 1, W - 2, H - 2, 16); ctx.strokeStyle = 'rgba(34,211,238,.5)'; ctx.lineWidth = 2; ctx.stroke();

      // Header
      ctx.fillStyle = '#cbd5e1'; setFont(ctx, 800, 10); spacing('1.5px');
      ctx.textAlign = 'left'; ctx.fillText('PEAKZONE PRO · SÂN PICKLEBALL', PAD, 32);
      ctx.textAlign = 'right'; ctx.fillText(D.date, W - PAD, 32);
      ctx.textAlign = 'left';

      // Pill "ĐỊA ĐIỂM THI ĐẤU"
      setFont(ctx, 900, 10); spacing('1.5px');
      const pillTxt = 'ĐỊA ĐIỂM THI ĐẤU', pillW = ctx.measureText(pillTxt).width + 24;
      rr(PAD, yPill, pillW, pillH, pillH / 2); ctx.strokeStyle = '#2dd4bf'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#bef264'; ctx.fillText(pillTxt, PAD + 12, yPill + 15);
      spacing('0px');

      // Tên địa điểm + emoji
      ctx.fillStyle = '#ffffff'; setFont(ctx, 900, venueFont);
      venueLines.forEach((ln, i) => ctx.fillText(ln, PAD, yVenue + venueFont + i * venueLH - 6));
      ctx.font = `36px ${FONT}, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"`;
      ctx.fillStyle = '#bef264'; ctx.textAlign = 'right'; ctx.fillText('🏓', W - PAD, yVenue + 34); ctx.textAlign = 'left';
      ctx.fillStyle = '#cbd5e1'; setFont(ctx, 500, 12);
      ctx.fillText('Khoảnh khắc tại sân · PeakZone Pro', PAD, ySub + 12);

      // Khung ảnh
      const fx = PAD, fy = yPhoto, fw = CW, fh = photoH;
      ctx.save(); rr(fx, fy, fw, fh, 16); ctx.clip();
      ctx.fillStyle = '#142844'; ctx.fillRect(fx, fy, fw, fh);
      if (photo) {
        const r = Math.max(fw / photo.width, fh / photo.height), pw = photo.width * r, ph = photo.height * r;
        ctx.drawImage(photo, fx + (fw - pw) / 2, fy + (fh - ph) / 2, pw, ph);
      } else {
        ctx.textAlign = 'center'; ctx.fillStyle = '#94a3b8';
        ctx.font = `48px ${FONT}, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"`; ctx.fillText('📸', fx + fw / 2, fy + fh / 2 - 8);
        setFont(ctx, 700, 14); ctx.fillText('Ảnh cá nhân tại sân', fx + fw / 2, fy + fh / 2 + 22);
        setFont(ctx, 400, 12); ctx.fillText('Mở camera để chụp ảnh', fx + fw / 2, fy + fh / 2 + 42);
        ctx.textAlign = 'left';
      }
      ctx.restore();
      rr(fx, fy, fw, fh, 16); ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 2; ctx.stroke();

      // Tem "XÁC THỰC SÂN"
      ctx.save(); ctx.translate(fx + fw - 12 - 52, fy + 12 + 22); ctx.rotate(-6 * Math.PI / 180);
      rr(-52, -22, 104, 44, 8); ctx.fillStyle = 'rgba(2,6,23,.7)'; ctx.fill(); ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#f472b6'; ctx.textAlign = 'center'; spacing('1px'); setFont(ctx, 900, 8); ctx.fillText('PEAKZONE PRO', 0, -5);
      spacing('0px'); setFont(ctx, 900, 14); ctx.fillText('XÁC THỰC SÂN', 0, 13); ctx.restore();

      // Danh hiệu + tên + meta (góc trái dưới ảnh)
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 6;
      const bx = fx + 12;
      let by = fy + fh - 12;
      ctx.fillStyle = '#e2e8f0'; setFont(ctx, 700, 14); ctx.fillText(D.meta, bx, by - 4, fw - 24); by -= 24;
      ctx.fillStyle = '#ffffff'; setFont(ctx, 900, 30); ctx.fillText(D.name, bx, by - 4, fw - 24); by -= 40;
      ctx.restore();
      setFont(ctx, 900, 18);
      const tw = ctx.measureText(D.title).width + 24, th = 34;
      const tg = ctx.createLinearGradient(bx, 0, bx + tw, 0); tg.addColorStop(0, '#ffd83d'); tg.addColorStop(1, '#ff853b');
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 8; rr(bx, by - th + 4, tw, th, 8); ctx.fillStyle = tg; ctx.fill(); ctx.restore();
      ctx.fillStyle = '#020617'; ctx.fillText(D.title, bx + 12, by - th + 4 + 23);

      // Huy hiệu phụ
      setFont(ctx, 700, 12); ctx.textAlign = 'left';
      badgeRows.forEach((row, i) => {
        let x = (W - row.w) / 2; const y = yBadges + i * 28;
        row.items.forEach(([t, w]) => {
          rr(x, y, w, 24, 12); ctx.fillStyle = 'rgba(251,191,36,.15)'; ctx.fill(); ctx.strokeStyle = '#fcd34d'; ctx.lineWidth = 1; ctx.stroke();
          ctx.fillStyle = '#fde68a'; ctx.fillText(t, x + 11, y + 16); x += w + 6;
        });
      });

      // 3 ô thống kê
      const gap = 8, bw = (CW - gap * 2) / 3;
      const bottle = (x, y, color) => {
        ctx.save(); ctx.translate(x, y); ctx.scale(0.75, 0.75);
        ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.stroke(new Path2D('M12 3h8v7l3 4v31a4 4 0 0 1-4 4h-6a4 4 0 0 1-4-4V14l3-4V3Z'));
        ctx.stroke(new Path2D('M12 10h8M10 20h13')); ctx.restore();
      };
      [['TRẬN', D.matches, '#fcd34d', false], ['HÚP', D.won, '#2dd4bf', true, '#bef264'], ['NỘP', D.lost, '#22d3ee', true, '#67e8f9']].forEach((c, i) => {
        const x = PAD + i * (bw + gap), valColor = c[4] || c[2];
        rr(x, yStats, bw, statH, 12); ctx.strokeStyle = c[2]; ctx.lineWidth = 1; ctx.stroke();
        ctx.textAlign = 'center'; ctx.fillStyle = '#cbd5e1'; spacing('1.5px'); setFont(ctx, 700, 10); ctx.fillText(c[0], x + bw / 2, yStats + 18); spacing('0px');
        setFont(ctx, 900, 36); const vw = ctx.measureText(c[1]).width, iw = c[3] ? 24 + 8 : 0, start = x + bw / 2 - (vw + iw) / 2;
        ctx.textAlign = 'left'; ctx.fillStyle = valColor; ctx.fillText(c[1], start, yStats + 56);
        if (c[3]) bottle(start + vw + 8, yStats + 17, valColor);
      });

      // Caption
      ctx.textAlign = 'center'; ctx.fillStyle = '#f9a8d4'; setFont(ctx, 700, 14, true);
      const ny = yNote + (noteH - noteLines.length * 20) / 2;
      noteLines.forEach((ln, i) => ctx.fillText(ln, W / 2, ny + 15 + i * 20));

      // Footer
      ctx.fillStyle = '#94a3b8'; setFont(ctx, 700, 10); spacing('0.5px');
      ctx.textAlign = 'left'; ctx.fillText('PeakZone Pro · Official Check-in', PAD, yFooter + 10);
      ctx.textAlign = 'right'; ctx.fillText(D.venueFooter, W - PAD, yFooter + 10); ctx.textAlign = 'left'; spacing('0px');

      canvas.toBlob(async blob => {
        if (!blob) { if (typeof toast === 'function') toast('Không thể tạo ảnh check-in!', 'error'); return; }
        const file = new File([blob], `peakzone-checkin-${Date.now()}.png`, { type: 'image/png' });
        if (navigator.canShare?.({ files: [file] })) {
          try { await navigator.share({ files: [file], title: 'Check-in PeakZone Pro' }); if (typeof toast === 'function') toast('Đã mở menu lưu / chia sẻ ảnh check-in!', 'success'); return; }
          catch (err) { if (err?.name === 'AbortError') return; }
        }
        const url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2500);
        if (typeof toast === 'function') toast('Đã tải ảnh đúng như thẻ đang hiển thị!', 'success');
      }, 'image/png', 1);
    } catch (err) {
      console.error('Lỗi xuất thẻ check-in:', err);
      if (typeof toast === 'function') toast('Không thể xuất ảnh thẻ check-in. Vui lòng thử lại.', 'error');
    }
  };
})();
