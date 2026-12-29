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

  // A badge is a venue designation, never a client-side phone/name comparison.
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  const typedId = (prefix, value) => uuid.test(String(value || '')) ? prefix + String(value).toLowerCase() : '';
  let identities = new Set();
  function identityKeys(value) {
    if (!value || typeof value !== 'object') return [];
    const profile = typedId('p-', value.profile_id || value.profileId);
    const member = typedId('m-', value.lobbyMemberId || value.member_id || value.memberId || value.id);
    // An explicit valid profile takes precedence; never transfer a badge to a conflicting profile.
    return profile ? [profile] : member ? [member] : [];
  }
  const identityKey = value => identityKeys(value)[0] || '';
  function isPeakZoneVerifiedPhone(value) {
    return identities.has(identityKey(value)) || identityKeys(value).some(key => identities.has(key));
  }
  let sequence = 0, activeScope = '', inFlight = null, lastFetch = 0;
  const badge = '<span class="pz-verified-user" role="img" aria-label="Tài khoản được Vân Trì xác nhận" title="Tài khoản được Vân Trì xác nhận"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="pz-verified-seal" d="M8.50 3.55 C9.34 -0.52 14.66 -0.52 15.50 3.55 C18.97 1.27 22.73 5.03 20.45 8.50 C24.52 9.34 24.52 14.66 20.45 15.50 C22.73 18.97 18.97 22.73 15.50 20.45 C14.66 24.52 9.34 24.52 8.50 20.45 C5.03 22.73 1.27 18.97 3.55 15.50 C-0.52 14.66 -0.52 9.34 3.55 8.50 C1.27 5.03 5.03 1.27 8.50 3.55 Z" fill="#1877F2"/><path d="m7.3 12.1 3.1 3.2 6.5-6.8" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  function repaint() {
    root.document?.querySelectorAll('[data-vt-identity]').forEach(el => {
      const on = String(el.dataset.vtIdentity || '').split(' ').some(key => identities.has(key));
      if (on !== !!el.firstElementChild) el.innerHTML = on ? badge : '';
    });
  }
  function authContext() {
    const role = root.session?.role;
    if (root.session && role !== 'guest' && role !== 'admin') return null;
    const ctx = root.PZLobbyCommunityContext?.();
    const owner = role === 'admin' ? root.PZOwner?.token?.() || ctx?.ownerToken : ctx?.isOwnerLounge ? ctx.ownerToken : '';
    const token = owner || role === 'admin' ? '' : ctx?.token || '';
    if (!token && !owner) return null;
    return {token,owner:owner || '', scope: role + ':' + (owner || token)};
  }
  function clearVerification(scope = '') {
    sequence++;
    activeScope = scope;
    inFlight = null;
    lastFetch = 0;
    if (identities.size) { identities.clear(); repaint(); }
  }
  async function refreshVerification(force = false) {
    const auth = authContext();
    if (!auth || typeof sbClient === 'undefined' || !sbClient) {
      clearVerification();
      return;
    }
    if (activeScope !== auth.scope) clearVerification(auth.scope);
    if (inFlight || (!force && Date.now() - lastFetch < 10000)) return;
    lastFetch = Date.now();
    const current = ++sequence;
    inFlight = current;
    try {
      const {data,error} = await sbClient.rpc('vt_verified_ids', {p_token:auth.token,p_owner:auth.owner});
      if (current !== sequence || authContext()?.scope !== auth.scope) return;
      identities = new Set(!error && Array.isArray(data) ? data.filter(id =>
        typeof id === 'string' && /^[pm]-/.test(id) && uuid.test(id.slice(2))).map(id => id.toLowerCase()) : []);
      repaint();
    } catch {
      if (current === sequence && authContext()?.scope === auth.scope) { identities.clear(); repaint(); }
    } finally {
      if (inFlight === current) inFlight = null;
    }
  }
  let rosterTimer;
  root.addEventListener?.('vt-roster-changed', () => {
    clearTimeout(rosterTimer);
    rosterTimer = setTimeout(() => refreshVerification(true), 450);
  });
  root.addEventListener?.('vt-session-ended', () => {
    clearTimeout(rosterTimer);
    clearVerification();
  });
  for (const event of ['pz-lobby-ready','vt-owner-ready','online','load'])
    root.addEventListener?.(event, () => refreshVerification(true));
  root.document?.addEventListener('visibilitychange', () => {
    if (!root.document.hidden) refreshVerification(true);
  });
  // Catch expired/logged-out or changed sessions even when no roster event fires.
  if (root.document && typeof root.setInterval === 'function') root.setInterval(() => {
    if (!root.document.hidden) refreshVerification();
  }, 15000);
  function verifiedBadgeHtml(value) {
    const keys = identityKeys(value);
    return keys.length ? `<span data-vt-identity="${keys.join(' ')}">${isPeakZoneVerifiedPhone(value) ? badge : ''}</span>` : '';
  }

  function verifiedNameHtml(value) {
    const rawName = value && typeof value === 'object'
      ? (value.name || value.display_name || value.displayName || value.full_name || 'Thành viên')
      : (value || 'Thành viên');
    return `${esc(rawName)}${verifiedBadgeHtml(value)}`;
  }

  function playerNameHtml(player, matchOrMode = 'both') {
    const mode = matchOrMode === 'both' ? 'both' : matchMode(matchOrMode);
    const name = verifiedNameHtml(player);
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
      .pz-verified-user{display:inline-flex;box-sizing:border-box;width:17px;height:17px;min-width:17px;vertical-align:-3px;margin-left:3px;align-items:center;justify-content:center;background:transparent;color:#fff;flex:0 0 17px}
      .pz-verified-user svg{display:block;width:100%;height:100%;overflow:visible}
      .pz-dupr-option{color:inherit}
      @media(max-width:520px){.pz-dupr-badge{font-size:8px;padding:1px 5px}.pz-dupr-player-name{gap:4px}}
    `;
    root.document.head.appendChild(style);
  }

  const api = Object.freeze({ normalizeMode, matchMode, rating, ratingText, ratingBadgeHtml, isPeakZoneVerifiedPhone, verifiedBadgeHtml, verifiedNameHtml, playerNameHtml, teamNameHtml, installStyles });
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PZDuprDisplay = api;
  root.PZDuprPlayerNameHtml = playerNameHtml;
  root.PZVerifiedPhoneHtml = verifiedNameHtml;
  root.PZVerifiedBadgeHtml = verifiedBadgeHtml;
  root.PZDuprTeamNameHtml = teamNameHtml;
  installStyles();
})(typeof window !== 'undefined' ? window : globalThis);
