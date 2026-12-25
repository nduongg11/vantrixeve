const assert = require('node:assert/strict');
const G = require('../assets/js/21-peakzone-games.js');

// Chess start and core special moves
let chess = G.chess.start();
assert.equal(G.chess.legal(chess).length, 20, 'Chess starting position must have 20 legal moves');
function chessMove(state, from, to, options = {}) {
  const move = G.chess.legal(state).find(m => m.from === from && m.to === to && (!options.promo || m.promo === options.promo));
  assert.ok(move, `Expected legal chess move ${from}->${to}`);
  return { move, state: G.chess.apply(state, move) };
}
let r;
r = chessMove(chess, 52, 36); chess = r.state; // e2-e4
r = chessMove(chess, 8, 16); chess = r.state; // a7-a6
r = chessMove(chess, 36, 28); chess = r.state; // e4-e5
r = chessMove(chess, 11, 27); chess = r.state; // d7-d5
const ep = G.chess.legal(chess).find(m => m.from === 28 && m.to === 19 && m.ep);
assert.ok(ep, 'En-passant capture must be generated');
assert.equal(G.chess.apply(chess, ep).b[27], '', 'En-passant must remove the captured pawn');

let castle = { b: Array(64).fill(''), turn: 'w', castle: 'KQ', ep: -1, half: 0, full: 1 };
castle.b[60] = 'K'; castle.b[63] = 'R'; castle.b[56] = 'R'; castle.b[4] = 'k';
assert.deepEqual(G.chess.legal(castle).filter(m => m.rook).map(m => m.to).sort(), [58, 62], 'Both legal castling moves should exist');
let noRook = { ...castle, b: castle.b.slice() }; noRook.b[63] = '';
assert.equal(G.chess.legal(noRook).some(m => m.to === 62 && m.rook), false, 'Castling requires the rook');
let attackedTransit = { ...castle, b: castle.b.slice() }; attackedTransit.b[5] = 'r';
assert.equal(G.chess.legal(attackedTransit).some(m => m.to === 62 && m.rook), false, 'Castling cannot pass through an attacked square');
let promo = { b: Array(64).fill(''), turn: 'w', castle: '', ep: -1, half: 0, full: 1 };
promo.b[60] = 'K'; promo.b[4] = 'k'; promo.b[8] = 'P';
assert.deepEqual(G.chess.legal(promo).filter(m => m.from === 8 && m.to === 0).map(m => m.promo).sort(), ['b','n','q','r']);
let fifty = { ...G.chess.start(), half: 100 };
assert.equal(G.chess.canClaimDraw({ ...fifty, half: 99 }, {}), false, '50-move claim is not available before 100 halfmoves');
assert.equal(G.chess.canClaimDraw(fifty, {}), true, '50-move draw claim should be available at 100 halfmoves');
assert.equal(G.chess.result({ ...fifty, half: 150 }, {} ).why, 'Hòa tự động theo luật 75 nước');
const repPos = G.chess.start(), repKey = G.chess.positionKey(repPos);
assert.equal(G.chess.canClaimDraw(repPos, { [repKey]: 3 }), true, 'Threefold repetition is claimable');
assert.equal(G.chess.result(repPos, { [repKey]: 3 }), null, 'Threefold repetition is not automatic');
assert.equal(G.chess.result(repPos, { [repKey]: 5 }).why, 'Hòa tự động: lặp vị trí 5 lần');
// Fools' Mate must be checkmate, not merely a king attack.
let fm = G.chess.start();
for (const [from,to] of [[53,45],[12,28],[54,38],[3,39]]) fm = chessMove(fm,from,to).state;
assert.deepEqual(G.chess.result(fm,{}), {winner:'b',why:'Chiếu hết'});
// Stalemate is a draw.
let stale={b:Array(64).fill(''),turn:'w',castle:'',ep:-1,half:0,full:1}; stale.b[56]='K'; stale.b[42]='k'; stale.b[50]='q';
assert.equal(G.chess.legal(stale).length,0); assert.equal(G.chess.inCheck(stale,'w'),false);
assert.equal(G.chess.result(stale,{}).why,'Hết nước đi (hòa)');
// K+2N versus K is not automatically a FIDE dead-position draw.
let twoKnights={b:Array(64).fill(''),turn:'w',castle:'',ep:-1,half:0,full:1};
twoKnights.b[60]='K'; twoKnights.b[4]='k'; twoKnights.b[42]='N'; twoKnights.b[45]='N';
assert.equal(G.chess.insufficient(twoKnights),false);
let oneMinor={b:Array(64).fill(''),turn:'w',castle:'',ep:-1,half:0,full:1}; oneMinor.b[60]='K'; oneMinor.b[4]='k'; oneMinor.b[42]='B';
assert.equal(G.chess.insufficient(oneMinor),true,'King and one bishop vs king is dead position');

// Xiangqi: start, horse-leg, elephant-eye, cannon screen, facing generals and repetition
const xiangqi = G.xiangqi.start();
assert.equal(G.xiangqi.legal(xiangqi).length, 44, 'Xiangqi initial position must have 44 legal moves');
function xState() { const b = Array(90).fill(''); b[4] = 'k'; b[85] = 'K'; return { b, turn: 'w' }; }
let x = xState(); x.b[82] = 'H'; x.b[73] = 'P';
assert.equal(G.xiangqi.legal(x).some(m => m.from === 82 && m.to === 64), false, 'Horse leg must block the horse');
x = xState(); x.b[83] = 'E'; x.b[74] = 'P';
assert.equal(G.xiangqi.legal(x).some(m => m.from === 83 && m.to === 65), false, 'Elephant eye must block the elephant');
x = xState(); x.b[45] = 'C'; x.b[27] = 'P'; x.b[0] = 'r';
assert.equal(G.xiangqi.pseudo(x).some(m => m.from === 45 && m.to === 0), true, 'Cannon should capture over exactly one screen');
x = { b: Array(90).fill(''), turn: 'w' }; x.b[4] = 'k'; x.b[85] = 'K';
assert.equal(G.xiangqi.inCheck(x, 'w'), true, 'Generals facing on an open file must be check');
const xkey = G.xiangqi.positionKey(xiangqi);
const repeated = G.xiangqi.result(xiangqi, {}, { positionHistory: [xkey, 'a', xkey, 'b', xkey], moveHistory: [
  { side: 'w', gaveCheck: false }, { side: 'b', gaveCheck: false },
  { side: 'w', gaveCheck: false }, { side: 'b', gaveCheck: false },
  { side: 'w', gaveCheck: false }, { side: 'b', gaveCheck: false },
  { side: 'w', gaveCheck: false }, { side: 'b', gaveCheck: false }
] });
assert.ok(repeated && /Hòa do lặp lại vị trí/.test(repeated.why), 'Non-check repetition should be a draw');
const perpetualCheck = G.xiangqi.result(xiangqi, {}, { positionHistory: [xkey,'a',xkey,'b',xkey], moveHistory: [
  {side:'w',gaveCheck:false},{side:'b',gaveCheck:false},
  {side:'w',gaveCheck:true},{side:'b',gaveCheck:false},
  {side:'w',gaveCheck:true},{side:'b',gaveCheck:false},
  {side:'w',gaveCheck:true},{side:'b',gaveCheck:false}
] });
assert.deepEqual(perpetualCheck,{winner:'b',why:'Thua do lặp chiếu liên tục'},'The side that keeps checking through repetition loses');
console.log('PASS: chess and xiangqi board rules smoke tests');
