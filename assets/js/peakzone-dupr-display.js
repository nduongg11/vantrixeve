/* PEAKZONE DUPR display helpers — presentation only; never changes ratings. */
(function (root) {
  'use strict';
  if (!root) return;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  function normalizeMode(value) {
    const raw = String(value ?? '').trim().toLowerCase();
    if (['singles', 'single', 's', 'ms', 'ws', '1v1', 'đơn'].includes(raw)) return 'singles';
    if (['doubles', 'double', 'd', 'od', 'md', 'wd', 'xd', '2v2', 'đôi', 'open'].includes(raw)) return 'doubles';
    return 'unknown';
  }

  function matchMode(matchOrMode) {
    if (typeof matchOrMode === 'string' || typeof matchOrMode === 'number') {
      return normalizeMode(matchOrMode);
    }
    const match = matchOrMode && typeof matchOrMode === 'object' ? matchOrMode : {};
    const explicit = normalizeMode(match.duprMode || match.mode || match.matchType || match.match_type);
    if (explicit !== 'unknown') return explicit;
    const a = Array.isArray(match.teamA) ? match.teamA.length : 0;
    const b = Array.isArray(match.teamB) ? match.teamB.length : 0;
    if (a === 1 && b === 1) return 'singles';
    if (a === 2 && b === 2) return 'doubles';
    return 'unknown';
  }

  function rating(player, mode) {
    if (!player || !['singles', 'doubles'].includes(mode)) return null;
    const raw = mode === 'singles' ? player.duprSingles : (player.duprDoubles ?? player.dupr);
    if (raw === undefined || raw === null || raw === '') return 2.0;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 2 && value <= 8 ? Number(value.toFixed(3)) : null;
  }

  function ratingText(player, mode) {
    const label = mode === 'singles' ? 'ĐƠN' : 'ĐÔI';
    const value = rating(player, mode);
    return `${label} ${value === null ? '—' : value.toFixed(3)}`;
  }

  function ratingBadgeHtml(player, mode) {
    const normalized = mode === 'both' ? 'both' : normalizeMode(mode);
    const modes = normalized === 'both' ? ['singles', 'doubles'] : [normalized];
    return modes.filter(item => item !== 'unknown').map(item => {
      const value = rating(player, item);
      const label = item === 'singles' ? 'ĐƠN' : 'ĐÔI';
      const valueText = value === null ? '—' : value.toFixed(3);
      const field = item === 'singles' ? player?.duprSingles : (player?.duprDoubles ?? player?.dupr);
      const isBaseline = field === undefined || field === null || field === '';
      const title = value === null ? `DUPR ${label.toLowerCase()} không hợp lệ` : (isBaseline ? `Điểm nền ${valueText} · chưa có trận được tính` : `DUPR ${label.toLowerCase()} ${valueText}`);
      return `<span class="pz-dupr-badge pz-dupr-badge--${item}" title="${esc(title)}"><span>${label}</span><b>${valueText}</b></span>`;
    }).join('');
  }

  function playerNameHtml(player, matchOrMode = 'both') {
    const name = esc(player?.name || 'VĐV');
    const mode = matchOrMode === 'both' ? 'both' : matchMode(matchOrMode);
    const badges = ratingBadgeHtml(player, mode);
    return `<span class="pz-dupr-player-name">${name}${badges ? `<span class="pz-dupr-badges">${badges}</span>` : ''}</span>`;
  }

  function teamNameHtml(ids, players, matchOrMode = 'both') {
    const playerMap = new Map((Array.isArray(players) ? players : []).map(player => [String(player?.id), player]));
    return (Array.isArray(ids) ? ids : []).map(id => playerNameHtml(playerMap.get(String(id)) || { name: '?' }, matchOrMode)).join('<span class="pz-dupr-team-separator">&amp;</span>');
  }

  function installStyles() {
    if (!root.document || root.document.getElementById('pz-dupr-display-styles')) return;
    const style = root.document.createElement('style');
    style.id = 'pz-dupr-display-styles';
    style.textContent = `
      .pz-dupr-player-name{display:inline-flex;align-items:center;justify-content:center;gap:5px;flex-wrap:wrap;max-width:100%;vertical-align:middle;line-height:1.5}
      .pz-dupr-badges{display:inline-flex;align-items:center;gap:3px;flex-wrap:wrap;vertical-align:middle}
      .pz-dupr-badge{display:inline-flex;align-items:center;gap:3px;border:1px solid #64748b66;border-radius:999px;padding:1px 6px;font:800 9px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;letter-spacing:.01em}
      .pz-dupr-badge--singles{color:#fde68a;background:#92400e30;border-color:#fbbf2466}
      .pz-dupr-badge--doubles{color:#a5f3fc;background:#155e7530;border-color:#22d3ee66}
      .pz-dupr-team-separator{display:inline-block;padding:0 5px;color:#94a3b8;font-weight:500}
      .pz-dupr-option{color:inherit}
      @media(max-width:520px){.pz-dupr-badge{font-size:8px;padding:1px 5px}.pz-dupr-player-name{gap:4px}}
    `;
    root.document.head.appendChild(style);
  }

  const api = Object.freeze({ normalizeMode, matchMode, rating, ratingText, ratingBadgeHtml, playerNameHtml, teamNameHtml, installStyles });
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PZDuprDisplay = api;
  root.PZDuprPlayerNameHtml = playerNameHtml;
  root.PZDuprTeamNameHtml = teamNameHtml;
  installStyles();
})(typeof window !== 'undefined' ? window : globalThis);
