/* PeakZone public chess rooms: Supabase-backed room list, seats, approvals, persisted moves and room-scoped WebRTC audio. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const G = window.PZGames;
  const GLYPH = {
    chess: {K:'♚',Q:'♛',R:'♜',B:'♝',N:'♞',P:'♟\uFE0E',k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟\uFE0E'},
    xiangqi: {K:'帥',A:'仕',E:'相',H:'傌',R:'俥',C:'炮',P:'兵',k:'將',a:'士',e:'象',h:'馬',r:'車',c:'砲',p:'卒'}
  };
  const LABEL = {chess:'Cờ vua',xiangqi:'Cờ tướng',samloc:'Sâm lốc',phom:'Phỏm'};
  const CARD_GAMES = new Set(['samloc','phom']);
  const SEAT_LABEL = {white:'Trắng/Đỏ',black:'Đen',p1:'Người chơi 1',p2:'Người chơi 2',p3:'Người chơi 3',p4:'Người chơi 4'};
  let host = null, rooms = [], activeRoomId = '', selectedSquare = -1, selectedRevision = -1, selectedCards = new Set(), preferredGameType = '';
  let stateChannel = null, stateCourt = '', loading = false, refreshTimer = null, lastError = '';
  let voiceChannel = null, voiceRoomId = '', voiceStream = null, micOn = false;
  let peers = new Map(), turnCredentials = null, turnExpiresAt = 0;
  const sb = () => (typeof sbClient !== 'undefined' ? sbClient : null);
  const auth = () => window.PZLobbyBoardAuth?.() || null;
  const actorId = () => String(auth()?.memberId || '');
  const actorToken = () => String(auth()?.token || '');
  const call = async (fn,args) => {
    if (!sb()) throw new Error('Chưa kết nối Supabase.');
    // Bắt đầu ván và đi quân phải qua server kiểm tra luật.
    const move = fn==='pz_board_submit_move' && !args.p_move?.action;
    const cardMove = fn==='pz_board_submit_move' && !!args.p_move?.action;
    const {data,error} = move || cardMove || fn==='pz_board_start_game'
      ? await sb().functions.invoke('pz-board-move',{body:{action:move?'move':cardMove?'card':'start',p_token:args.p_token,p_room_id:args.p_room_id,
          ...(move?{p_expected_revision:args.p_expected_revision,from:args.p_move.from,to:args.p_move.to,promo:args.p_move.promo}:{}),
          ...(cardMove?{p_expected_revision:args.p_expected_revision,p_action:args.p_move.action}: {})}})
      : await sb().rpc(fn,args);
    if(error)throw error;
    // The channel contains only a refresh signal; room contents are always re-read
    // through token-validated RPCs, never exposed in an unauthenticated broadcast.
    const mutating = ['pz_board_create_room','pz_board_join_room','pz_board_leave_room','pz_board_request_seat',
      'pz_board_review_request','pz_board_start_game','pz_board_submit_move','pz_board_claim_draw',
      'pz_board_resign','pz_board_set_mic','pz_board_delete_room'];
    if (stateChannel && mutating.includes(fn)) {
      stateChannel.send({type:'broadcast',event:'refresh',payload:{at:Date.now()}}).catch(()=>{});
    }
    return data;
  };
  const notify = (msg,type='info') => { try { toast(msg,type); } catch (_) { console.log('[PeakZone board]',msg); } };
  const clone = obj => JSON.parse(JSON.stringify(obj));
  const pieceSide = p => G.chess.side(p);
  if (!document.getElementById('pzb-public-board-style')) {
    const style=document.createElement('style'); style.id='pzb-public-board-style';
    style.textContent=`
      .pzb{display:grid;gap:14px;color:var(--pz-text,#e5edf6);font:inherit}
      .pzb button,.pzb input,.pzb select{font:inherit}
      .pzb button{cursor:pointer;border:0;border-radius:10px;padding:10px 13px;font-weight:700}
      .pzb button:disabled{cursor:not-allowed;opacity:.48}
      .pzb-head,.pzb-room-toolbar,.pzb-room-top,.pzb-list-title,.pzb-board-head,.pzb-player-strip{display:flex;align-items:center;justify-content:space-between;gap:10px}
      .pzb-head{padding:16px;border:1px solid #34465c;border-radius:16px;background:linear-gradient(120deg,#142337,#1b3048)}
      .pzb-head h2,.pzb-room-detail-head h2{margin:4px 0;font-size:1.35rem;font-weight:850}
      .pzb-head p,.pzb-room-detail-head p,.pzb small{opacity:.78;font-size:.88rem}
      .pzb-kicker{font-size:.7rem;letter-spacing:.13em;color:#86c6ff;font-weight:800}
      .pzb-soft{background:#334155;color:#f8fafc}.pzb-primary{background:#0d9488;color:white}.pzb-danger,.pzb-reject{background:#b91c1c;color:white}
      .pzb-create,.pzb-panel,.pzb-room-card{background:#18283b;border:1px solid #34465c;border-radius:15px;padding:15px;min-width:0}
      .pzb-create-title,.pzb-list-title{font-weight:850;margin-bottom:12px}
      .pzb-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:12px 0}
      .pzb-phom-melds{display:grid;gap:8px;padding:12px;border:1px solid #41678d;background:#0c2947;border-radius:12px;color:#e8f5ff}.pzb-phom-melds .group{display:flex;gap:5px;align-items:center;flex-wrap:wrap}.pzb-phom-melds .group-label{min-width:100px;font-size:12px;font-weight:800;color:#a9d6fa}
      .pzb-form-grid label,.pzb-request label{display:grid;gap:6px;font-size:.86rem;font-weight:700}
      .pzb input,.pzb select{width:100%;min-width:0;background:#0d1b2b;border:1px solid #52647a;color:#fff;padding:10px;border-radius:9px}
      .pzb-room-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
      .pzb-room-card h3{font-size:1.1rem;font-weight:850;margin:12px 0 5px}.pzb-room-card-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.pzb-room-card-actions button{flex:1;min-width:130px}
      .pzb-game-chip{font-size:.73rem;font-weight:900;letter-spacing:.05em;color:#a5d8ff}
      .pzb-status,.pzb-seat-pill{font-size:.78rem;border-radius:999px;background:#263e57;padding:6px 10px}
      .pzb-room-code,.pzb-counts,.pzb-small-list,.pzb-note{font-size:.84rem;color:#c6d3e1;margin:8px 0}
      .pzb-counts{display:flex;gap:14px;flex-wrap:wrap}.pzb-small-list{display:flex;gap:12px;flex-wrap:wrap;min-height:24px}
      .pzb-empty{padding:20px;text-align:center;color:#b8c5d5;background:#172538;border:1px dashed #52647a;border-radius:12px}
      .pzb-room-toolbar{margin-bottom:8px}.pzb-room-detail-head{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 2px}
      .pzb-main-grid{display:grid;grid-template-columns:minmax(240px,.8fr) minmax(300px,1.2fr);gap:12px;align-items:start}
      .pzb-panel h3{font-size:1rem;font-weight:850;margin:0 0 12px}.pzb-members{display:grid;gap:8px}
      .pzb-member{display:grid;grid-template-columns:1fr auto;gap:3px 8px;padding:9px;border-radius:10px;background:#20344b;font-size:.84rem}
      .pzb-member-role{color:#9cc9ed}.pzb-mic-state{grid-column:1/-1;font-size:.78rem;color:#b9cbdc}
      .pzb-request,.pzb-mic-controls{display:grid;gap:9px;margin-top:13px;padding:11px;background:#102236;border-radius:11px}
      .pzb-request-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 0;border-top:1px solid #34465c}
      .pzb-request-row small{display:block}.pzb-approve{background:#047857;color:#fff}.pzb-subtitle{margin:14px 0 6px}
      .pzb-board-panel{overflow:hidden}.pzb-board-head{margin-bottom:12px}.pzb-board-wrap{max-width:680px;margin:auto}
      .pzb-player-strip{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;font-size:.82rem;padding:8px 4px;color:#d8e7f5}
      .pzb-player-card{min-width:0;display:flex;align-items:center;gap:9px;padding:9px 11px;border:1px solid #3b4c43;border-radius:11px;background:linear-gradient(135deg,#1c2c2b,#243b31);color:#f7f8ef}
      .pzb-player-card.active{border-color:#c5f477;box-shadow:inset 0 0 0 1px #c5f477,0 3px 12px #0004;background:linear-gradient(135deg,#243d2b,#31503a)}
      .pzb-player-badge{width:32px;height:32px;flex:0 0 32px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(145deg,#fff8df,#d8c99e);color:#1e293b;font-size:19px;font-weight:900;box-shadow:0 2px 4px #0006}
      .pzb-player-card.black .pzb-player-badge{background:linear-gradient(145deg,#69716f,#202829);color:#fff;border:1px solid #99a49e}
      .pzb-player-meta{min-width:0;display:grid;gap:2px}.pzb-player-meta b{font-size:.82rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pzb-player-meta small{font-size:.67rem;color:#c1d0c3;letter-spacing:.04em}
      .pzb-chess-wrap{box-sizing:border-box;background:#e8eee9;border:1px solid #c8d5cd;border-radius:14px;padding:clamp(5px,1.3vw,9px);width:100%;max-width:680px;margin:0 auto;box-shadow:0 8px 20px #071b1526}
      .pzb-board-wrap,.pzb-chess-wrap,.pzb-board-panel{min-width:0;width:100%}
      /* Fresh chessboard palette: cream + muted teal, clear contrasting pieces; app layout stays unchanged. */
      .pzb-board{display:grid;gap:0;width:100%;max-width:660px;margin:0 auto;box-sizing:border-box;background:#789f93;border:7px solid #55796f;border-radius:9px;overflow:hidden;aspect-ratio:1;box-shadow:0 7px 18px #17382f30,inset 0 0 0 2px #f5f0df;container-type:inline-size}
      .pzb-square{position:relative;display:grid;place-items:center;box-sizing:border-box;border-radius:0!important;padding:0!important;margin:0!important;min-width:0;min-height:0;aspect-ratio:1;background-color:#f3ecd9!important;color:#17202a;font-size:clamp(24px,6vw,54px);line-height:1;overflow:hidden;appearance:none;-webkit-appearance:none}
      .pzb-square.dark{background-color:#78a397!important}.pzb-square.selected{outline:4px solid #f4c542;outline-offset:-4px}.pzb-square.target{box-shadow:inset 0 0 0 4px #16845e}
      .pzb-square i{position:relative;z-index:1;display:block;width:100%;text-align:center;font-family:"DejaVu Sans","Segoe UI Symbol","Noto Sans Symbols 2",serif;font-size:clamp(27px,12.7cqw,84px);font-style:normal;font-weight:900;line-height:1;filter:drop-shadow(0 1.5px 1px #0004);-webkit-text-stroke:.8px #273330;transform:translateY(0);user-select:none;-webkit-user-select:none}
      .pzb-square i.b{color:#202a29;text-shadow:0 1px 0 #eef0e5,0 0 1px #101817}
      .pzb-square i.w{color:#fff;-webkit-text-stroke:1.8px #35483f;text-shadow:0 1px 0 #fff,0 2px 1px #34483f99,0 3px 3px #14251e66;filter:drop-shadow(0 2px 1.5px #263b3280)}
      .pzb-coordinate{position:absolute;z-index:2;pointer-events:none;font:700 clamp(8px,1.35vw,12px)/1 Georgia,serif;opacity:.85}
      .pzb-coordinate.rank{left:4px;top:3px}.pzb-coordinate.file{right:4px;bottom:3px}
      .pzb-square:not(.dark) .pzb-coordinate{color:#587b6e}.pzb-square.dark .pzb-coordinate{color:#f7f3e6}
      /* Xiangqi: every piece has a square hit-area and a genuinely circular, centered wooden disc. */
      .pzb-xq-board{position:relative;isolation:isolate;box-sizing:border-box;width:min(100%,620px);max-width:620px;aspect-ratio:8/9;margin:10px auto;padding:0;background:repeating-linear-gradient(2deg,#0000 0 13px,#5d301b12 14px 16px,#fff2 17px 18px),repeating-linear-gradient(91deg,#0000 0 37px,#6a371b0d 38px 40px),linear-gradient(135deg,#e1bd87 0%,#d3a46e 22%,#c9945a 48%,#e4bf8a 73%,#b77e49 100%);border:9px solid #684126;border-radius:17px;box-shadow:0 9px 24px #0008,inset 0 0 0 2px #f0d09d,inset 0 0 0 6px #80502f,inset 0 0 24px #3c1f1445;overflow:hidden;touch-action:manipulation;container-type:inline-size}
      .pzb-xq-board:before{content:"";position:absolute;inset:5px;border:1px solid #f5c58b90;border-radius:8px;pointer-events:none;z-index:1}
      .pzb-xq-lines{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0}
      .pzb-xq-point{position:absolute;transform:translate(-50%,-50%);display:grid!important;place-items:center!important;box-sizing:border-box!important;width:11.2%!important;height:auto!important;min-width:0!important;min-height:0!important;aspect-ratio:1/1!important;padding:0!important;margin:0!important;border:0!important;border-radius:50%!important;background:transparent!important;appearance:none!important;-webkit-appearance:none!important;line-height:1!important;z-index:2}
      .pzb-xq-point>i{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);box-sizing:border-box;display:grid;place-items:center;width:84%;height:84%;min-width:0;min-height:0;aspect-ratio:1/1;border-radius:50%;overflow:hidden;border:2px solid #684020;background:radial-gradient(circle at 30% 22%,#fff8e9 0%,#f0d09b 42%,#cc995f 78%,#89552f 100%);box-shadow:0 4px 5px #3b241a85,inset 0 0 0 2px #fff8,inset 0 -3px 4px #61391980,0 0 0 1px #e9c18e;font-family:"Microsoft YaHei","Noto Sans CJK SC","PingFang SC",sans-serif;font-style:normal;font-weight:950;font-size:clamp(14px,5.6cqw,34px);line-height:1;letter-spacing:-.04em;white-space:nowrap;-webkit-text-stroke:.35px currentColor;}
      .pzb-xq-point i.w{color:#a31325;text-shadow:0 1px 0 #fff,0 0 1px #fff}.pzb-xq-point i.b{color:#252322;text-shadow:0 1px 0 #fff,0 0 1px #fff}
      .pzb-xq-point.selected i{box-shadow:0 0 0 4px #facc15,0 2px 3px #60381755}
      .pzb-xq-point.target i{box-shadow:0 0 0 4px #16a34a,0 2px 3px #60381755}
      .pzb-xq-point:disabled{opacity:1;cursor:default}
      .pzb-board-status{text-align:center;padding:10px;font-weight:800}.pzb-game-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}.pzb-game-actions button{background:#334c67;color:white}
      .pzb-hint{display:block;margin-top:10px}.pzb-move-list{font-size:.83rem;margin-top:12px;padding:10px;background:#102236;border-radius:10px}.pzb-move-list div{margin-top:5px;line-height:1.7;overflow-wrap:anywhere}
      .pzb-resign{display:block;margin:12px auto 0}.pzb-audio-tiles audio{width:100%;height:28px}
      @media(max-width:760px){.pzb-form-grid,.pzb-main-grid{grid-template-columns:minmax(0,1fr)}.pzb-head,.pzb-room-detail-head{align-items:flex-start;flex-direction:column}.pzb-board-panel,.pzb-board-wrap,.pzb-chess-wrap{width:100%;max-width:100%;min-width:0}.pzb-chess-wrap{padding:6px;border-radius:10px}.pzb-board{width:100%;max-width:100%;border-width:5px}.pzb-xq-board{width:100%;max-width:620px;border-width:clamp(5px,1.4vw,9px)}.pzb-board-head{align-items:flex-start;flex-direction:column}}
      @media(max-width:420px){.pzb-player-strip{gap:6px;padding:7px 0}.pzb-player-card{gap:6px;padding:7px 6px}.pzb-player-badge{width:27px;height:27px;flex-basis:27px;font-size:16px}.pzb-player-meta b{font-size:.78rem}.pzb-player-meta small{font-size:.62rem}.pzb-square i{font-size:clamp(25px,12.7cqw,58px)}.pzb-xq-point>i{font-size:clamp(14px,5.7cqw,23px)}}
      /* Focused chess room: show only the room, board and essential controls. */
      #pzl.pzl-public-boardroom-focus>header,#pzl.pzl-public-boardroom-focus>#pzlLobbyStatus,#pzl.pzl-public-boardroom-focus>nav{display:none!important}
      #pzl.pzl-public-boardroom-focus>main{max-width:none!important;min-height:0;padding:0!important;overflow:auto}
      #pzl.pzl-public-boardroom-focus #pzlPane-boardrooms{min-height:100%;padding:0!important}
      #pzl.pzl-public-boardroom-focus #pzlPublicBoards{min-height:100%;padding:0!important}
      #pzl.pzl-public-boardroom-focus #pzlPublicBoards>[data-board-back]{display:none!important}
      #pzl.pzl-public-boardroom-focus #pzlPublicBoardsMount{width:100%;max-width:none;min-height:100%;padding:0!important}
      #pzl.pzl-public-boardroom-focus .pzb-head{display:none!important}
      .pzb-room-focus{box-sizing:border-box;min-height:100dvh;width:100%;padding:clamp(8px,2vw,18px);background:radial-gradient(circle at 50% 0,#e6f4ef 0,#f4f7f5 45%,#e9eff0 100%);color:#152b2d;display:flex;flex-direction:column;gap:clamp(8px,1.4vh,14px)}
      .pzb-focus-topbar{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;width:100%;max-width:900px;margin:0 auto}
      .pzb-focus-back{background:#fff!important;color:#234a45!important;border:1px solid #cddfd8!important;border-radius:12px!important;padding:9px 12px!important;min-height:40px;white-space:nowrap}
      .pzb-focus-brand{display:flex;align-items:center;gap:8px;min-width:0;justify-self:center}
      .pzb-focus-brand img{width:38px;height:38px;object-fit:contain;flex:0 0 38px}
      .pzb-focus-brand span{display:grid;gap:1px}.pzb-focus-brand b{font-size:14px;color:#153c36;line-height:1}.pzb-focus-brand small{font-size:9px;font-weight:900;letter-spacing:.08em;color:#518074;white-space:nowrap}
      .pzb-focus-room-meta{display:grid;text-align:right;gap:2px}.pzb-focus-room-meta b{font-size:11px;letter-spacing:.06em;color:#25554d}.pzb-focus-room-meta small{font-size:11px;color:#637b76;font-weight:800}
      .pzb-focus-status{display:flex;align-items:center;justify-content:center;gap:9px;flex-wrap:wrap;width:100%;max-width:900px;margin:0 auto;padding:8px 11px;border:1px solid #cfe2da;border-radius:13px;background:#fff;color:#28564d;box-shadow:0 3px 12px #24463b0a}
      .pzb-focus-status>b{font-size:13px}.pzb-focus-status-dot{width:8px;height:8px;border-radius:50%;background:#18a77e;box-shadow:0 0 0 4px #18a77e20}
      .pzb-focus-seat{font-size:11px;color:#637b76;font-weight:700}.pzb-focus-start{padding:8px 13px!important;min-height:36px!important}
      .pzb-room-focus .pzb-board-wrap{width:100%;max-width:720px;margin:0 auto;display:grid;gap:8px}
      .pzb-room-focus .pzb-player-strip{padding:2px 0;gap:8px}
      .pzb-room-focus .pzb-player-card{min-height:46px;padding:6px 10px;border-radius:12px}
      .pzb-room-focus .pzb-player-card.white{background:linear-gradient(135deg,#fff,#eef4f1);border-color:#d1ded9;color:#20352f}
      .pzb-room-focus .pzb-player-card.white .pzb-player-meta small{color:#557269}
      .pzb-room-focus .pzb-player-card.black{background:linear-gradient(135deg,#263238,#101a20);border-color:#40545a;color:#fff}
      .pzb-room-focus .pzb-player-card.black .pzb-player-meta small{color:#d5e0e0}
      .pzb-room-focus .pzb-player-card.active{outline:2px solid #16a77c;outline-offset:1px}
      .pzb-room-focus .pzb-chess-wrap{max-width:min(100%,min(72vh,680px));padding:5px;background:#f8fbf9;border:1px solid #cadbd4;border-radius:12px;box-shadow:0 10px 26px #1a3c3222}
      .pzb-room-focus .pzb-board{max-width:100%;border:6px solid #4f7166;border-radius:5px}
      .pzb-room-focus .pzb-square i.w{color:#fff!important;opacity:1!important;-webkit-text-stroke:1.45px #203a32;text-shadow:0 1px 0 #fff,0 2px 1px #152c258c,0 3px 4px #10251f80;filter:drop-shadow(0 2px 2px #17372d99)}
      .pzb-room-focus .pzb-square i.b{color:#131b1b!important;opacity:1!important;-webkit-text-stroke:.5px #f2f5ed;text-shadow:0 1px 0 #fff8;filter:drop-shadow(0 2px 1px #0009)}
      .pzb-room-focus .pzb-square i.pawn{font-size:clamp(22px,10.1cqw,67px)!important;transform:scale(.84)}
      .pzb-room-focus .pzb-xq-board{width:min(100%,min(74vh,620px));max-width:620px;margin:0 auto;border-width:8px;border-radius:12px;box-shadow:0 10px 25px #3b241a55,inset 0 0 0 2px #f4d49f}
      .pzb-room-focus .pzb-xq-point>i{opacity:1!important;background:radial-gradient(circle at 25% 18%,#fffdf7 0%,#f6e8ca 48%,#dcb77f 100%)!important;border:2.5px solid #4b2d1b!important;box-shadow:0 5px 8px #2f1b13a8,inset 0 0 0 2px #fff9,inset 0 -3px 4px #61391999!important;filter:contrast(1.12) saturate(1.08)}
      .pzb-room-focus .pzb-xq-point>i.w{color:#9d1024!important;-webkit-text-stroke:.55px #790b1b;text-shadow:0 1px 0 #fff,0 0 2px #fff}
      .pzb-room-focus .pzb-xq-point>i.b{color:#191817!important;-webkit-text-stroke:.55px #000;text-shadow:0 1px 0 #fff,0 0 2px #fff}
      .pzb-room-focus .pzb-xq-point>i.pawn{font-size:clamp(12px,4.3cqw,27px)!important}
      .pzb-room-focus .pzb-board-status{padding:7px 10px;border-radius:11px;background:#fff;border:1px solid #d5e5df;color:#24574e;font-size:13px}
      .pzb-room-focus .pzb-game-actions{margin:0}.pzb-room-focus .pzb-game-actions button{background:#28584d;color:#fff}
      .pzb-room-focus .pzb-resign{margin:0 auto;padding:8px 15px!important;min-height:36px!important}
      .pzb-room-focus .pzb-move-details,.pzb-room-focus .pzb-room-tools{width:100%;max-width:720px;margin:0 auto;border:1px solid #d4e1dc;border-radius:11px;background:#ffffffd9;color:#35564f;font-size:12px}
      .pzb-room-focus .pzb-move-details summary,.pzb-room-focus .pzb-room-tools summary{cursor:pointer;padding:9px 12px;font-weight:800;list-style:none}
      .pzb-room-focus .pzb-move-details summary::-webkit-details-marker,.pzb-room-focus .pzb-room-tools summary::-webkit-details-marker{display:none}
      .pzb-room-focus .pzb-move-list{margin:0;padding:8px 12px;background:#f7faf8;color:#35564f;border-radius:0 0 10px 10px}
      .pzb-room-focus .pzb-room-tools-body{display:grid;gap:10px;padding:0 12px 12px;max-height:42vh;overflow:auto}
      .pzb-room-focus .pzb-member{background:#eff5f2;color:#24433b}.pzb-room-focus .pzb-member-role,.pzb-room-focus .pzb-mic-state{color:#59756d}
      .pzb-room-focus .pzb-request,.pzb-room-focus .pzb-mic-controls{background:#f1f7f4;color:#24433b}.pzb-room-focus .pzb-mic-controls small{color:#617a72}
      .pzb-room-focus .pzb-waiting-board{width:100%;max-width:620px;min-height:42vh;margin:0 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;border:1px dashed #bed6cc;border-radius:18px;background:#ffffffb8;color:#43665b;text-align:center}
      .pzb-room-focus .pzb-waiting-board img{width:76px;height:76px;object-fit:contain}.pzb-room-focus .pzb-waiting-board b{font-size:18px;color:#244b41}.pzb-room-focus .pzb-waiting-board span{font-size:13px}
      @media(max-width:640px){
        #pzl.pzl-public-boardroom-focus>main{padding:0!important}
        .pzb-room-focus{min-height:100dvh;padding:calc(7px + env(safe-area-inset-top,0px)) 8px calc(10px + env(safe-area-inset-bottom,0px));gap:8px}
        .pzb-focus-topbar{grid-template-columns:auto 1fr auto;gap:6px}.pzb-focus-back{padding:7px 9px!important;font-size:11px;min-height:35px}
        .pzb-focus-brand img{width:32px;height:32px;flex-basis:32px}.pzb-focus-brand b{font-size:12px}.pzb-focus-brand small{font-size:8px}
        .pzb-focus-room-meta b{font-size:9px}.pzb-focus-room-meta small{font-size:10px}
        .pzb-focus-status{padding:7px 8px;gap:6px}.pzb-focus-status>b{font-size:11px}.pzb-focus-seat{font-size:10px}.pzb-focus-start{padding:6px 9px!important;font-size:11px}
        .pzb-room-focus .pzb-player-card{padding:5px 6px;gap:5px;min-height:42px}.pzb-room-focus .pzb-player-badge{width:25px;height:25px;flex-basis:25px;font-size:15px}
        .pzb-room-focus .pzb-player-meta b{font-size:11px}.pzb-room-focus .pzb-player-meta small{font-size:8px}
        .pzb-room-focus .pzb-chess-wrap{padding:3px;border-radius:8px}.pzb-room-focus .pzb-board{border-width:3px}
        .pzb-room-focus .pzb-xq-board{width:min(100%,min(66vh,620px));border-width:5px}
        .pzb-room-focus .pzb-xq-point>i{border-width:2px!important;font-size:clamp(13px,5.1cqw,28px)!important}
        .pzb-room-focus .pzb-xq-point>i.pawn{font-size:clamp(11px,4cqw,22px)!important}
        .pzb-room-focus .pzb-board-status{font-size:11px;padding:6px}
        .pzb-room-focus .pzb-room-tools-body{max-height:34vh}
      }
      .pzb-room-focus{background:radial-gradient(circle at 50% -10%,#123e72 0,#061b36 43%,#031126 100%);color:#f1f7ff}
      .pzb-focus-back{background:#12345c!important;color:#eef6ff!important;border:1px solid #2b659c!important}
      .pzb-focus-brand b,.pzb-focus-room-meta b{color:#eaf4ff}.pzb-focus-brand small,.pzb-focus-room-meta small{color:#91c9f8}
      .pzb-focus-status{background:#0e2c4d;border:1px solid #28608d;color:#e8f6ff;box-shadow:0 4px 16px #0005}
      .pzb-room-focus .pzb-board-status{background:#0d2d50;border:1px solid #235b8d;color:#dff2ff}
      .pzb-room-focus .pzb-move-details,.pzb-room-focus .pzb-room-tools{background:#102a47;border-color:#2b4e70;color:#e4f1ff}
      .pzb-room-focus .pzb-move-list{background:#091e37;color:#dcecff}
      .pzb-room-focus .pzb-member{background:#173652;color:#f0f7ff}.pzb-room-focus .pzb-member-role,.pzb-room-focus .pzb-mic-state{color:#a9d1f2}
      .pzb-room-focus .pzb-request,.pzb-room-focus .pzb-mic-controls{background:#0c2947;color:#f0f7ff}.pzb-room-focus .pzb-mic-controls small{color:#a5c9e8}
      .pzb-room-focus .pzb-waiting-board{border:1px solid #285b87;background:linear-gradient(145deg,#0d2d4f,#142b48);color:#d7eaff;box-shadow:0 12px 35px #0004}
      .pzb-room-focus .pzb-waiting-board b{color:#fff}.pzb-room-focus .pzb-waiting-board span{color:#b7d7f4}
      .pzb-room-focus .pzb-focus-start,.pzb-primary,.pzb-card-action.gold{background:linear-gradient(135deg,#ffda42,#f59e0b)!important;color:#172b43!important;box-shadow:0 5px 14px #f59e0b30}
      .pzb-card-game-wrap{width:100%;max-width:850px;margin:0 auto;display:grid;gap:12px}
      .pzb-card-player-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}
      .pzb-card-player{min-width:0;display:flex;align-items:center;gap:7px;padding:8px;border-radius:12px;border:1px solid #254c72;background:#0e2b4a;color:#eff7ff}
      .pzb-card-player.active{border-color:#ffc940;box-shadow:0 0 0 1px #ffc94080,inset 0 0 16px #ffcb3830}
      .pzb-card-avatar{width:28px;height:28px;flex:0 0 28px;border-radius:50%;display:grid;place-items:center;background:#dcecff;color:#17334f;font-weight:900}
      .pzb-card-player span:last-child{min-width:0;display:grid;gap:2px}.pzb-card-player b{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pzb-card-player small{font-size:9px;color:#a8cceb}
      .pzb-card-table{min-height:155px;border:8px solid #b77c39;border-radius:34%/26%;background:radial-gradient(ellipse at center,#14528a,#092b50 72%);display:flex;align-items:center;justify-content:center;gap:24px;padding:18px;box-shadow:inset 0 0 0 2px #ffd38a,0 12px 24px #0006}
      .pzb-card-pile{min-width:88px;min-height:106px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;color:#d9ecff;font-size:11px}
      .pzb-card-pile>small{font-weight:900;letter-spacing:.1em;color:#aad9ff}.pzb-card-pile>b:not(.pzb-playing-card){font-size:28px;color:#fff}.pzb-card-pile>span{font-size:10px;color:#abd1f2}
      .pzb-last-play{display:flex;justify-content:center;flex-wrap:wrap;gap:4px;max-width:100%}
      .pzb-playing-card{min-width:42px;height:62px;padding:5px 4px!important;border:1px solid #d8e1ed!important;border-radius:8px!important;background:linear-gradient(155deg,#fff,#e9eef5)!important;color:#182b40!important;font-size:18px!important;font-weight:900;box-shadow:0 4px 8px #0005;transition:transform .12s ease,border-color .12s ease;touch-action:manipulation}
      .pzb-playing-card:nth-child(4n+3),.pzb-playing-card:nth-child(4n+4){color:#c52235!important}.pzb-playing-card.picked{transform:translateY(-10px);border:2px solid #ffca35!important;box-shadow:0 0 0 2px #ffca3580,0 6px 12px #0006}
      .pzb-playing-card:disabled{opacity:1;filter:saturate(.85)}.pzb-playing-card.static{display:inline-grid;place-items:center;min-width:34px;height:48px;font-size:15px!important}
      .pzb-card-hand{padding:12px;border:1px solid #285981;border-radius:16px;background:linear-gradient(145deg,#0d2a49,#122f4f)}
      .pzb-card-hand-title{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;color:#e9f5ff}.pzb-card-hand-title b{font-size:12px;letter-spacing:.1em}.pzb-card-hand-title small{font-size:11px;color:#aad5f6}
      .pzb-card-hand-list{display:flex;align-items:flex-end;justify-content:center;gap:clamp(1px,.7vw,7px);flex-wrap:wrap;min-height:72px}
      .pzb-card-actions{display:flex;justify-content:center;gap:8px;flex-wrap:wrap}.pzb-card-action{min-width:115px;background:#1763a0!important;color:#fff!important}.pzb-card-action.blue{background:linear-gradient(135deg,#1689db,#075b9e)!important;color:#fff!important}.pzb-card-action:disabled{opacity:.4!important}
      .pzb-card-score{display:grid;gap:6px;padding:12px;border-radius:12px;background:#0d2b49;border:1px solid #315e85;color:#e7f4ff}.pzb-card-score span{font-size:12px;color:#bad7ef}
      @media(max-width:640px){.pzb-card-player-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.pzb-card-player{padding:6px}.pzb-card-player b{font-size:11px}.pzb-card-table{min-height:122px;border-width:5px;gap:10px;padding:8px}.pzb-card-pile{min-width:70px;min-height:90px}.pzb-playing-card{min-width:34px;height:53px;font-size:15px!important;padding:4px 2px!important}.pzb-playing-card.static{min-width:29px;height:42px;font-size:13px!important}.pzb-card-hand{padding:9px}.pzb-card-actions button{flex:1;min-width:100px}}
      @media(min-width:641px){.pzb-card-game-wrap{gap:14px}.pzb-card-hand-list{gap:8px}.pzb-playing-card{min-width:52px;height:76px;font-size:20px!important}}
      @media(min-width:641px){.pzb-room-focus{padding:14px 22px 22px}.pzb-room-focus .pzb-board-wrap{max-width:740px}.pzb-room-focus .pzb-chess-wrap{max-width:min(100%,min(78vh,700px))}}
      /* Match the existing Vân Trì game catalogue. */
      #pzlPublicBoardsMount,.pzb #pzb-content{min-width:0}
      #pzlPublicBoardsMount.pzb-room-focus{padding:0}
      #pzb-content{display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}
      #pzlPublicBoardsMount .pzb-head,#pzb-content :is(.pzb-create,.pzb-room-card,.pzb-focus-status,.pzb-room-tools,.pzb-move-details,.pzb-waiting-board){
        background:linear-gradient(135deg,#0d3470,#061c42 65%,#051637);border:1px solid #245ba1;border-radius:18px;color:white;box-shadow:0 6px 18px #0003}
      #pzlPublicBoardsMount .pzb-head{flex-direction:row;align-items:center;flex-wrap:wrap;gap:8px}
      #pzlPublicBoardsMount .pzb-head>div{flex:1 1 160px}
      #pzlPublicBoardsMount .pzb-head h2{font-size:20px;color:white}
      #pzlPublicBoardsMount .pzb-head p{font-size:13px}
      #pzb-content .vt-kinds{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
      #pzb-content .vt-kind{position:relative;cursor:pointer;display:flex;align-items:flex-end;min-height:48px;border-radius:14px;background:#113367;overflow:hidden}
      #pzb-content .vt-kind:is(.chess,.xiangqi){min-height:clamp(84px,15vw,134px);background:linear-gradient(0deg,#02102e 0%,transparent 78%),var(--art) left center/cover}
      #pzb-content .chess,[data-kind="chess"]{--art:url(/assets/images/vantri-chess-card-art.webp)}
      #pzb-content .xiangqi,[data-kind="xiangqi"]{--art:url(/assets/images/vantri-xiangqi-card-art.webp)}
      #pzb-content .vt-kind input{position:absolute;top:9px;right:9px;width:18px;height:18px;min-height:0;padding:0;margin:0;accent-color:#ff9800}
      #pzb-content .vt-kind span{padding:12px 5px 12px 11px;font-size:15px;font-weight:800;color:white}
      #pzb-content .vt-kind:has(:checked){outline:2px solid #ffb51b;outline-offset:-2px}
      #pzb-content .vt-kind:focus-within{box-shadow:0 0 0 3px #74ceff}
      #pzb-content .pzb-form-grid input{box-sizing:border-box;font-size:16px;background:#041739;color:#fff;border:1px solid #3973b7;min-height:46px;border-radius:12px}
      #pzb-content .pzb-form-grid input::placeholder{color:#a2badd}
      #pzb-content .pzb-create>.pzb-primary{width:100%;margin-bottom:8px}
      #pzb-content .pzb-primary{border-radius:24px;background:linear-gradient(#ffb509,#ff7100)!important;border:1px solid #ffcf52;color:#291400!important;font-weight:850;min-height:44px}
      #pzb-content .pzb-room-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))}
      #pzb-content :is(.pzb-room-card,.pzb-note,.pzb-focus-brand){overflow-wrap:anywhere}
      #pzb-content .pzb-room-focus{background:radial-gradient(ellipse at top right,#0a3a86,transparent 55%),#020f2a}
      #pzb-content .pzb-focus-brand,#pzb-content .pzb-focus-brand span{min-width:0}
      #pzb-content .pzb-focus-brand b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:min(32vw,340px)}
      #pzb-content .pzb-focus-room-meta{overflow-wrap:anywhere;max-width:min(26vw,165px)}
      #pzb-content .pzb-focus-status{padding:10px;gap:8px}
      #pzb-content .vt-people,#pzlPublicBoardsMount .pzb-soft,#pzb-content .pzb-focus-back{background:#164686;border:1px solid #397ed0;color:#fff;border-radius:22px;min-height:40px;font-size:13px;padding:8px 12px}
      #pzb-content .pzb-waiting-board{min-height:220px;background:linear-gradient(90deg,#041637bb,#051a3aed),var(--art,none) left center/cover;color:#fff}
      #pzb-content .pzb-waiting-board :is(span,b),#pzb-content summary{color:white}
      #pzb-content .pzb-player-card.active{outline:2px solid #ffb61a}
      #pzb-content summary{min-height:44px;line-height:1.45}
      @media(min-width:920px){
        #pzb-content:has(>#pzb-create-form){grid-template-columns:minmax(340px,42%) minmax(0,1fr);align-items:start}
        #pzb-content .pzb-note{grid-column:1/-1}
      }
        `;
    document.head.appendChild(style);
  }

  function initialBundle(kind) {
    if(CARD_GAMES.has(kind)) return {kind,players:[],hands:{},handCounts:{},turn:'p1'};
    const position=G[kind].start(), key=G[kind].positionKey(position);
    return {position,positionCounts:{[key]:1},positionHistory:[key],moveHistory:[]};
  }
  function currentRoom() { return rooms.find(r=>String(r.id)===String(activeRoomId)) || null; }
  function myMember(room) { const id=actorId(); return room?.members?.find(m=>String(m.member_id)===id) || null; }
  function roomMemberCount(room) { return (room?.members||[]).length; }
  function seatPlayers(room) { return (room?.members||[]).filter(m=>m.seat); }
  function canReview(room) { const mine=myMember(room); return !!mine && (mine.is_creator || !!mine.seat); }
  function scheduleRefresh() { clearTimeout(refreshTimer); refreshTimer=setTimeout(()=>refresh().catch(showError),180); }
  function showError(e) {
    const msg=String(e?.message||e||'Lỗi không xác định');
    if(msg!==lastError){lastError=msg;notify('Phòng cờ: '+msg,'error');}
  }

  async function refresh() {
    const a=auth(); if(!a?.token || !host) return;
    if(loading) return; loading=true;
    try {
      const res=await call('pz_board_list_rooms',{p_token:a.token});
      if(!host || a.token!==actorToken())return;
      if(res?.status==='unauthorized') throw new Error('Phiên khách đã hết hạn. Hãy vào lại phòng xé vé.');
      if(res?.status!=='ok') throw new Error('Không tải được danh sách phòng cờ.');
      rooms=Array.isArray(res.rooms)?res.rooms.filter(r=>Number(r.coin_bet??0)===0):[];

      if(activeRoomId && !rooms.some(r=>String(r.id)===String(activeRoomId))) {
        activeRoomId=''; await disconnectVoice();
      }
      lastError=''; render();
      if(activeRoomId) call('pz_board_heartbeat',{p_token:a.token,p_room_id:activeRoomId}).catch(()=>{});
    } finally { loading=false; }
  }

  function ensureStateChannel() {
    const a=auth(); if(!a?.court || !sb()) return;
    if(stateChannel && stateCourt===a.court) return;
    if(stateChannel) sb().removeChannel(stateChannel);
    stateCourt=a.court;
    stateChannel=sb().channel('pz-public-board-state:'+a.court,{config:{broadcast:{self:false}}})
      .on('broadcast',{event:'refresh'},scheduleRefresh)
      .subscribe(status=>{if(status==='SUBSCRIBED')scheduleRefresh();});
  }

  function mount(root, gameType='') {
    if(!root) return;
    preferredGameType = CARD_GAMES.has(gameType)||gameType==='chess'||gameType==='xiangqi' ? gameType : '';
    if(host && host!==root) {
      host.removeEventListener('click',onClick);
      host.removeEventListener('submit',onSubmit);
      delete host.dataset.pzbBound;
    }
    host=root;
    ensureStateChannel();
    if(!host.querySelector('.pzb')) {
      host.innerHTML='<div class="pzb"><div class="pzb-head"><div><span class="pzb-kicker">VÂN TRÌ · TRÀ ĐÁ</span><h2>Phòng công khai</h2><p>Chọn trò chơi hoặc vào phòng đang mở.</p></div><button type="button" data-act="refresh" class="pzb-soft">↻ Làm mới</button></div><div id="pzb-content"></div></div>';
    }
    if(host.dataset.pzbBound!=='1') {
      host.addEventListener('click',onClick);
      host.addEventListener('submit',onSubmit);
      host.dataset.pzbBound='1';
    }
    render();
    // Reopening from a different game tile must update an already-mounted form.
    const choice=host.querySelector('#pzb-create-form input[value="'+(preferredGameType||'chess')+'"]');
    if(choice) choice.checked=true;
    refresh().catch(showError);
  }

  function render() {
    if(!host || !host.isConnected) return;
    const content=$('pzb-content'); if(!content)return;
    const room=currentRoom();
    const pzlRoot=host?.closest('#pzl') || document.getElementById('pzl');
    pzlRoot?.classList.toggle('pzl-public-boardroom-focus',!!room);
    host?.classList.toggle('pzb-room-focus',!!room);
    if(room) {
      paintRoom(content,room);
    } else if(content.querySelector('#pzb-create-form')) {
      // Keep the create form mounted while polling/realtime refreshes run.
      // Replacing it on every refresh used to erase characters while the
      // guest was typing the room code or name.
      const live=content.querySelector('#pzb-room-list-live');
      if(live) live.innerHTML=renderRoomListLive();
      else content.innerHTML=renderRoomList();
    } else {
      content.innerHTML=renderRoomList();
    }
    const tiles=$('pzb-audio-tiles');
    if(tiles) for(const peer of peers.values()) if(peer.audio) tiles.appendChild(peer.audio);
  }

  // Vẽ lại phòng mà không làm gập mục đang mở hoặc mất lựa chọn của người dùng.
  function paintRoom(content,room) {
    const html=renderRoom(room), id=String(room.id);
    const same=content.querySelector('.pzb-room-focus')?.dataset.roomId===id;
    if(same && content.pzbHtml===html) return;
    const open={}; let seat='', scroll=0;
    if(same) {
      for(const cls of ['pzb-room-tools','pzb-move-details']) open[cls]=!!content.querySelector('.'+cls)?.open;
      seat=content.querySelector('#pzb-request-seat')?.value||'';
      scroll=content.querySelector('.pzb-room-tools-body')?.scrollTop||0;
    }
    content.innerHTML=html; content.pzbHtml=html;
    content.querySelector('.pzb-room-focus').dataset.roomId=id;
    for(const cls in open) { const el=content.querySelector('.'+cls); if(el&&open[cls]) el.open=true; }
    const select=content.querySelector('#pzb-request-seat'); if(select&&seat) select.value=seat;
    const body=content.querySelector('.pzb-room-tools-body'); if(body) body.scrollTop=scroll;
  }

  function renderRoomListLive() {
    return `<div class="pzb-list-title"><b>Danh sách phòng đang mở</b><span>${rooms.length} phòng</span></div>
      ${rooms.length?`<div class="pzb-room-grid">${rooms.map(roomCard).join('')}</div>`:'<div class="pzb-empty">Chưa có phòng cờ nào. Bạn có thể tạo phòng đầu tiên ở trên.</div>'}`;
  }

  function renderRoomList() {
    const a=auth();
    const selectedKind=preferredGameType||'chess';
    return `
    <form class="pzb-create" id="pzb-create-form">
      <div class="pzb-create-title">Tạo phòng mới</div>
      <div class="vt-kinds" role="group" aria-label="Chọn trò chơi">
        ${Object.entries(LABEL).map(([key,title])=>`<label class="vt-kind ${key}"><input type="radio" required name="game_type" value="${key}" ${selectedKind===key?'checked':''}><span>${title}</span></label>`).join('')}
      </div>
      <div class="pzb-form-grid">
        <label>Mã phòng<input name="code" minlength="3" maxlength="16" required pattern="[A-Za-z0-9][A-Za-z0-9_\\-]{2,15}" title="3–16 ký tự; bắt đầu bằng chữ hoặc số; chỉ dùng chữ, số, dấu gạch dưới hoặc gạch ngang." placeholder="VD: VANTRI01"></label>
        <label>Tên phòng<input name="name" minlength="2" maxlength="60" required placeholder="VD: Giao lưu tối nay"></label>


      </div>
      <button class="pzb-primary" type="submit">Tạo phòng công khai</button>
      <small>Bạn giữ ghế đầu tiên. Người khác có thể vào xem và xin tham gia.</small>
    </form>
    <div id="pzb-room-list-live">${renderRoomListLive()}</div>
    <div class="pzb-note">Tài khoản khách: <b>${window.PZVerifiedPhoneHtml({name:a?.name||'Khách',member_id:actorId()})}</b>. Danh sách phòng giới hạn theo mã sân của phiên đăng nhập hiện tại.</div>`;
  }

  function roomCard(room) {
    const players=seatPlayers(room), viewers=(room.members||[]).filter(m=>!m.seat), game=room.game||{};
    const status=game.status==='playing'?'Đang đấu':game.status==='ended'?'Đã kết thúc':game.status==='abandoned'?'Gián đoạn':'Chờ người chơi';
    const card= CARD_GAMES.has(room.game_type), cap=card?4:2;
    return `<article class="pzb-room-card"><div class="pzb-room-top"><span class="pzb-game-chip">${room.game_type==='chess'?'♞ CỜ VUA':room.game_type==='xiangqi'?'帥 CỜ TƯỚNG':room.game_type==='samloc'?'🂡 SÂM LỐC':'🃏 PHỎM'}</span><span class="pzb-status">${status}</span></div>
      <h3>${esc(room.name)}</h3><div class="pzb-room-code">MÃ PHÒNG: <b>${esc(room.code)}</b></div>
      <div class="pzb-counts"><span>🎮 ${players.length}/${cap} người chơi</span><span>👁 ${viewers.length} người xem</span></div>
      <div class="pzb-small-list">${players.map(m=>`<span>${esc(SEAT_LABEL[m.seat]||m.seat)} · ${window.PZVerifiedPhoneHtml(m)} · ${m.online?'Đang online':'Offline · vẫn giữ ghế'}</span>`).join('')||'<span>Chưa có người chơi</span>'}</div>
      <div class="pzb-room-card-actions"><button type="button" class="pzb-primary" data-act="open" data-room="${esc(room.id)}">Vào phòng / Xem bàn cờ</button>${room.is_creator?`<button type="button" class="pzb-danger" data-act="delete-room" data-room="${esc(room.id)}">🗑 Xóa phòng</button>`:''}</div></article>`;
  }

  function renderRoom(room) {
    const a=auth(), me=myMember(room), minePending=(room.requests||[]).some(q=>String(q.member_id)===actorId());
    const players=seatPlayers(room), game=room.game||null;
    const kind=room.game_type, cardGame=CARD_GAMES.has(kind), cap=cardGame?4:2, required=2;
    const canStart=players.length>=required && players.length<=cap && players.every(m=>m.online===true) && (!game || ['waiting','ended','abandoned'].includes(game.status));
    const side=me?.seat==='white'?'w':me?.seat==='black'?'b':me?.seat||'';
    const gameStatus=game?statusLabel(game,side):`Đang chờ ${required}–${cap} người chơi`;
    const seatText=me?.seat?(SEAT_LABEL[me.seat]||me.seat):'Đang xem';
    const memberMarkup=(room.members||[]).map(m=>`<div class="pzb-member"><span class="pzb-member-role">${m.seat?(SEAT_LABEL[m.seat]||m.seat):'👁 Người xem'}</span><b>${window.PZVerifiedPhoneHtml(m)}${String(m.member_id)===actorId()?' (Bạn)':''}</b><span class="pzb-mic-state">${m.online?'🟢 Đang online':'🟡 Offline · vẫn giữ vị trí'} · ${m.mic_enabled?'🎙️ Mic bật':'🔇 Mic tắt'}</span></div>`).join('')||'<p>Chưa có ai trong phòng.</p>';
    const seatOptions=cardGame?['p1','p2','p3','p4'].map((v,i)=>`<option value="${v}">Người chơi ${i+1}</option>`).join(''):'<option value="white">Trắng / Đỏ</option><option value="black">Đen</option>';
    const seatRequest=me&&!me.seat?`<div class="pzb-request"><label>Xin vào vị trí<select id="pzb-request-seat"><option value="auto">Vị trí còn trống bất kỳ</option>${seatOptions}</select></label><button class="pzb-primary" data-act="request" ${minePending?'disabled':''}>${minePending?'Đã gửi yêu cầu':'Xin vào chơi'}</button></div>`:'';
    const joinView=!me?'<button class="pzb-primary" data-act="join-active">Vào xem phòng</button>':'';
    const requestMarkup=canReview(room)&&(room.requests||[]).length?`<h4 class="pzb-subtitle">Yêu cầu xin vào chơi</h4>${room.requests.map(q=>`<div class="pzb-request-row"><span><b>${window.PZVerifiedPhoneHtml(q)}</b><small>Xin: ${q.requested_seat==='auto'?'vị trí trống':(SEAT_LABEL[q.requested_seat]||q.requested_seat)}</small></span><span><button data-act="review" data-request="${esc(q.id)}" data-approve="1" class="pzb-approve">Duyệt</button><button data-act="review" data-request="${esc(q.id)}" data-approve="0" class="pzb-reject">Từ chối</button></span></div>`).join('')}`:'';
    const deleteRoom=room.is_creator?`<button type="button" class="pzb-danger" data-act="delete-room" data-room="${esc(room.id)}">Xóa phòng cờ</button>`:'';
    const startButton=canStart?`<button class="pzb-primary pzb-focus-start" data-act="start-game">Bắt đầu ván</button>`:'';
    const resignButton=game?.status==='playing'&&me?.seat?'<button class="pzb-danger pzb-resign" data-act="resign">Xin thua</button>':'';
    return `<div class="pzb-room-focus" data-kind="${kind==='chess'?'chess':kind==='xiangqi'?'xiangqi':'cards'}">
      <div class="pzb-focus-topbar">
        <button type="button" class="pzb-focus-back" data-act="back" aria-label="Quay lại danh sách phòng">‹ Danh sách</button>
        <div class="pzb-focus-brand"><img src="/assets/icons/peakzone-v3-transparent-192.png" alt="Logo Vân Trì Pickleball"><span><b>${esc(room.name)}</b><small>VÂN TRÌ · TRÀ ĐÁ</small></span></div>
        <div class="pzb-focus-room-meta"><b>${(LABEL[kind]||'TRÒ CHƠI').toLocaleUpperCase('vi-VN')}</b><small>${esc(room.code)}</small></div>
      </div>

      <div class="pzb-focus-status"><span class="pzb-focus-status-dot"></span><b>${esc(gameStatus)}</b><span class="pzb-focus-seat">${me?.seat?`Bạn: ${seatText}`:'Đang xem'}</span>${startButton}
        <button type="button" class="vt-people" data-act="people">Thành viên · ${roomMemberCount(room)}</button></div>
      ${game?renderBoard(room,game,side):`<div class="pzb-waiting-board"><img src="/assets/icons/peakzone-v3-transparent-192.png" alt="Vân Trì Pickleball"><b>${players.length}/${cap} · ${esc(LABEL[kind]||'trò chơi')}</b><span>${canStart?'Đã đủ người. Bạn có thể bắt đầu ván.':cardGame?'Đang chờ người chơi tham gia. Cần tối thiểu 2 người, tối đa 4 người.':'Chờ người chơi vào ghế.'}</span>${joinView}</div>`}
      ${resignButton}
      <details class="pzb-room-tools"><summary>Người trong phòng (${roomMemberCount(room)}) · Mic và tùy chọn</summary>
        <div class="pzb-room-tools-body"><div class="pzb-members">${memberMarkup}</div>${seatRequest}${requestMarkup}
          <div class="pzb-mic-controls"><button type="button" data-act="mic">${micOn?'🎙️ Tắt mic':'🎙️ Bật mic phòng này'}</button><small>Mic chỉ truyền trong phòng cờ này.</small><div id="pzb-audio-tiles"></div></div>
          ${deleteRoom}
        </div>
      </details>
    </div>`;
  }

  function statusLabel(game,side) {
    if(game.status==='waiting')return 'Đang chờ người chơi';
    if(game.status==='abandoned'||game.status==='ended')return `${esc(game.result_reason||'Ván đã kết thúc')}${game.winner?' · Người thắng: '+(SEAT_LABEL[game.winner]|| (game.winner==='w'?'Trắng/Đỏ':'Đen')):''}`;
    return game.current_turn===side&&side?'Đến lượt bạn':`Lượt ${SEAT_LABEL[game.current_turn]||(game.current_turn==='w'?'Trắng/Đỏ':'Đen')}`;
  }

  function renderBoard(room, game, mySide) {
    const bundle=game.game_state||{}, pos=bundle.position, kind=room.game_type;
    if(CARD_GAMES.has(kind)) return renderCardBoard(room,game,bundle,mySide);
    if(!pos||!Array.isArray(pos.b))return '<div class="pzb-empty">Dữ liệu bàn cờ không hợp lệ. Hãy tạo ván mới.</div>';
    const eng=G[kind], n=eng.W*eng.H, canMove=game.status==='playing'&&mySide&&pos.turn===mySide;
    const rotate=mySide==='b'; let cells='';
    const targets=selectedSquare>=0?new Set(eng.legal(pos).filter(m=>m.from===selectedSquare).map(m=>m.to)):new Set();
    let boardMarkup='';
    if(kind==='xiangqi') {
      for(let visual=0;visual<n;visual++) {
        const sq=rotate?n-1-visual:visual, piece=pos.b[sq]||'', x=sq%9, y=Math.floor(sq/9);
        const screenX=rotate?8-x:x, screenY=rotate?9-y:y;
        const selected=sq===selectedSquare;
        cells+=`<button type="button" data-act="square" data-square="${sq}" class="pzb-xq-point ${selected?'selected':''} ${targets.has(sq)?'target':''}" style="left:${(5.625 + screenX*11.09375).toFixed(4)}%;top:${(5 + screenY*10).toFixed(4)}%" ${canMove?'':'disabled'} aria-label="Cột ${x+1}, hàng ${y+1}">${piece?`<i class="${pieceSide(piece)} ${piece.toLowerCase()==='p'?'pawn':''}">${GLYPH.xiangqi[piece]||piece}</i>`:''}</button>`;
      }
      boardMarkup=`<div class="pzb-xq-board"><svg class="pzb-xq-lines" viewBox="0 0 800 900" preserveAspectRatio="none" aria-hidden="true">
  <rect x="1" y="1" width="798" height="898" fill="transparent" stroke="#704326" stroke-width="7"/>
  <g transform="translate(45 45) scale(.8875 .9)" fill="none" stroke="#633b23" stroke-width="5" stroke-linecap="square" opacity=".92">
    <path d="M0 0H800 M0 100H800 M0 200H800 M0 300H800 M0 400H800 M0 500H800 M0 600H800 M0 700H800 M0 800H800 M0 900H800"/>
    <path d="M0 0V900 M800 0V900 M100 0V400 M100 500V900 M200 0V400 M200 500V900 M300 0V400 M300 500V900 M400 0V400 M400 500V900 M500 0V400 M500 500V900 M600 0V400 M600 500V900 M700 0V400 M700 500V900"/>
    <path d="M300 0L500 200 M500 0L300 200 M300 700L500 900 M500 700L300 900"/>
  </g>
  <rect x="46" y="406" width="708" height="88" fill="transparent"/>
  <g fill="#754326" font-size="38" font-weight="700" text-anchor="middle" opacity=".88">
    <text x="250" y="465">楚河</text><text x="550" y="465">漢界</text>
  </g>
</svg>${cells}</div>`;
    } else {
      for(let visual=0;visual<n;visual++) {
        const sq=rotate?n-1-visual:visual, piece=pos.b[sq]||'', x=sq%eng.W, y=Math.floor(sq/eng.W);
        const dark=((x+y)%2===1), selected=sq===selectedSquare;
        const rankLabel=(visual%8===0)?`<span class="pzb-coordinate rank">${8-y}</span>`:'';
        const fileLabel=(visual>=56)?`<span class="pzb-coordinate file">${'abcdefgh'[x]}</span>`:'';
        cells+=`<button type="button" data-act="square" data-square="${sq}" class="pzb-square ${dark?'dark':''} ${selected?'selected':''} ${targets.has(sq)?'target':''}" ${canMove?'':'disabled'} aria-label="${'abcdefgh'[x]}${8-y}">${rankLabel}${fileLabel}${piece?`<i class="${pieceSide(piece)} ${piece.toLowerCase()==='p'?'pawn':''}">${GLYPH.chess[piece]||piece}</i>`:''}</button>`;
      }
      boardMarkup=`<div class="pzb-board chess" style="grid-template-columns:repeat(8,minmax(0,1fr))">${cells}</div>`;
    }
    const mineSeat=mySide==='w'?'Trắng/Đỏ':mySide==='b'?'Đen':'Người xem';
    const key=kind==='chess'?G.chess.positionKey(pos):'';
    const canClaim50=kind==='chess'&&canMove&&(pos.half||0)>=100;
    const canClaimRepeat=kind==='chess'&&canMove&&Number(bundle.positionCounts?.[key]||0)>=3;
    const whiteName=room.members.find(m=>m.seat==='white')?.name||'Chờ người chơi';
    const blackName=room.members.find(m=>m.seat==='black')?.name||'Chờ người chơi';
    const whiteActive=game.status==='playing'&&pos.turn==='w', blackActive=game.status==='playing'&&pos.turn==='b';
    const playerMarkup=`<div class="pzb-player-strip"><div class="pzb-player-card white ${whiteActive?'active':''}"><span class="pzb-player-badge">${kind==='xiangqi'?'帥':'♔'}</span><span class="pzb-player-meta"><b>${window.PZVerifiedPhoneHtml(room.members.find(m=>m.seat==='white') || {name:whiteName})}</b><small>${kind==='xiangqi'?'ĐỎ':'TRẮNG'} · ${whiteActive?'ĐANG ĐI':'CHỜ LƯỢT'}</small></span></div><div class="pzb-player-card black ${blackActive?'active':''}"><span class="pzb-player-badge">${kind==='xiangqi'?'將':'♚'}</span><span class="pzb-player-meta"><b>${window.PZVerifiedPhoneHtml(room.members.find(m=>m.seat==='black') || {name:blackName})}</b><small>ĐEN · ${blackActive?'ĐANG ĐI':'CHỜ LƯỢT'}</small></span></div></div>`;
    return `<div class="pzb-board-wrap">${playerMarkup}
      ${kind==='chess'?'<div class="pzb-chess-wrap">'+boardMarkup+'</div>':boardMarkup}
      <div class="pzb-board-status">${game.status==='playing'?(canMove?'Đến lượt bạn':`Đang chờ ${pos.turn==='w'?'Trắng/Đỏ':'Đen'} đi`):esc(game.result_reason||'Ván cờ chờ bắt đầu')}</div>
      <div class="pzb-game-actions">${canClaim50?'<button data-act="claim" data-reason="50moves">Tuyên bố hòa 50 nước</button>':''}${canClaimRepeat?'<button data-act="claim" data-reason="repetition">Tuyên bố hòa lặp 3 lần</button>':''}</div>
      <details class="pzb-move-details"><summary>Lịch sử nước đi (${(game.moves||[]).length})</summary><div class="pzb-move-list"><div>${(game.moves||[]).slice(-18).map((m,i)=>`${(game.moves.length-Math.min(18,game.moves.length))+i+1}. ${esc(m.notation||`${m.from} → ${m.to}`)}`).join(' · ')||'Chưa có nước đi.'}</div></div></details>
    </div>`;
  }


  function renderCardBoard(room,game,bundle,mySeat) {
    const kind=room.game_type, phom=kind==='phom', me=myMember(room), hands=bundle.hands||{}, hand=Array.isArray(hands[mySeat])?hands[mySeat]:[];
    const players=bundle.players||['p1','p2','p3','p4'].filter(seat=>room.members.some(m=>m.seat===seat));
    const myTurn=game.status==='playing'&&!!me?.seat&&bundle.turn===me.seat;
    const count=seat=>Number(bundle.handCounts?.[seat] ?? hands[seat]?.length ?? 0);
    const playerCards=players.map((seat,i)=>{
      const member=room.members.find(m=>m.seat===seat), active=game.status==='playing'&&bundle.turn===seat;
      return `<div class="pzb-card-player ${active?'active':''}"><span class="pzb-card-avatar">${i+1}</span><span><b>${member ? window.PZVerifiedPhoneHtml(member) : 'Đang chờ người chơi'}</b><small>${active?'ĐANG ĐẾN LƯỢT':SEAT_LABEL[seat]||seat} · ${count(seat)} lá</small></span></div>`;
    }).join('');
    const cardBtn=id=>`<button type="button" class="pzb-playing-card ${selectedCards.has(id)?'picked':''}" data-act="card-tap" data-card="${id}" ${myTurn?'':'disabled'} aria-pressed="${selectedCards.has(id)}">${esc(G.cardText(id))}</button>`;
    const handMarkup=hand.slice().sort((a,b)=>G.cardRank(a)-G.cardRank(b)||G.cardSuit(a)-G.cardSuit(b)).map(cardBtn).join('');


    let center='';
    if(phom){
      const top=bundle.discard?.length?bundle.discard[bundle.discard.length-1]:null;
      center=`<div class="pzb-card-table"><div class="pzb-card-pile"><small>NỌC</small><b>${Number(bundle.stockCount??bundle.stock?.length??0)}</b><span>lá úp</span></div><div class="pzb-card-pile discard"><small>BÀI RÁC</small>${top==null?'<b>—</b>':`<b class="pzb-playing-card static">${esc(G.cardText(top))}</b>`}<span>${bundle.discard?.length||0} lá</span></div></div>`;
    } else {
      const last=bundle.trick?.cards||[];
      center=`<div class="pzb-card-table"><div class="pzb-card-pile"><small>${bundle.trick?'BÀI ĐANG ĐÈ':'BÀN BÀI'}</small><div class="pzb-last-play">${last.length?last.map(id=>`<span class="pzb-playing-card static">${esc(G.cardText(id))}</span>`).join(''):'Chưa có lượt đánh'}</div><span>${bundle.lastPlayer?`Người đánh: ${esc(SEAT_LABEL[bundle.lastPlayer]||bundle.lastPlayer)}`:'Chờ người chơi mở bài'}</span>${bundle.samCaller?`<b>📣 Báo Sâm: ${esc(SEAT_LABEL[bundle.samCaller]||bundle.samCaller)} ${bundle.samBlocked?'· đã bị chặn':''}</b>`:''}</div></div>`;
    }
    let actions='';
    if(game.status==='playing'&&myTurn){
      if(phom){
        if(bundle.phase==='playing'){
          if(bundle.firstTurn||bundle.drew) actions=`<button class="pzb-card-action gold" data-act="card-action" data-type="discard" ${selectedCards.size===1?'':'disabled'}>Đánh bỏ lá đã chọn</button>`;
          else actions=`<button class="pzb-card-action gold" data-act="card-action" data-type="draw" data-source="stock" ${(Number(bundle.stockCount??bundle.stock?.length??0)>0)?'':'disabled'}>Rút nọc</button><button class="pzb-card-action blue" data-act="card-action" data-type="draw" data-source="discard" ${bundle.discard?.length?'':'disabled'}>Ăn bài rác</button>`;
        } else if(bundle.phase==='showdown'){
          actions='<button class="pzb-card-action gold" data-act="card-action" data-type="show">Hạ phỏm</button>';
        } else if(bundle.phase==='layoff'){
          const targets=Object.entries(bundle.melds||{}).filter(([seat])=>seat!==mySeat).flatMap(([seat,melds])=>(melds||[]).map((meld,i)=>({value:`${seat}:${i}`,label:`${SEAT_LABEL[seat]||seat} · ${meld.map(G.cardText).join(' ')}`})));
          actions=`<div class="pzb-phom-target"><label>Gửi lá vào phỏm<select id="pzb-phom-target"><option value="">Chọn phỏm của người khác</option>${targets.map(t=>`<option value="${esc(t.value)}">${esc(t.label)}</option>`).join('')}</select></label><button class="pzb-card-action gold" data-act="card-action" data-type="layoff" ${selectedCards.size===1&&targets.length?'':'disabled'}>Gửi bài đã chọn</button><button class="pzb-card-action blue" data-act="card-action" data-type="pass_layoff">Không gửi thêm</button></div>`;
        }
      } else {
        actions=`${bundle.firstMove&&hand.includes(0)&&!bundle.samCaller?'<button class="pzb-card-action blue" data-act="card-action" data-type="declare_sam">📣 Báo Sâm</button>':''}<button class="pzb-card-action gold" data-act="card-action" data-type="play" ${selectedCards.size?'':'disabled'}>Đánh bài (${selectedCards.size})</button><button class="pzb-card-action blue" data-act="card-action" data-type="pass" ${bundle.trick&&bundle.lastPlayer!==mySeat?'':'disabled'}>Bỏ lượt</button>`;
      }
    }
    let status='';
    if(game.status!=='playing') status=esc(game.result_reason||'Ván chơi đã kết thúc');
    else if(phom){
      if(bundle.phase==='showdown')status=myTurn?'Đã hết vòng đánh · hãy hạ phỏm để công khai các bộ hợp lệ.':`Đang chờ ${esc(SEAT_LABEL[bundle.turn]||bundle.turn)} hạ phỏm.`;
      else if(bundle.phase==='layoff')status=myTurn?'Gửi các lá rác có thể nối vào phỏm của người khác, hoặc chọn Không gửi thêm.':`Đang chờ ${esc(SEAT_LABEL[bundle.turn]||bundle.turn)} gửi bài / bỏ qua.`;
      else status=myTurn?(bundle.firstTurn?'Lượt đầu: chọn một lá để đánh bỏ.':bundle.drew?'Đã rút bài: chọn một lá để đánh bỏ.':'Đến lượt bạn: rút nọc hoặc ăn bài rác hợp lệ.'):`Đang chờ ${esc(SEAT_LABEL[bundle.turn]||bundle.turn)} thao tác.`;
    } else status=myTurn?'Đến lượt bạn: chọn bài rồi nhấn Đánh bài.':`Đang chờ ${esc(SEAT_LABEL[bundle.turn]||bundle.turn)} thao tác.`;
    const meldView=phom&&bundle.melds&&Object.keys(bundle.melds).length?`<div class="pzb-phom-melds"><b>Phỏm đã hạ</b>${Object.entries(bundle.melds).map(([seat,melds])=>`<div><b>${esc(SEAT_LABEL[seat]||seat)}</b>${(melds||[]).map(m=>`<div class="group"><span class="group-label">Bộ phỏm</span>${m.map(id=>`<span class="pzb-playing-card static">${esc(G.cardText(id))}</span>`).join('')}</div>`).join('')||'<small>Chưa có phỏm</small>'}</div>`).join('')}</div>`:'';

    const scores=phom&&bundle.scores?`<div class="pzb-card-score"><b>Kết quả Phỏm</b>${bundle.scores.map(x=>`<span>${esc(SEAT_LABEL[x.seat]||x.seat)}: ${x.mom?'MÓM · ':''}${x.deadwood} điểm rác${x.penalty?` (phạt chốt +${x.penalty})`:''}</span>`).join('')}</div>`:(!phom&&bundle.result?.penalties?`<div class="pzb-card-score"><b>Điểm phạt Sâm lốc</b>${bundle.result.samPenalty?`<span>Báo Sâm thất bại: ${esc(SEAT_LABEL[bundle.result.samPenalty.seat]||bundle.result.samPenalty.seat)} bị phạt ${bundle.result.samPenalty.points} điểm cho ${esc(SEAT_LABEL[bundle.result.samPenalty.paidTo]||bundle.result.samPenalty.paidTo)}.</span>`:''}${bundle.result.penalties.map(x=>`<span>${esc(SEAT_LABEL[x.seat]||x.seat)}: ${Number(x.points||0)} điểm bài còn</span>`).join('')}</div>`:'');
    const history=(bundle.moveHistory||[]).slice(-18).map(m=>`<div>${esc(SEAT_LABEL[m.seat]||m.seat)} · ${m.type==='play'?'Đánh '+(m.cards||[]).map(G.cardText).join(' '):m.type==='pass'?'Bỏ lượt':m.type==='draw'?'Rút bài':m.type==='declare_sam'?'Báo Sâm':m.type==='show'?'Hạ phỏm':m.type==='layoff'?`Gửi ${G.cardText(m.card)} vào ${SEAT_LABEL[m.target]||m.target}`:m.type==='pass_layoff'?'Không gửi thêm':`Đánh bỏ ${G.cardText(m.card)}`}</div>`).join('')||'Chưa có lượt chơi.';
    return `<div class="pzb-card-game-wrap">

      <div class="pzb-card-player-grid">${playerCards}</div>
      ${center}
      <div class="pzb-board-status">${status}</div>
      ${meldView}
      <div class="pzb-card-hand"><div class="pzb-card-hand-title"><b>BÀI CỦA BẠN</b><small>${hand.length} lá · ${myTurn?'Đang đến lượt':'Đang xem'}</small></div><div class="pzb-card-hand-list">${handMarkup||'<span class="pzb-empty">Bài của bạn sẽ hiện ở đây sau khi bắt đầu ván.</span>'}</div></div>
      <div class="pzb-card-actions">${actions}</div>
      ${scores}
      <details class="pzb-move-details"><summary>Lịch sử ván (${(bundle.moveHistory||[]).length})</summary><div class="pzb-move-list">${history}</div></details>
    </div>`;
  }

  async function submitCardAction(type,source,room) {
    if(!room||!CARD_GAMES.has(room.game_type))return;
    const action={type};
    if(type==='draw')action.source=source==='discard'?'discard':'stock';
    if(type==='play')action.cards=[...selectedCards];
    if(type==='discard'){
      if(selectedCards.size!==1)return notify('Phỏm: hãy chọn đúng một lá để đánh bỏ.','error');
      action.card=[...selectedCards][0];
    }
    if(type==='layoff'){
      if(selectedCards.size!==1)return notify('Phỏm: hãy chọn đúng một lá để gửi.','error');
      const targetValue=$('pzb-phom-target')?.value||'';
      const [target,meldIndex]=targetValue.split(':');
      if(!target||meldIndex===undefined)return notify('Hãy chọn phỏm của người khác để gửi bài.','error');
      action.card=[...selectedCards][0];action.target=target;action.meldIndex=Number(meldIndex);
    }
    const game=room.game||{};
    const notation=type==='play'?(action.cards||[]).map(G.cardText).join(' '):type==='discard'||type==='layoff'?`${type==='layoff'?'Gửi':'Bỏ'} ${G.cardText(action.card)}`:type==='draw'?'Rút bài':type==='declare_sam'?'Báo Sâm':type==='show'?'Hạ phỏm':type==='pass_layoff'?'Không gửi thêm':'Bỏ lượt';
    const res=await call('pz_board_submit_move',{p_token:actorToken(),p_room_id:room.id,p_expected_revision:game.revision,
      p_move:{action,at:new Date().toISOString(),notation}});
    if(res?.status==='conflict'){selectedCards.clear();await refresh();notify('Ván vừa được cập nhật trên thiết bị khác. Đã tải lượt mới nhất.','info');return;}
    if(res?.status!=='ok'){
      const messages={not_turn:'Chưa đến lượt của bạn.',invalid_cards:'Bộ bài đã chọn không hợp lệ.',not_beating:'Bài chưa đủ lớn để chặn lượt trước.',must_play_three_spades:'Lượt đầu phải có 3 bích.',cannot_pass:'Lượt này không thể bỏ.',cannot_finish_with_two:'Không được kết thúc Sâm lốc bằng lá 2.',cannot_declare_sam:'Không thể báo Sâm ở thời điểm này.',sam_caller_must_hold_three_spades:'Chỉ người đang giữ 3 bích mới được báo Sâm.',must_draw:'Bạn cần rút bài trước khi đánh bỏ.',card_not_in_hand:'Lá bài không nằm trong tay bạn.',no_cards:'Không còn bài để rút.',discard_does_not_form_phom:'Không thể ăn lá rác này vì chưa ghép được thành phỏm.',must_show_phom:'Bạn cần hạ phỏm trước.',already_shown:'Bạn đã hạ phỏm rồi.',invalid_layoff_target:'Phỏm nhận bài không hợp lệ.',card_does_not_fit_phom:'Lá đã chọn không thể gửi vào phỏm đó.'};
      return notify(messages[res?.status]||`Không thực hiện được lượt chơi: ${res?.status||'lỗi'}`,'error');
    }
    selectedCards.clear();await refresh();
  }

  async function onSubmit(ev) {
    if(ev.target?.id!=='pzb-create-form')return;
    ev.preventDefault();
    const form=ev.target, fd=new FormData(form), code=String(fd.get('code')||'').trim().toUpperCase(), name=String(fd.get('name')||'').trim(), kind=String(fd.get('game_type')||'chess');
    if (form.dataset.pending) return;
    if (!/^[A-Z0-9][A-Z0-9_-]{2,15}$/.test(code) || name.length < 2 || name.length > 60 || !Object.hasOwn(LABEL,kind))
      return notify('Kiểm tra mã phòng và tên phòng (2–60 ký tự).','error');
    const submit = form.querySelector('[type=submit]');
    form.dataset.pending = '1';
    form.setAttribute('aria-busy','true');
    submit.disabled = true;
    submit.textContent = 'Đang tạo phòng…';
    try {
      const res=await call('pz_board_create_room',{p_token:actorToken(),p_code:code,p_name:name,p_game_type:kind,p_initial_state:initialBundle(kind)});
      if(res.status==='code_taken')return notify('Mã phòng đã có người sử dụng. Hãy chọn mã khác.','error');
      if(res.status==='name_taken')return notify('Tên phòng đang được sử dụng. Hãy đặt tên riêng khác.','error');
      if(res.status==='invalid')return notify('Thông tin chưa hợp lệ: mã phòng cần 3–16 ký tự, bắt đầu bằng chữ/số; tên phòng tối thiểu 2 ký tự.','error');
      if(res.status==='invalid_state')return notify('Không tạo được trạng thái trò chơi ban đầu. Hãy tải lại trang và thử lại.','error');
      if(res.status==='unauthorized')return notify('Phiên khách không còn hợp lệ. Hãy vào lại sảnh chờ rồi tạo phòng.','error');
      if(res.status!=='ok')throw new Error('Không tạo được phòng: '+String(res.status||'lỗi không xác định'));
      activeRoomId=res.room_id; selectedSquare=-1; selectedCards.clear(); await refresh(); await ensureVoiceChannel(currentRoom()); notify('Đã tạo phòng công khai.','success');
    } catch(e){showError(e);}
    finally {
      delete form.dataset.pending;
      form.removeAttribute('aria-busy');
      submit.disabled = false;
      submit.textContent = 'Tạo phòng công khai';
    }
  }

  async function onClick(ev) {
    const b=ev.target.closest('button[data-act]'); if(!b||!host?.contains(b))return;
    const act=b.dataset.act, room=currentRoom();
    try {
      if(act==='refresh'){await refresh();return;}
      if(act==='people'){
        const panel=host.querySelector('.pzb-room-tools');
        if(panel){panel.open=true;panel.querySelector('summary').focus();panel.scrollIntoView({block:'nearest'});}
        return;
      }
      if(act==='back'){await suspendActive();render();return;}
      if(act==='open'){await openRoom(b.dataset.room);return;}
      if(act==='join-active'){if(room)await joinRoom(room.id);return;}
      if(act==='leave'){await leaveActive();return;}
      if(act==='delete-room'){await deletePublicRoom(b.dataset.room||room?.id,b);return;}
      if(act==='request'){await requestSeat(room);return;}
      if(act==='review'){await reviewRequest(b.dataset.request,b.dataset.approve==='1');return;}
      if(act==='start-game'){await startGame(room);return;}
      if(act==='square'){await clickSquare(Number(b.dataset.square),room);return;}
      if(act==='card-tap'){const id=Number(b.dataset.card);selectedCards.has(id)?selectedCards.delete(id):selectedCards.add(id);render();return;}
      if(act==='card-action'){await submitCardAction(b.dataset.type,b.dataset.source,room);return;}
      if(act==='claim'){await claimDraw(room,b.dataset.reason);return;}
      if(act==='resign'){if(confirm('Bạn xác nhận xin thua ván này?')){const res=await call('pz_board_resign',{p_token:actorToken(),p_room_id:room.id});if(res.status!=='ok')notify('Không thể xin thua ván này.','error');await refresh();}return;}
      if(act==='mic'){await toggleMic();return;}
    } catch(e){showError(e);}
  }

  async function deletePublicRoom(roomId, button) {
    const target=rooms.find(r=>String(r.id)===String(roomId));
    if(!target)throw new Error('Phòng cờ không còn tồn tại. Hãy làm mới danh sách.');
    if(!target.is_creator)throw new Error('Chỉ người tạo phòng mới được xóa phòng cờ này.');
    if(!confirm(`Xóa vĩnh viễn phòng “${target.name}”? Ván đấu, lịch sử nước đi và thành viên trong phòng sẽ bị xóa.`))return;
    if(button)button.disabled=true;
    try {
      const wasActive=String(activeRoomId)===String(roomId);
      if(wasActive)await disconnectVoice();
      const res=await call('pz_board_delete_room',{p_token:actorToken(),p_room_id:roomId});
      if(res?.status==='forbidden')throw new Error('Chỉ người tạo phòng mới được xóa phòng cờ này.');
      if(res?.status==='unauthorized')throw new Error('Phiên đăng nhập đã hết hạn. Hãy vào lại phòng xé vé.');
      if(res?.status==='no_room')throw new Error('Phòng cờ không còn tồn tại.');
      if(res?.status==='game_in_progress')throw new Error('Ván đang diễn ra. Chủ phòng cần kết thúc hoặc xin thua trước khi xóa phòng.');
      if(res?.status!=='ok')throw new Error('Không xóa được phòng cờ.');
      if(wasActive){activeRoomId='';selectedSquare=-1;selectedRevision=-1;}
      await refresh();
      notify(`Đã xóa phòng cờ “${target.name}”.`,'success');
    } catch(e) { if(button)button.disabled=false; throw e; }
  }

  async function openRoom(id) {
    if(activeRoomId && String(activeRoomId)!==String(id)) await suspendActive();
    await joinRoom(id);
  }
  async function joinRoom(id) {
    const res=await call('pz_board_join_room',{p_token:actorToken(),p_room_id:id});
    if(res.status!=='ok')throw new Error(res.status==='no_room'?'Phòng không còn mở hoặc không thuộc cụm sân này.':'Không vào được phòng cờ.');
    activeRoomId=id; selectedSquare=-1; selectedCards.clear(); await refresh(); await ensureVoiceChannel(currentRoom());
  }
  async function requestSeat(room) {
    const requested=$('pzb-request-seat')?.value||'auto';
    const res=await call('pz_board_request_seat',{p_token:actorToken(),p_room_id:room.id,p_requested_seat:requested});
    if(res.status==='already_pending')notify('Bạn đã gửi yêu cầu, chờ người chơi duyệt.','info');
    else if(res.status==='game_in_progress')notify('Ván đang diễn ra; hãy chờ kết thúc rồi xin vào ghế.','info');
    else if(res.status!=='ok')notify('Chưa gửi được yêu cầu: '+res.status,'error');
    else notify('Đã gửi yêu cầu vào chơi. Người chơi/chủ phòng sẽ duyệt.','success');
    await refresh();
  }
  async function reviewRequest(id,approve) {
    const res=await call('pz_board_review_request',{p_token:actorToken(),p_request_id:id,p_approve:approve});
    if(res.status==='seat_taken')notify('Vị trí vừa có người khác chiếm. Yêu cầu vẫn đang chờ.','error');
    else if(res.status==='game_in_progress')notify('Ván đang diễn ra; chưa thể duyệt ghế mới.','info');
    else if(res.status!=='ok')notify('Không duyệt được yêu cầu: '+res.status,'error');
    else notify(approve?'Đã duyệt người chơi vào vị trí.':'Đã từ chối yêu cầu.','success');
    await refresh();
  }
  async function startGame(room) {
    const res=await call('pz_board_start_game',{p_token:actorToken(),p_room_id:room.id,p_initial_state:initialBundle(room.game_type)});

    if(res.status!=='ok')throw new Error(res.status==='need_two_players'?'Cần tối thiểu hai người đang online và có ghế chơi.':res.status==='already_playing'?'Ván hiện tại đang diễn ra.':'Không bắt đầu được ván chơi: '+String(res.status||''));
    selectedSquare=-1; selectedCards.clear(); await refresh(); notify('Ván chơi đã bắt đầu và được lưu.','success');
  }

  async function clickSquare(sq,room) {
    const game=room?.game, bundle=game?.game_state, pos=bundle?.position, me=myMember(room);
    if(!game||game.status!=='playing'||!me?.seat)return;
    const mySide=me.seat==='white'?'w':'b'; if(pos.turn!==mySide)return;
    const eng=G[room.game_type], piece=pos.b[sq]||'';
    if(selectedSquare<0) {
      if(piece&&eng.side(piece)===mySide){selectedSquare=sq;selectedRevision=game.revision;render();}
      return;
    }
    if(piece&&eng.side(piece)===mySide){selectedSquare=sq;selectedRevision=game.revision;render();return;}
    const legal=eng.legal(pos).filter(m=>m.from===selectedSquare&&m.to===sq);
    if(!legal.length){selectedSquare=-1;render();return;}
    let move=legal[0];
    if(legal.some(m=>m.promo)) {
      const answer=(prompt('Phong cấp: q = Hậu, r = Xe, b = Tượng, n = Mã','q')||'q').trim().toLowerCase()[0];
      move=legal.find(m=>m.promo===(['q','r','b','n'].includes(answer)?answer:'q'))||legal[0];
    }
    selectedSquare=-1;
    const next=clone(bundle), oldPos=next.position;
    next.position=eng.apply(oldPos,move);
    const key=eng.positionKey(next.position);
    next.positionCounts=next.positionCounts||{}; next.positionCounts[key]=(Number(next.positionCounts[key])||0)+1;
    next.positionHistory=Array.isArray(next.positionHistory)?next.positionHistory:[]; next.positionHistory.push(key);
    const gaveCheck=eng.inCheck(next.position,next.position.turn);
    next.moveHistory=Array.isArray(next.moveHistory)?next.moveHistory:[];
    next.moveHistory.push({side:oldPos.turn,gaveCheck,from:move.from,to:move.to,promo:move.promo||''});
    const result=room.game_type==='chess'?G.chess.result(next.position,next.positionCounts):G.xiangqi.result(next.position,next.positionCounts,next);
    const notation=`${move.from+1} → ${move.to+1}${move.promo?' = '+move.promo.toUpperCase():''}`;
    const res=await call('pz_board_submit_move',{p_token:actorToken(),p_room_id:room.id,p_expected_revision:game.revision,
      p_next_state:next,p_move:{from:move.from,to:move.to,promo:move.promo||'',side:oldPos.turn,notation,at:new Date().toISOString()},p_result:result});
    if(res.status==='conflict'){await refresh();notify('Bàn cờ vừa được cập nhật trên thiết bị khác. Đã tải lại nước đi mới nhất.','info');return;}
    if(res.status!=='ok')throw new Error('Nước đi chưa được lưu: '+res.status);
    selectedRevision=-1; await refresh();
  }

  async function claimDraw(room,reason) {
    const res=await call('pz_board_claim_draw',{p_token:actorToken(),p_room_id:room.id,p_reason:reason});
    if(res.status==='not_claimable')notify('Chưa đủ điều kiện tuyên bố hòa theo luật này.','error');
    else if(res.status!=='ok')notify('Không tuyên bố hòa được: '+res.status,'error');
    await refresh();
  }

  /* ---------- Room-scoped WebRTC voice ---------- */
  async function fetchTurnServers() {
    if(turnCredentials&&turnExpiresAt>Date.now()+60000)return turnCredentials;
    try {
      if(typeof SUPABASE_URL==='undefined'||typeof SUPABASE_KEY==='undefined')return [];
      const res=await fetch(SUPABASE_URL+'/functions/v1/pz-board-turn-credentials',{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY,'Authorization':'Bearer '+SUPABASE_KEY},body:JSON.stringify({p_token:actorToken(),p_room_id:activeRoomId})});
      if(!res.ok)return [];
      const data=await res.json(); if(Array.isArray(data.iceServers)&&data.iceServers.length){turnCredentials=data.iceServers;turnExpiresAt=Date.now()+50*60*1000;return turnCredentials;}
    } catch(e){console.warn('[PZ board TURN]',e);}
    return [];
  }
  const baseIce=[{urls:'stun:stun.cloudflare.com:3478'},{urls:'stun:stun.l.google.com:19302'}];
  function allPresence() {
    if(!voiceChannel)return [];
    const raw=voiceChannel.presenceState();
    return Object.values(raw||{}).flat().filter(x=>x&&x.memberId);
  }
  async function ensureVoiceChannel(room) {
    if(!room||!sb())return;
    if(voiceChannel&&voiceRoomId===String(room.id))return;
    await disconnectVoice();
    if (String(activeRoomId) !== String(room.id) || !actorToken()) return;
    voiceRoomId=String(room.id);
    const a=auth();
    voiceChannel=sb().channel('pz-board-voice:'+room.id,{config:{broadcast:{self:false},presence:{key:String(a.memberId)}}})
      .on('presence',{event:'sync'},()=>{syncVoicePeers().catch(console.warn);scheduleRefresh();})
      .on('broadcast',{event:'signal'},({payload})=>handleSignal(payload).catch(e=>console.warn('[PZ board RTC signal]',e)))
      .subscribe(async status=>{
        if(status==='SUBSCRIBED'&&voiceChannel){try{await voiceChannel.track({memberId:String(a.memberId),name:a.name||'Khách',mic:micOn});syncVoicePeers();}catch(e){console.warn('[PZ board presence]',e);}}
      });
  }
  async function broadcastSignal(to,data) {
    if(!voiceChannel)return;
    await voiceChannel.send({type:'broadcast',event:'signal',payload:Object.assign({from:actorId(),to,roomId:voiceRoomId},data)});
  }
  function closePeer(id,notifyPeer) {
    const peer=peers.get(id); if(!peer)return;
    if(notifyPeer)broadcastSignal(id,{type:'bye'}).catch(()=>{});
    try{peer.pc.close();}catch(_){}
    peers.delete(id);
    peer.audio?.remove();
  }
  function makePeer(id,name) {
    const old=peers.get(id); if(old&&old.pc.signalingState!=='closed')return old;
    const pc=new RTCPeerConnection({iceServers:peerIce});
    const peer={pc,ice:[],offerSent:false,makingOffer:false,name,audio:null}; peers.set(id,peer);
    pc.onicecandidate=e=>{if(e.candidate)broadcastSignal(id,{type:'ice',data:e.candidate.toJSON()}).catch(()=>{});};
    pc.ontrack=e=>{
      let audio=peer.audio;
      if(!audio){audio=document.createElement('audio');audio.id='pzb-audio-'+String(id).replace(/[^\w-]/g,'');audio.autoplay=true;audio.playsInline=true;peer.audio=audio;}
      audio.srcObject=e.streams[0]||new MediaStream([e.track]);$('pzb-audio-tiles')?.appendChild(audio);audio.play().catch(()=>{});
    };
    pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed'){notify('Mic chưa kết nối được với '+(name||'người trong phòng')+'. Kiểm tra TURN hoặc mạng.','error');closePeer(id,false);}};
    return peer;
  }
  let peerIce=baseIce;
  async function syncVoicePeers() {
    if(!voiceChannel||!voiceRoomId)return;
    const all=allPresence(), others=all.filter(x=>String(x.memberId)!==actorId());
    const present=new Set(others.map(x=>String(x.memberId)));
    for(const id of [...peers.keys()])if(!present.has(id))closePeer(id,false);
    for(const remote of others) {
      const id=String(remote.memberId);
      // A speaker must connect to silent listeners too. If both speak, the lower ID
      // initiates once to avoid glare; if only one speaks, that speaker initiates.
      if(micOn && (!remote.mic || actorId()<id)) await makeOffer(id,remote.name);
    }
  }
  async function makeOffer(id,name) {
    const peer=makePeer(id,name); if(peer.offerSent||peer.makingOffer||!voiceStream)return;
    peer.makingOffer=true;
    try {
      voiceStream.getAudioTracks().forEach(t=>{if(!peer.pc.getSenders().some(s=>s.track?.id===t.id))peer.pc.addTrack(t,voiceStream);});
      await peer.pc.setLocalDescription(await peer.pc.createOffer());
      peer.offerSent=true; await broadcastSignal(id,{type:'offer',name:auth()?.name||'Khách',data:peer.pc.localDescription.toJSON()});
    } finally {peer.makingOffer=false;}
  }
  async function handleSignal(m) {
    if(!m||m.roomId!==voiceRoomId||String(m.to)!==actorId()||String(m.from)===actorId())return;
    // Ignore SDP/ICE from anyone who is not in the latest token-validated room roster.
    const roster=currentRoom()?.members||[];
    if(!roster.some(x=>String(x.member_id)===String(m.from)))return;
    const id=String(m.from), name=m.name||'Người chơi';
    if(m.type==='bye'){closePeer(id,false);return;}
    let peer=peers.get(id);
    if(m.type==='offer') {
      peer=peer||makePeer(id,name);
      if(peer.pc.signalingState!=='stable')return;
      await peer.pc.setRemoteDescription(m.data);
      if(micOn&&voiceStream)voiceStream.getAudioTracks().forEach(t=>{if(!peer.pc.getSenders().some(s=>s.track?.id===t.id))peer.pc.addTrack(t,voiceStream);});
      for(const c of peer.ice.splice(0))await peer.pc.addIceCandidate(c);
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      await broadcastSignal(id,{type:'answer',name:auth()?.name||'Khách',data:peer.pc.localDescription.toJSON()});
    } else if(m.type==='answer'&&peer&&peer.pc.signalingState==='have-local-offer') {
      await peer.pc.setRemoteDescription(m.data);for(const c of peer.ice.splice(0))await peer.pc.addIceCandidate(c);
    } else if(m.type==='ice') {
      peer=peer||makePeer(id,name); if(peer.pc.remoteDescription)await peer.pc.addIceCandidate(m.data);else peer.ice.push(m.data);
    }
  }
  let micEpoch = 0, requestingMic = false;
  async function toggleMic() {
    if (requestingMic) return;
    if(!activeRoomId)return;
    if(micOn) {await setMic(false);return;}
    if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)return notify('Trình duyệt cần HTTPS và hỗ trợ micro/WebRTC.','error');
    const epoch = ++micEpoch, id = activeRoomId;
    requestingMic = true;
    const cancelled = () => epoch !== micEpoch || activeRoomId !== id;
    try {
      peerIce=[...baseIce,...await fetchTurnServers()];
      if (cancelled()) return;
      const capture=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
      if (cancelled()) { capture.getTracks().forEach(track=>track.stop()); return; }
      voiceStream=capture;
      micOn=true;
      const res=await call('pz_board_set_mic',{p_token:actorToken(),p_room_id:activeRoomId,p_enabled:true});
      if (cancelled()) return;
      if(res.status!=='ok')throw new Error('Không cập nhật được trạng thái mic.');
      const a=auth(); if(voiceChannel)await voiceChannel.track({memberId:String(a.memberId),name:a.name||'Khách',mic:true});
      for(const id of [...peers.keys()])closePeer(id,true);
      await refresh();await syncVoicePeers();
    } catch(e) {
      if (cancelled()) return;
      micOn=false;voiceStream?.getTracks().forEach(t=>t.stop());voiceStream=null;
      try{await call('pz_board_set_mic',{p_token:actorToken(),p_room_id:activeRoomId,p_enabled:false});}catch(_){}
      notify('Không bật được mic: '+(e?.message||'cần cấp quyền micro hoặc cấu hình kết nối'),'error');
    } finally { if (epoch === micEpoch) requestingMic = false; }
  }
  async function setMic(on) {
    if(!activeRoomId)return;
    const roomId=activeRoomId;
    if(!on) {
      micOn=false;
      voiceStream?.getTracks().forEach(t=>t.stop());voiceStream=null;
      try{await call('pz_board_set_mic',{p_token:actorToken(),p_room_id:roomId,p_enabled:false});}catch(_){}
      if(voiceChannel){try{const a=auth();await voiceChannel.track({memberId:String(a?.memberId||''),name:a?.name||'Khách',mic:false});}catch(_){}}
      for(const id of [...peers.keys()])closePeer(id,true);
      await syncVoicePeers();await refresh();
    }
  }
  async function disconnectVoice() {
    micEpoch++; requestingMic=false;
    const channel=voiceChannel, room=activeRoomId, token=actorToken(), wasOn=micOn;
    voiceChannel=null;voiceRoomId='';micOn=false;
    voiceStream?.getTracks().forEach(t=>t.stop());voiceStream=null;
    for(const id of [...peers.keys()])closePeer(id,true);
    if(wasOn && room && token) call('pz_board_set_mic',{p_token:token,p_room_id:room,p_enabled:false}).catch(()=>{});
    if(channel){
      try{await channel.untrack();}catch{}
      try{await sb()?.removeChannel(channel);}catch{}
    }
  }

  let leavingRoom = false;
  async function leaveActive(opts={}) {
    const id=activeRoomId, token=actorToken();
    if(!id || leavingRoom)return false;
    leavingRoom=true;
    try {
      await disconnectVoice();
      if (id !== activeRoomId || token !== actorToken()) return false;
      const result=await call('pz_board_leave_room',{p_token:token,p_room_id:id});
      if(!['ok','no_room'].includes(result?.status)) throw new Error('Chưa xác nhận rời phòng. Hãy thử lại.');
      if (id !== activeRoomId || token !== actorToken()) return false;
      activeRoomId='';selectedSquare=-1;selectedRevision=-1;selectedCards.clear();
      if(host)await refresh().catch(showError);
      if(!opts.silent)notify('Đã rời phòng cờ. Mic và kết nối phòng đã ngắt.','success');
      return true;
    } catch(e) {
      if(!opts.silent)showError(e);
      return false;
    } finally { leavingRoom=false; }
  }

  // Local logout / switching views may stop media, but never sends a server-side
  // leave command. The seat remains reserved until the explicit Rời phòng cờ action.
  async function suspendActive() {
    if(!activeRoomId)return;
    await disconnectVoice();
    activeRoomId='';selectedSquare=-1;selectedRevision=-1;
  }

  window.addEventListener('vt-session-ended',()=>{
    clearTimeout(refreshTimer);
    const old=stateChannel;
    stateChannel=null;stateCourt='';rooms=[];activeRoomId='';selectedCards.clear();
    turnCredentials=null;turnExpiresAt=0;
    if(host){
      host.removeEventListener('click',onClick);host.removeEventListener('submit',onSubmit);
      delete host.dataset.pzbBound;host.replaceChildren();host=null;
    }
    if(old) Promise.resolve(sb()?.removeChannel(old)).catch(()=>{});
  });
  window.PZBoardRooms={mount,leaveActive,suspendActive,refresh};
  setInterval(()=>{if(host&&host.isConnected&&activeRoomId&&auth()?.token){call('pz_board_heartbeat',{p_token:actorToken(),p_room_id:activeRoomId}).catch(()=>{});}},12000);
  setInterval(()=>{if(host&&host.isConnected&&document.visibilityState!=='hidden'&&!host.closest('[hidden]'))refresh().catch(()=>{});},7000);
  // Closing/reloading a tab only drops local media. It must NOT release the
  // board-room membership or seat; only an explicit leave action may do that.
  window.addEventListener('pagehide',()=>{
    if(!activeRoomId)return;
    try{call('pz_board_set_mic',{p_token:actorToken(),p_room_id:activeRoomId,p_enabled:false}).catch(()=>{});}catch(_){}
    try{voiceStream?.getTracks().forEach(t=>t.stop());}catch(_){}
  });
})();
