/* PEAKZONE Stage 6 — DUPR profile, progress, match filters and guest session/billing UI.
 * Read-only profile layer. Queue actions call the existing PZLobbySetReady API;
 * this module does not write ratings, payment records, or session state directly.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.PeakZoneProfileDashboard = api;
    if (root.document) api.install(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MODE_LABELS = Object.freeze({ all: 'Tất cả', singles: 'Đơn', doubles: 'Đôi' });
  const fmt3 = value => Number(value).toFixed(3);
  const num = value => {
    const result = Number(value);
    return Number.isFinite(result) ? result : 0;
  };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  function normalizeMode(value, matchType) {
    const raw = String(value || matchType || '').trim().toLowerCase();
    if (['singles', 'single', 's', 'ms', 'ws', '1v1', 'đơn'].includes(raw)) return 'singles';
    if (['doubles', 'double', 'd', 'od', 'md', 'wd', 'xd', '2v2', 'đôi', 'open'].includes(raw)) return 'doubles';
    return 'unknown';
  }

  function playerRating(player, mode) {
    if (!player) return null;
    const raw = mode === 'singles' ? player.duprSingles : player.duprDoubles ?? player.dupr;
    if (raw === undefined || raw === null || raw === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 2 && value <= 8 ? value : null;
  }

  function matchBelongsToPlayer(log, playerId) {
    const id = String(playerId ?? '');
    return (log?.winIds || []).some(value => String(value) === id) ||
      (log?.loseIds || []).some(value => String(value) === id);
  }

  function modeForLog(log) {
    return normalizeMode(log?.duprMode, log?.matchType || log?.match_type);
  }

  function buildMatchHistory(playerId, logs, players, mode = 'all', duprHistory = [], playerName = '') {
    const id = String(playerId ?? '');
    const playerMap = new Map((Array.isArray(players) ? players : []).map(player => [String(player.id), player]));
    const history = (Array.isArray(logs) ? logs : [])
      .filter(log => log && log.kind === 'match' && !log.undone && !log.cancelled && log.status !== 'cancelled')
      .filter(log => matchBelongsToPlayer(log, id))
      .map(log => {
        const matchMode = modeForLog(log);
        const isWin = (log.winIds || []).some(value => String(value) === id);
        const ownIds = isWin ? (log.winIds || []) : (log.loseIds || []);
        const opponentIds = isWin ? (log.loseIds || []) : (log.winIds || []);
        const ownNames = isWin ? (log.winNames || []) : (log.loseNames || []);
        const opponentNames = isWin ? (log.loseNames || []) : (log.winNames || []);
        const delta = num(log.duprDeltas?.[id]);
        const hasDelta = Object.prototype.hasOwnProperty.call(log.duprDeltas || {}, id) &&
          Number.isFinite(Number(log.duprDeltas[id]));
        const score = log.score && Number.isFinite(Number(log.score.a)) && Number.isFinite(Number(log.score.b))
          ? `${Number(log.score.a)}–${Number(log.score.b)}` : 'Chưa có tỷ số';
        const timestamp = Number(log.ts) || Date.parse(`${log.day || ''} ${log.time || ''}`) || 0;
        return {
          id: String(log.matchId || log.match_id || log.id || ''),
          mode: matchMode,
          isWin,
          result: isWin ? 'THẮNG' : 'THUA',
          ownNames: ownIds.map((playerId, index) => playerMap.get(String(playerId))?.name || ownNames[index] || 'VĐV'),
          opponentNames: opponentIds.map((playerId, index) => playerMap.get(String(playerId))?.name || opponentNames[index] || 'Đối thủ'),
          score,
          delta,
          hasDelta,
          duprStatus: log.duprStatus || (hasDelta ? 'applied' : 'not_applied'),
          court: log.courtName || (log.source === 'tournament' ? 'Giải đấu' : 'Sân'),
          room: log.roomId || '',
          sourceLabel: log.source === 'tournament' || log.source === 'tournament_dupr' ? 'Giải đấu' : 'Xé vé',
          day: log.day || '',
          time: log.time || '',
          timestamp
        };
      })
      .filter(item => mode === 'all' || item.mode === mode);

    // Tournament results are stored in the synchronized player.duprHistory,
    // not necessarily in the local xé-vé state.logs collection. Include them
    // without duplicating a match already represented by a full match log.
    const seenMatchIds = new Set(history.map(item => item.id).filter(Boolean));
    (Array.isArray(duprHistory) ? duprHistory : []).forEach(entry => {
      const matchId = String(entry?.matchId || entry?.match_id || entry?.id || '');
      if (!matchId || seenMatchIds.has(matchId)) return;
      const matchMode = normalizeMode(entry?.mode);
      if (!['singles', 'doubles'].includes(matchMode) || (mode !== 'all' && matchMode !== mode)) return;
      const resultRaw = String(entry?.result || '').toLowerCase();
      const isWin = resultRaw === 'win' || resultRaw.includes('thắng') || resultRaw.includes('win');
      const scoreA = Number(entry?.score?.a), scoreB = Number(entry?.score?.b);
      const hasScore = Number.isFinite(scoreA) && Number.isFinite(scoreB);
      const timestamp = Date.parse(entry?.playedAt || entry?.played_at || entry?.day || '') || 0;
      const delta = Number(entry?.delta);
      const isTournament = entry?.source === 'tournament' || entry?.source === 'tournament_dupr';
      const sourceLabel = isTournament ? 'Giải đấu' : 'Xé vé';
      history.push({
        id: matchId,
        mode: matchMode,
        isWin,
        result: isWin ? 'THẮNG' : 'THUA',
        ownNames: [playerName || 'Bạn'],
        opponentNames: [isTournament ? 'Trận giải đấu' : 'Trận xé vé'],
        score: hasScore ? `${scoreA}–${scoreB}` : 'Chưa có tỷ số',
        delta,
        hasDelta: Number.isFinite(delta),
        duprStatus: 'applied',
        court: sourceLabel,
        room: '',
        sourceLabel,
        day: entry?.day || '',
        time: entry?.time || '',
        timestamp
      });
      seenMatchIds.add(matchId);
    });

    return history.sort((a, b) => b.timestamp - a.timestamp);
  }

  function buildRatingTimeline(player, playerId, logs, mode) {
    if (!player || !['singles', 'doubles'].includes(mode)) return [];
    const directHistory = (Array.isArray(player.duprHistory) ? player.duprHistory : [])
      .filter(entry => normalizeMode(entry.mode) === mode)
      .map(entry => ({
        matchId: String(entry.matchId || entry.match_id || entry.id || ''),
        timestamp: Date.parse(entry.playedAt || entry.played_at || entry.day || '') || 0,
        ratingBefore: Number(entry.ratingBefore),
        ratingAfter: Number(entry.ratingAfter ?? entry.dupr),
        delta: Number(entry.delta),
        note: entry.result || entry.note || 'Trận đấu'
      }))
      .filter(entry => Number.isFinite(entry.ratingAfter) && Number.isFinite(entry.delta))
      .sort((a, b) => a.timestamp - b.timestamp);

    if (directHistory.length) return directHistory.map((entry, index) => ({
      index: index + 1,
      matchId: entry.matchId,
      timestamp: entry.timestamp,
      value: entry.ratingAfter,
      delta: entry.delta,
      note: entry.note
    }));

    // Cross-device fallback: use synced match logs and reconstruct the baseline
    // from the current rating. No synthetic +0.1/-0.1 history is created.
    const currentRating = playerRating(player, mode);
    if (currentRating === null) return [];
    const events = (Array.isArray(logs) ? logs : [])
      .filter(log => log && log.kind === 'match' && !log.undone && !log.cancelled && modeForLog(log) === mode)
      .filter(log => matchBelongsToPlayer(log, playerId))
      .filter(log => Object.prototype.hasOwnProperty.call(log.duprDeltas || {}, String(playerId)))
      .map(log => ({
        matchId: String(log.matchId || log.match_id || log.id || ''),
        timestamp: Number(log.ts) || Date.parse(`${log.day || ''} ${log.time || ''}`) || 0,
        delta: Number(log.duprDeltas[String(playerId)])
      }))
      .filter(event => Number.isFinite(event.delta))
      .sort((a, b) => a.timestamp - b.timestamp);
    if (!events.length) return [];
    let before = currentRating - events.reduce((sum, event) => sum + event.delta, 0);
    return events.map((event, index) => {
      const after = before + event.delta;
      const point = { index: index + 1, matchId: event.matchId, timestamp: event.timestamp, value: Number(after.toFixed(3)), delta: Number(event.delta.toFixed(3)), note: 'Trận đấu' };
      before = after;
      return point;
    });
  }

  function buildChartSvg(points, label) {
    const sourceData = (Array.isArray(points) ? points : []).filter(point => Number.isFinite(Number(point.value)));
    if (!sourceData.length) return '<div class="pz6-empty">Chưa có lịch sử biến động điểm ở thể thức này.</div>';
    // Bound SVG complexity for long-running player histories while preserving endpoints.
    const maxChartPoints = 120;
    const data = sourceData.length <= maxChartPoints ? sourceData : Array.from({ length: maxChartPoints }, (_, index) => {
      const sourceIndex = Math.round(index * (sourceData.length - 1) / (maxChartPoints - 1));
      return sourceData[sourceIndex];
    });
    const width = 680, height = 188, left = 48, right = 18, top = 18, bottom = 34;
    const values = data.map(point => Number(point.value));
    let min = Math.min(...values), max = Math.max(...values);
    const spread = max - min;
    const pad = Math.max(spread * 0.18, 0.015);
    min = Math.max(2, min - pad); max = Math.min(8, max + pad);
    if (max - min < 0.01) { min = Math.max(2, min - 0.01); max = Math.min(8, max + 0.01); }
    const plotW = width - left - right, plotH = height - top - bottom;
    const x = index => data.length === 1 ? left + plotW / 2 : left + (index / (data.length - 1)) * plotW;
    const y = value => top + ((max - value) / (max - min)) * plotH;
    const polyline = data.map((point, index) => `${x(index).toFixed(1)},${y(Number(point.value)).toFixed(1)}`).join(' ');
    const grid = [0, 1, 2, 3].map(i => {
      const gy = top + (i / 3) * plotH;
      const value = max - ((max - min) * i / 3);
      return `<line x1="${left}" y1="${gy}" x2="${width - right}" y2="${gy}" stroke="#334155" stroke-dasharray="4 5"/><text x="${left - 8}" y="${gy + 4}" text-anchor="end" fill="#94a3b8" font-size="10">${value.toFixed(3)}</text>`;
    }).join('');
    const dots = data.map((point, index) => `<circle cx="${x(index)}" cy="${y(Number(point.value))}" r="3.5" fill="#a3e635"><title>${esc(Number(point.value).toFixed(3))} · ${esc(point.note || 'DUPR')}</title></circle>`).join('');
    const first = data[0], last = data[data.length - 1];
    const change = Number(last.value) - Number(first.value);
    return `<div class="pz6-chart-wrap"><div class="pz6-chart-head"><span>${esc(label)}</span><b class="${change >= 0 ? 'is-up' : 'is-down'}">${change >= 0 ? '+' : ''}${change.toFixed(3)}</b></div><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Biểu đồ biến động ${esc(label)}" class="pz6-chart">${grid}<polyline points="${polyline}" fill="none" stroke="#a3e635" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${dots}<text x="${left}" y="${height - 8}" fill="#94a3b8" font-size="10">Cũ hơn</text><text x="${width - right}" y="${height - 8}" text-anchor="end" fill="#94a3b8" font-size="10">Mới nhất</text></svg><div class="pz6-chart-foot">${sourceData.length} lần cập nhật · Điểm mới nhất ${fmt3(Number(last.value))}</div></div>`;
  }

  function deriveQueueLabel(queue, inMatch) {
    if (!queue?.active) return 'Chưa kết nối sảnh';
    if (inMatch || queue.queueStatus === 'in_match') return 'Đang thi đấu';
    if (queue.queueStatus === 'completed') return 'Phiên đã hoàn tất';
    if (queue.queueStatus === 'paused' || queue.ready === false && queue.queueStatus === 'paused') return 'Đã tạm dừng xé vé';
    if (queue.ready) return 'Đang chờ ghép trận';
    return 'Đã điểm danh · Chưa bắt đầu';
  }

  function derivePaymentLabel(bill) {
    const due = Math.max(0, num(bill?.due));
    const paid = Math.max(0, num(bill?.paid));
    const total = Math.max(0, bill?.total == null ? due + paid : num(bill.total));
    if (total <= 0) return { status: 'none', label: 'Không phát sinh khoản thu', due, paid };
    if (due <= 0) return { status: 'paid', label: 'Đã thanh toán đủ', due, paid };
    if (paid > 0) return { status: 'partial', label: 'Đã thanh toán một phần', due, paid };
    return { status: 'unpaid', label: 'Chưa thanh toán', due, paid };
  }

  function install(root) {
    const doc = root.document;
    if (!doc || root.__pzStage6ProfileInstalled) return;
    root.__pzStage6ProfileInstalled = true;
    const stateNow = () => {
      try { return typeof state !== 'undefined' && state ? state : (root.state || {}); }
      catch (_) { return root.state || {}; }
    };
    const sessionNow = () => {
      try { return typeof session !== 'undefined' && session ? session : (root.session || {}); }
      catch (_) { return root.session || {}; }
    };
    const safePlayerKey = player => {
      try { if (typeof playerKey === 'function') return String(playerKey(player)); } catch (_) {}
      return String(player?.id || player?.phone || player?.name || '');
    };
    const style = doc.createElement('style');
    style.id = 'pz-stage6-profile-styles';
    style.textContent = `
      .pz6-panel{display:grid;gap:12px;margin-top:14px;color:#e2e8f0}
      .pz6-score-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
      .pz6-score-card,.pz6-card{min-width:0;border:1px solid #334155;background:#111e31;border-radius:14px;padding:12px}
      .pz6-score-card small,.pz6-muted{display:block;color:#94a3b8;font-size:11px}
      .pz6-score-card strong{display:block;margin-top:5px;font:800 25px ui-monospace,monospace;color:#d9f99d;overflow-wrap:anywhere}
      .pz6-score-card.singles strong{color:#fbbf24}.pz6-score-card.doubles strong{color:#67e8f9}
      .pz6-control-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
      .pz6-select{min-height:38px;max-width:100%;border:1px solid #475569;border-radius:9px;background:#0f172a;color:#e2e8f0;padding:7px 10px;font-size:12px}
      .pz6-chart-wrap{border:1px solid #334155;border-radius:13px;background:#0b1627;padding:10px;min-width:0}
      .pz6-chart-head{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;font-weight:700}
      .pz6-chart-head .is-up{color:#86efac}.pz6-chart-head .is-down{color:#fda4af}
      .pz6-chart{display:block;width:100%;height:auto;max-height:230px;overflow:visible}
      .pz6-chart-foot{font-size:10px;color:#94a3b8;text-align:right}
      .pz6-empty{padding:18px 10px;border:1px dashed #475569;border-radius:12px;text-align:center;color:#94a3b8;font-size:12px}
      .pz6-match-list{display:grid;gap:8px}
      .pz6-match-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;border:1px solid #334155;background:#0f1b2c;border-radius:12px;padding:10px;font-size:12px}
      .pz6-match-title{font-weight:700;overflow-wrap:anywhere}.pz6-match-meta{font-size:10px;color:#94a3b8;margin-top:3px}
      .pz6-tag{display:inline-flex;align-items:center;border:1px solid #475569;border-radius:999px;padding:3px 8px;font-size:10px;font-weight:700;white-space:nowrap}
      .pz6-tag.win,.pz6-status.paid{color:#86efac;border-color:#166534;background:#052e1a}.pz6-tag.loss{color:#fda4af;border-color:#9f1239;background:#4c0519}
      .pz6-status{display:inline-flex;align-items:center;border-radius:999px;border:1px solid #475569;padding:4px 9px;font-size:10px;font-weight:700}
      .pz6-status.partial{color:#fcd34d;border-color:#92400e;background:#451a03}.pz6-status.unpaid{color:#fda4af;border-color:#9f1239;background:#4c0519}.pz6-status.none{color:#cbd5e1;border-color:#475569;background:#1e293b}
      .pz6-action{border:1px solid #84cc16;background:#365314;color:#ecfccb;padding:9px 13px;border-radius:10px;font-size:12px;font-weight:800;min-height:40px}
      .pz6-action.secondary{border-color:#475569;background:#1e293b;color:#e2e8f0}
      .pz6-action:disabled{opacity:.48;cursor:not-allowed}
      .pz6-status-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
      .pz6-status-card{min-width:0;padding:11px;border:1px solid #334155;border-radius:12px;background:#0f1b2c}
      .pz6-status-card b{display:block;margin-top:5px;font-size:13px;overflow-wrap:anywhere}
      @media(max-width:560px){.pz6-score-grid,.pz6-status-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.pz6-match-row{grid-template-columns:minmax(0,1fr)}.pz6-match-row>div:last-child{text-align:left!important}.pz6-action{flex:1 1 100%}.pz6-control-row{align-items:stretch}.pz6-select{width:100%}}
    `;
    doc.head.appendChild(style);

    function getGuestPlayer() {
      const s = sessionNow(), st = stateNow();
      const phone = String(s.phone || '').replace(/\D/g, '');
      const candidates = (st.players || []).filter(player => !player.left && player.approved !== false &&
        phone && String(player.phone || '').replace(/\D/g, '') === phone);
      return candidates.find(player => String(player.roomId || '') === String(s.roomId || '')) || candidates[0] || null;
    }

    function renderPanel(player, playerId, mode, context) {
      const st = stateNow();
      const single = playerRating(player, 'singles');
      const double = playerRating(player, 'doubles');
      const timelineMode = mode === 'all' ? 'doubles' : mode;
      const timeline = buildRatingTimeline(player, playerId, st.logs || [], timelineMode);
      const history = buildMatchHistory(playerId, st.logs || [], st.players || [], mode, player?.duprHistory || [], player?.name || '');
      const allHistory = buildMatchHistory(playerId, st.logs || [], st.players || [], 'all', player?.duprHistory || [], player?.name || '');
      const title = context === 'guest' ? 'DUPR của bạn' : 'Hồ sơ DUPR';
      const modeInfo = mode === 'all' ? 'Biểu đồ đang hiển thị biến động điểm đôi. Chọn Đơn hoặc Đôi để xem riêng.' : `Biểu đồ biến động DUPR ${MODE_LABELS[mode].toLowerCase()}.`;
      const displayedHistory = history.slice(0, 40);
      const matchRows = displayedHistory.length ? displayedHistory.map(match => {
        const dateText = match.day ? `${match.day} ${match.time}` : (match.timestamp ? new Date(match.timestamp).toLocaleString('vi-VN') : '');
        const delta = match.hasDelta ? `<b class="${match.delta >= 0 ? 'text-emerald-300' : 'text-rose-300'}">${match.delta >= 0 ? '+' : ''}${match.delta.toFixed(3)}</b>` : '<span class="pz6-muted">Chưa cập nhật DUPR</span>';
        return `<article class="pz6-match-row"><div><div class="flex flex-wrap items-center gap-2"><span class="pz6-tag ${match.isWin ? 'win' : 'loss'}">${match.result}</span><span class="pz6-tag">${MODE_LABELS[match.mode] || 'Chưa phân loại'}</span><span class="pz6-tag">${esc(match.sourceLabel || 'Thi đấu')}</span><span class="pz6-match-title">${esc(match.ownNames.join(' & '))} vs ${esc(match.opponentNames.join(' & '))}</span></div><div class="pz6-match-meta">${esc(match.court)} · ${esc(dateText)} · ${esc(match.score)}</div></div><div class="text-right"><div class="font-mono font-bold text-cyan-200">${esc(match.score)}</div><div class="text-xs mt-1">${delta}</div></div></article>`;
      }).join('') : '<div class="pz6-empty">Chưa có trận phù hợp với bộ lọc.</div>';
      return `<section class="pz6-panel" data-pz6-profile-panel="${context}">
        <header class="pz6-control-row"><div><h4 class="font-extrabold text-sm text-cyan-200">📊 ${title}</h4><p class="pz6-muted">Điểm đơn và đôi độc lập · hiển thị chính xác đến 0,001</p></div><select class="pz6-select" data-pz6-mode aria-label="Lọc DUPR theo thể thức"><option value="all" ${mode === 'all' ? 'selected' : ''}>Tất cả thể thức</option><option value="singles" ${mode === 'singles' ? 'selected' : ''}>Đơn</option><option value="doubles" ${mode === 'doubles' ? 'selected' : ''}>Đôi</option></select></header>
        <div class="pz6-score-grid"><div class="pz6-score-card singles"><small>DUPR ĐƠN</small><strong>${single === null ? 'Chưa có' : fmt3(single)}</strong><span class="pz6-muted">${num(player?.duprSinglesMatches)} trận đơn đã tính</span></div><div class="pz6-score-card doubles"><small>DUPR ĐÔI</small><strong>${double === null ? 'Chưa có' : fmt3(double)}</strong><span class="pz6-muted">${num(player?.duprDoublesMatches)} trận đôi đã tính</span></div></div>
        <div class="pz6-card space-y-2"><div class="pz6-control-row"><b class="text-xs">📈 Biểu đồ biến động</b><span class="pz6-muted">${mode === 'all' ? 'Đôi mặc định' : MODE_LABELS[mode]}</span></div>${buildChartSvg(timeline, `DUPR ${MODE_LABELS[timelineMode]}`)}<p class="pz6-muted">${esc(modeInfo)}</p></div>
        <div class="pz6-card space-y-2"><div class="pz6-control-row"><b class="text-xs">🏓 Lịch sử trận (${history.length}/${allHistory.length})</b><span class="pz6-muted">${mode === 'all' ? 'Tất cả' : MODE_LABELS[mode]}</span></div><div class="pz6-match-list">${matchRows}</div>${history.length > displayedHistory.length ? `<p class="pz6-muted">Đang hiển thị ${displayedHistory.length} trận gần nhất / ${history.length} trận phù hợp.</p>` : ''}</div>
      </section>`;
    }

    function attachPanelEvents(panel, player, playerId, context) {
      const select = panel.querySelector('[data-pz6-mode]');
      if (select) select.addEventListener('change', () => {
        const host = panel.parentElement;
        const mode = ['singles', 'doubles'].includes(select.value) ? select.value : 'all';
        const temp = doc.createElement('div'); temp.innerHTML = renderPanel(player, playerId, mode, context);
        const next = temp.firstElementChild;
        if (next) {
          if (context === 'guest') root.__pz6GuestMode = mode;
          if (context === 'owner') root.__pz6OwnerMode = mode;
          panel.replaceWith(next);
          attachPanelEvents(next, player, playerId, context);
        }
      });
    }

    function renderGuestEnhancements() {
      const s = sessionNow();
      if (s.role !== 'guest') return;
      const host = doc.getElementById('gSecProfile');
      if (!host) return;
      doc.getElementById('pzStage6GuestProfile')?.remove();
      const player = getGuestPlayer();
      const playerId = player?.id || '';
      const st = stateNow();
      const queue = typeof root.PZLobbyGuestStatus === 'function' ? root.PZLobbyGuestStatus() : { active: false, ready: false, queueStatus: 'checked_in' };
      const inMatch = !!player && (st.matches || []).some(match => [...(match.teamA || []), ...(match.teamB || [])].some(id => String(id) === String(player.id)));
      const queueLabel = deriveQueueLabel(queue, inMatch);
      let bill = null;
      try { if (player && typeof billOf === 'function') bill = billOf(player); } catch (_) {}
      const payment = player ? derivePaymentLabel(bill || {}) : { status: 'none', label: 'Chưa có hóa đơn cá nhân', due: 0, paid: 0 };
      const amount = value => typeof fmtMoney === 'function' ? fmtMoney(value) : `${num(value).toLocaleString('vi-VN')}đ`;
      const social = !!queue.social;
      const actionText = queue.ready ? '⏸ TẠM DỪNG XÉ VÉ' : (queue.queueStatus === 'paused' ? '▶ TIẾP TỤC XÉ VÉ' : '🎾 BẮT ĐẦU XÉ VÉ');
      const actionDisabled = !queue.active || social || typeof root.PZLobbySetReady !== 'function';
      const mode = root.__pz6GuestMode || 'all';
      const panel = doc.createElement('section');
      panel.id = 'pzStage6GuestProfile';
      panel.className = 'pz6-panel';
      panel.innerHTML = `<section class="pz6-card space-y-3"><div class="pz6-control-row"><div><h4 class="font-extrabold text-sm text-lime-200">🎟️ Trạng thái phiên xé vé</h4><p class="pz6-muted">Trạng thái tham gia tách biệt với kết nối mạng.</p></div><span class="pz6-status ${queue.ready ? 'paid' : queue.queueStatus === 'paused' ? 'partial' : ''}">${esc(queueLabel)}</span></div><div class="pz6-status-grid"><div class="pz6-status-card"><small class="pz6-muted">Phiên / hàng chờ</small><b>${esc(queue.queueSessionId || player?.queueSessionId || 'Đã điểm danh')}</b></div><div class="pz6-status-card"><small class="pz6-muted">Thanh toán xé vé</small><b><span class="pz6-status ${payment.status}">${esc(payment.label)}</span></b><small class="pz6-muted mt-1">Đã thu ${amount(payment.paid)} · Còn ${amount(payment.due)}</small></div></div><div class="pz6-control-row"><span class="pz6-muted">${inMatch ? 'Bạn đang có trận; tạm dừng chỉ ngăn ghép trận tiếp theo.' : 'Có thể tạm dừng và tiếp tục mà không rời phòng.'}</span><button type="button" class="pz6-action" data-pz6-queue-toggle ${actionDisabled ? 'disabled aria-disabled="true"' : ''}>${actionText}</button></div></section>`;
      host.appendChild(panel);
      panel.insertAdjacentHTML('beforeend', renderPanel(player, playerId, mode, 'guest'));
      attachPanelEvents(panel.querySelector('[data-pz6-profile-panel]'), player, playerId, 'guest');
      const toggle = panel.querySelector('[data-pz6-queue-toggle]');
      if (toggle && !actionDisabled) toggle.addEventListener('click', async () => {
        toggle.disabled = true;
        const target = !queue.ready;
        try {
          const ok = await root.PZLobbySetReady(target);
          if (ok) {
            root.__pz6GuestMode = mode;
            if (typeof root.renderGuestHomeCard === 'function') root.renderGuestHomeCard();
            else renderGuestEnhancements();
          }
        } catch (error) {
          console.warn('[PEAKZONE Stage 6] queue action', error);
          toggle.disabled = false;
        }
      });
    }

    function findOwnerProfilePlayer() {
      const st = stateNow();
      let key = root.__pz6CurrentProfileKey || '';
      try { if (!key && typeof currentProfileKey !== 'undefined') key = currentProfileKey; } catch (_) {}
      if (!key) return null;
      const players = st.players || [];
      return players.find(player => String(player.id) === String(key) || safePlayerKey(player) === String(key)) || null;
    }

    function renderOwnerEnhancements() {
      const modal = doc.getElementById('athleteProfileModal');
      const host = doc.getElementById('apfBodyDupr');
      if (!modal || modal.classList.contains('hidden') || !host) return;
      const player = findOwnerProfilePlayer();
      if (!player) return;
      doc.getElementById('pzStage6OwnerProfile')?.remove();
      const panel = doc.createElement('div');
      panel.id = 'pzStage6OwnerProfile';
      panel.className = 'mt-3';
      panel.innerHTML = renderPanel(player, player.id, root.__pz6OwnerMode || 'all', 'owner');
      host.appendChild(panel);
      attachPanelEvents(panel.querySelector('[data-pz6-profile-panel]'), player, player.id, 'owner');
    }

    function wrap(name, after) {
      const original = root[name];
      if (typeof original !== 'function' || original.__pzStage6Wrapped) return;
      const wrapped = function (...args) {
        const result = original.apply(this, args);
        try { after(...args); } catch (error) { console.warn(`[PEAKZONE Stage 6] ${name} enhancement`, error); }
        return result;
      };
      wrapped.__pzStage6Wrapped = true;
      root[name] = wrapped;
    }

    wrap('renderGuestHomeCard', renderGuestEnhancements);
    wrap('renderAthleteProfileModal', renderOwnerEnhancements);
    const originalOpenProfile = root.openAthleteProfileModal;
    if (typeof originalOpenProfile === 'function' && !originalOpenProfile.__pzStage6Wrapped) {
      const wrappedOpen = function (key, ...args) {
        root.__pz6CurrentProfileKey = String(key || '');
        const result = originalOpenProfile.call(this, key, ...args);
        try { renderOwnerEnhancements(); } catch (error) { console.warn('[PEAKZONE Stage 6] profile open', error); }
        return result;
      };
      wrappedOpen.__pzStage6Wrapped = true;
      root.openAthleteProfileModal = wrappedOpen;
    }
    doc.addEventListener('click', event => {
      const target = event.target?.closest?.('[data-pz6-queue-toggle]');
      if (target && target.disabled) event.preventDefault();
    });
    root.addEventListener('pz-guest-session-updated', () => renderGuestEnhancements());
    if (doc.body?.classList.contains('pz-guest-mode')) renderGuestEnhancements();
  }

  return Object.freeze({
    normalizeMode,
    playerRating,
    buildMatchHistory,
    buildRatingTimeline,
    buildChartSvg,
    deriveQueueLabel,
    derivePaymentLabel,
    install
  });
});
