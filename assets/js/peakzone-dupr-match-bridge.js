/* PEAKZONE DUPR result bridge v1.0.0
 * Connects confirmed xé vé results to the shared PEAKZONE DUPR Engine.
 * This bridge is pure: it does not write to Supabase or localStorage.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PeakZoneDuprMatchBridge = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function applyMatch(engine, players, match, score, options) {
    if (!engine || typeof engine.applyMatch !== 'function') {
      throw new Error('PEAKZONE DUPR Engine chưa được tải.');
    }
    if (!match || !String(match.id || '').trim()) {
      throw new Error('Trận đấu thiếu match_id duy nhất.');
    }
    if (!score || score.a === undefined || score.b === undefined || score.a === '' || score.b === '') {
      return { status: 'pending_score', mode: null, reason: 'Chưa có tỷ số chính xác; chưa thể tính hệ số M.' };
    }
    const mode = (String(match.matchType || match.match_type || '').toUpperCase() === 'S' ||
      String(match.matchType || match.match_type || '').toUpperCase() === 'MS' ||
      String(match.matchType || match.match_type || '').toUpperCase() === 'WS' ||
      ((match.teamA || []).length === 1 && (match.teamB || []).length === 1)) ? 'singles' : 'doubles';
    const opts = options || {};
    const result = engine.applyMatch(players, {
      matchId: String(match.id),
      source: 'xeve',
      mode,
      teamA: match.teamA || [],
      teamB: match.teamB || [],
      scoreA: Number(score.a),
      scoreB: Number(score.b),
      playedAt: opts.playedAt || new Date().toISOString()
    }, { processedMatchIds: Array.isArray(opts.processedMatchIds) ? opts.processedMatchIds : [] });

    const updatedPlayers = result.players.map(player => {
      const copy = { ...player };
      // Keep the historical `dupr` alias in sync for legacy screens, but only
      // for doubles. Singles never overwrites the legacy/doubles value.
      if (mode === 'doubles' && Number.isFinite(Number(copy.duprDoubles))) copy.dupr = copy.duprDoubles;
      return copy;
    });
    return { ...result, players: updatedPlayers, status: 'applied', mode };
  }

  return Object.freeze({ applyMatch });
});
