/*
 * PEAKZONE DUPR ENGINE
 * Internal PEAKZONE rating model. This is NOT the official DUPR algorithm.
 * Pure calculations only: no Supabase calls, localStorage writes, or DOM access.
 *
 * Browser: window.PeakZoneDuprEngine
 * Node:    require('./assets/js/peakzone-dupr-engine.js')
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PeakZoneDuprEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 'peakzone-dupr-v1.1.2';
  const MIN_RATING = 2.0;
  const MAX_RATING = 8.0;
  const RATING_PRECISION = 3;
  const EXPECTED_SCALE = 0.625;
  const DEFAULT_RATING = 2.5;
  const M_MIN = 0.85;
  const M_MAX = 1.15;
  const K_BANDS = Object.freeze([
    Object.freeze({ min: 0, max: 4, value: 0.06 }),
    Object.freeze({ min: 5, max: 14, value: 0.04 }),
    Object.freeze({ min: 15, max: 29, value: 0.03 }),
    Object.freeze({ min: 30, max: Infinity, value: 0.02 })
  ]);

  class DuprEngineError extends Error {
    constructor(code, message) {
      super(message);
      this.name = 'DuprEngineError';
      this.code = code;
    }
  }

  function fail(code, message) {
    throw new DuprEngineError(code, message);
  }

  function roundTo(value, decimals) {
    const factor = 10 ** decimals;
    return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function isPresent(value) {
    return value !== undefined && value !== null && String(value).trim() !== '';
  }

  function normalizeMode(mode, teamA, teamB) {
    const token = String(mode ?? '').trim().toLowerCase();
    const singlesTokens = new Set(['singles', 'single', 's', 'ms', 'ws', '1v1', 'đơn']);
    const doublesTokens = new Set(['doubles', 'double', 'd', 'od', 'md', 'wd', 'xd', '2v2', 'đôi', 'open']);
    if (singlesTokens.has(token)) return 'singles';
    if (doublesTokens.has(token)) return 'doubles';
    if (token) fail('INVALID_MODE', `Thể thức không hợp lệ: ${mode}`);

    const aSize = Array.isArray(teamA) ? teamA.length : 0;
    const bSize = Array.isArray(teamB) ? teamB.length : 0;
    if (aSize === 1 && bSize === 1) return 'singles';
    if (aSize === 2 && bSize === 2) return 'doubles';
    fail('INVALID_TEAMS', 'Trận phải là đơn 1 người/đội hoặc đôi 2 người/đội.');
  }

  function getPlayerId(player) {
    const candidates = [player?.id, player?.playerId, player?.player_id, player?.profileId, player?.athleteId, player?.key];
    const value = candidates.find(isPresent);
    if (!isPresent(value)) fail('PLAYER_ID_REQUIRED', 'Mỗi vận động viên phải có id ổn định.');
    return String(value).trim();
  }

  function readRating(player, mode) {
    const field = mode === 'singles' ? 'duprSingles' : 'duprDoubles';
    let raw;
    let source;

    if (isPresent(player?.[field])) {
      raw = Number(player[field]);
      source = field;
    } else if (mode === 'doubles' && isPresent(player?.dupr)) {
      // The legacy `dupr` field is the historical doubles value in PEAKZONE.
      // Never use that legacy value as a singles baseline: format ratings stay independent.
      raw = Number(player.dupr);
      source = 'dupr_doubles_compat';
    } else {
      raw = DEFAULT_RATING;
      source = 'default';
    }

    if (!Number.isFinite(raw) || raw < MIN_RATING || raw > MAX_RATING) {
      fail('INVALID_RATING', `Điểm ${field} của vận động viên ${getPlayerId(player)} phải nằm trong khoảng ${MIN_RATING.toFixed(3)}–${MAX_RATING.toFixed(3)}.`);
    }
    return { value: raw, source };
  }

  function readMatchCount(player, mode) {
    const field = mode === 'singles' ? 'duprSinglesMatches' : 'duprDoublesMatches';
    // Do not fall back to playedCount: it can include the other format and would
    // couple singles reliability to doubles (or vice versa).
    const raw = isPresent(player?.[field]) ? Number(player[field]) : 0;
    if (!Number.isInteger(raw) || raw < 0) {
      fail('INVALID_MATCH_COUNT', `${field} của vận động viên ${getPlayerId(player)} phải là số nguyên không âm.`);
    }
    return raw;
  }

  function getScores(input) {
    const scoreA = Number(input?.scoreA ?? input?.score?.a);
    const scoreB = Number(input?.scoreB ?? input?.score?.b);
    if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB) || scoreA < 0 || scoreB < 0) {
      fail('INVALID_SCORE', 'Tỷ số phải gồm hai số nguyên không âm.');
    }
    if (scoreA === scoreB) fail('DRAW_NOT_ALLOWED', 'Trận Pickleball không thể xác nhận với tỷ số hòa.');
    return { scoreA, scoreB };
  }

  function getMatchIdentity(input) {
    const matchId = String(input?.matchId ?? input?.match_id ?? '').trim();
    if (!matchId) fail('MATCH_ID_REQUIRED', 'Mỗi trận phải có match_id duy nhất.');
    const source = String(input?.source ?? '').trim().toLowerCase();
    if (!source) fail('MATCH_SOURCE_REQUIRED', 'Mỗi trận phải ghi nhận nguồn: xé vé, giải đấu hoặc nguồn hợp lệ khác.');
    return { matchId, source };
  }

  function getPlayedAt(input) {
    const raw = input?.playedAt ?? input?.played_at ?? input?.completedAt ?? input?.completed_at ?? new Date().toISOString();
    const date = new Date(raw);
    if (!Number.isFinite(date.getTime())) fail('INVALID_PLAYED_AT', 'Thời điểm trận đấu không hợp lệ.');
    return date.toISOString();
  }

  function calculateExpectedWinProbability(ratingA, ratingB) {
    const a = Number(ratingA);
    const b = Number(ratingB);
    if (!Number.isFinite(a) || !Number.isFinite(b)) fail('INVALID_TEAM_RATING', 'Điểm đội phải là số hợp lệ.');
    return 1 / (1 + (10 ** ((b - a) / EXPECTED_SCALE)));
  }

  function calculateKFactor(matchCount) {
    const count = Number(matchCount);
    if (!Number.isInteger(count) || count < 0) fail('INVALID_MATCH_COUNT', 'Số trận đã tính phải là số nguyên không âm.');
    const band = K_BANDS.find(item => count >= item.min && count <= item.max);
    return band.value;
  }

  /**
   * Margin multiplier (M):
   * M = 0.85 + 0.30 * (|scoreA-scoreB| / max(scoreA,scoreB))
   * Since the winner's score is the denominator, the ratio is in (0,1].
   * Therefore M is always within [0.85, 1.15]. Close games move less; shutouts
   * reach the upper bound. Ties are rejected before this function is called.
   */
  function calculateMarginMultiplier(scoreA, scoreB) {
    const a = Number(scoreA);
    const b = Number(scoreB);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a === b) {
      fail('INVALID_SCORE', 'Không thể tính M nếu tỷ số không hợp lệ hoặc hòa.');
    }
    const winningScore = Math.max(a, b);
    const marginRatio = Math.abs(a - b) / winningScore;
    return roundTo(clamp(0.85 + (0.30 * marginRatio), M_MIN, M_MAX), 6);
  }

  function normalizeTeams(input, mode) {
    if (!Array.isArray(input?.teamA) || !Array.isArray(input?.teamB)) {
      fail('INVALID_TEAMS', 'Phải cung cấp danh sách người chơi của cả đội A và đội B.');
    }
    const required = mode === 'singles' ? 1 : 2;
    if (input.teamA.length !== required || input.teamB.length !== required) {
      fail('INVALID_TEAMS', mode === 'singles' ? 'Trận đơn cần đúng 1 vận động viên mỗi đội.' : 'Trận đôi cần đúng 2 vận động viên mỗi đội.');
    }
    const all = [...input.teamA, ...input.teamB];
    const ids = all.map(getPlayerId);
    if (new Set(ids).size !== ids.length) fail('DUPLICATE_PLAYER', 'Một vận động viên không thể xuất hiện ở hai vị trí trong cùng trận.');
    return { teamA: input.teamA, teamB: input.teamB, ids };
  }

  function teamAverage(players, mode) {
    return players.reduce((sum, player) => sum + readRating(player, mode).value, 0) / players.length;
  }

  function calculateMatch(input) {
    if (!input || typeof input !== 'object') fail('INVALID_INPUT', 'Dữ liệu trận đấu không hợp lệ.');
    const { matchId, source } = getMatchIdentity(input);
    const { scoreA, scoreB } = getScores(input);
    const playedAt = getPlayedAt(input);
    const mode = normalizeMode(input.mode ?? input.matchType ?? input.match_type, input.teamA, input.teamB);
    const { teamA, teamB } = normalizeTeams(input, mode);

    const ratingA = teamAverage(teamA, mode);
    const ratingB = teamAverage(teamB, mode);
    const expectedA = calculateExpectedWinProbability(ratingA, ratingB);
    const expectedB = 1 - expectedA;
    const marginMultiplier = calculateMarginMultiplier(scoreA, scoreB);
    const winner = scoreA > scoreB ? 'A' : 'B';
    const winningScore = Math.max(scoreA, scoreB);
    const losingScore = Math.min(scoreA, scoreB);

    const playerUpdates = [];
    const calculateSide = (team, side, expected, won) => {
      for (const player of team) {
        const id = getPlayerId(player);
        const current = readRating(player, mode);
        const matchCount = readMatchCount(player, mode);
        const k = calculateKFactor(matchCount);
        const actual = won ? 1 : 0;
        const rawDelta = k * (actual - expected) * marginMultiplier;
        const unclamped = current.value + rawDelta;
        const ratingAfter = roundTo(clamp(roundTo(unclamped, RATING_PRECISION), MIN_RATING, MAX_RATING), RATING_PRECISION);
        const delta = roundTo(ratingAfter - current.value, RATING_PRECISION);
        playerUpdates.push({
          playerId: id,
          playerName: String(player?.name ?? player?.display_name ?? ''),
          side,
          result: won ? 'win' : 'loss',
          ratingField: mode === 'singles' ? 'duprSingles' : 'duprDoubles',
          matchesField: mode === 'singles' ? 'duprSinglesMatches' : 'duprDoublesMatches',
          ratingBefore: current.value,
          ratingSource: current.source,
          ratingAfter,
          delta,
          k,
          matchCountBefore: matchCount,
          matchCountAfter: matchCount + 1,
          expectedWinProbability: roundTo(expected, 6)
        });
      }
    };

    calculateSide(teamA, 'A', expectedA, winner === 'A');
    calculateSide(teamB, 'B', expectedB, winner === 'B');

    const event = {
      match_id: matchId,
      source,
      mode,
      algorithm_version: VERSION,
      played_at: playedAt,
      score: { a: scoreA, b: scoreB },
      winner,
      team_rating_a: roundTo(ratingA, 3),
      team_rating_b: roundTo(ratingB, 3),
      expected_win_probability_a: roundTo(expectedA, 6),
      expected_win_probability_b: roundTo(expectedB, 6),
      margin_multiplier: marginMultiplier,
      winning_score: winningScore,
      losing_score: losingScore,
      player_updates: playerUpdates,
      status: 'calculated'
    };

    return {
      mode,
      matchId,
      source,
      winner,
      score: { a: scoreA, b: scoreB },
      teamRatingA: event.team_rating_a,
      teamRatingB: event.team_rating_b,
      expectedWinProbabilityA: event.expected_win_probability_a,
      expectedWinProbabilityB: event.expected_win_probability_b,
      marginMultiplier,
      playerUpdates,
      event
    };
  }

  function applyMatch(players, input, options) {
    if (!Array.isArray(players)) fail('INVALID_PLAYERS', 'Danh sách vận động viên phải là một mảng.');
    const opts = options || {};
    const { matchId } = getMatchIdentity(input);
    const processed = new Set((opts.processedMatchIds || []).map(String));
    if (processed.has(matchId)) fail('DUPLICATE_MATCH', `Trận ${matchId} đã được xử lý.`);

    const playerMap = new Map();
    for (const player of players) {
      const id = getPlayerId(player);
      if (playerMap.has(id)) fail('DUPLICATE_PLAYER_RECORD', `Danh sách có nhiều hồ sơ cùng id ${id}.`);
      playerMap.set(id, player);
      if (Array.isArray(player?.duprHistory) && player.duprHistory.some(item => String(item?.matchId ?? item?.match_id ?? '') === matchId)) {
        fail('DUPLICATE_MATCH', `Trận ${matchId} đã có trong lịch sử DUPR của vận động viên ${id}.`);
      }
    }

    const resolveTeam = (team) => team.map(item => {
      const id = typeof item === 'object' && item !== null ? getPlayerId(item) : String(item);
      const player = playerMap.get(id);
      if (!player) fail('PLAYER_NOT_FOUND', `Không tìm thấy hồ sơ vận động viên ${id}.`);
      return player;
    });
    const resolvedInput = { ...input, teamA: resolveTeam(input.teamA), teamB: resolveTeam(input.teamB) };
    const calculation = calculateMatch(resolvedInput);
    const updated = new Map();

    for (const player of players) updated.set(getPlayerId(player), { ...player });
    for (const change of calculation.playerUpdates) {
      const player = updated.get(change.playerId);
      player[change.ratingField] = change.ratingAfter;
      player[change.matchesField] = change.matchCountAfter;
      const history = Array.isArray(player.duprHistory) ? [...player.duprHistory] : [];
      history.push({
        id: `dupr:${calculation.matchId}:${getPlayerId(player)}`,
        matchId: calculation.matchId,
        source: calculation.source,
        mode: calculation.mode,
        playedAt: calculation.event.played_at,
        result: change.result,
        score: { ...calculation.score },
        ratingBefore: change.ratingBefore,
        ratingAfter: change.ratingAfter,
        delta: change.delta,
        k: change.k,
        expectedWinProbability: change.expectedWinProbability,
        marginMultiplier: calculation.marginMultiplier,
        algorithmVersion: VERSION
      });
      player.duprHistory = history;
    }

    const appliedEvent = { ...calculation.event, status: 'applied' };
    const audit = {
      action: 'apply',
      match_id: calculation.matchId,
      source: calculation.source,
      mode: calculation.mode,
      algorithm_version: VERSION,
      played_at: calculation.event.played_at,
      recorded_at: new Date().toISOString(),
      score: { ...calculation.score },
      player_ids: calculation.playerUpdates.map(item => item.playerId),
      deltas: calculation.playerUpdates.map(item => ({ player_id: item.playerId, delta: item.delta }))
    };

    return { players: players.map(player => updated.get(getPlayerId(player))), calculation, event: appliedEvent, audit };
  }

  /**
   * Rebuild ratings from a trusted baseline. To edit a result, pass the corrected
   * match input with the same matchId and include that id in recalculateMatchIds.
   * To cancel a result, include its id in cancelledMatchIds; the match is omitted
   * from replay and a cancellation audit entry is emitted. Replaying from baseline
   * correctly recalculates all later matches affected by the edit/cancellation.
   * This is a pure in-memory operation, not a database transaction.
   */
  function replayMatches(options) {
    const opts = options || {};
    if (!Array.isArray(opts.basePlayers) || !Array.isArray(opts.matches)) {
      fail('INVALID_REPLAY_INPUT', 'Cần cung cấp basePlayers và matches dạng mảng để tính lại.');
    }
    const cancelled = new Set((opts.cancelledMatchIds || []).map(String));
    const recalculate = new Set((opts.recalculateMatchIds || []).map(String));
    const replayIds = new Set(opts.matches.map(item => String(item?.matchId ?? item?.match_id ?? '')).filter(Boolean));
    // A replay rebuilds history entries for these matches from the supplied baseline.
    // Remove only their prior per-player entries; preserve all unrelated legacy history.
    const historyIdsToRebuild = new Set([...replayIds, ...cancelled]);
    let currentPlayers = opts.basePlayers.map(player => ({
      ...player,
      duprHistory: Array.isArray(player.duprHistory)
        ? player.duprHistory.filter(item => !historyIdsToRebuild.has(String(item?.matchId ?? item?.match_id ?? '')))
        : []
    }));
    const seen = new Set();
    const ordered = [...opts.matches].sort((a, b) => {
      const ta = new Date(getPlayedAt(a)).getTime();
      const tb = new Date(getPlayedAt(b)).getTime();
      return ta - tb || String(a.matchId ?? a.match_id).localeCompare(String(b.matchId ?? b.match_id));
    });
    const events = [];
    const auditLog = [];

    for (const match of ordered) {
      const { matchId } = getMatchIdentity(match);
      if (seen.has(matchId)) fail('DUPLICATE_MATCH', `Danh sách tính lại có match_id trùng: ${matchId}.`);
      seen.add(matchId);
      if (cancelled.has(matchId)) {
        auditLog.push({
          action: 'cancel', match_id: matchId, source: String(match.source),
          algorithm_version: VERSION, recorded_at: new Date().toISOString(),
          reason: 'excluded_from_replay'
        });
        continue;
      }
      const applied = applyMatch(currentPlayers, match);
      currentPlayers = applied.players;
      const event = { ...applied.event, status: 'replayed' };
      events.push(event);
      auditLog.push({
        ...applied.audit,
        action: recalculate.has(matchId) ? 'recalculate' : 'replay',
        recorded_at: new Date().toISOString()
      });
    }

    // Preserve cancellation audit records even when the original match is no longer
    // present in the supplied match set.
    for (const matchId of cancelled) {
      if (!seen.has(matchId)) {
        auditLog.push({
          action: 'cancel', match_id: matchId, source: 'unknown',
          algorithm_version: VERSION, recorded_at: new Date().toISOString(),
          reason: 'excluded_from_replay'
        });
      }
    }

    return { players: currentPlayers, events, auditLog };
  }

  return Object.freeze({
    VERSION,
    MIN_RATING,
    MAX_RATING,
    DEFAULT_RATING,
    EXPECTED_SCALE,
    M_MIN,
    M_MAX,
    K_BANDS,
    DuprEngineError,
    normalizeMode,
    calculateExpectedWinProbability,
    calculateKFactor,
    calculateMarginMultiplier,
    calculateMatch,
    applyMatch,
    replayMatches
  });
});
