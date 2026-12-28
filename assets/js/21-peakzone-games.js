/* PeakZone board rules: chess + xiangqi. Pure rules engine, shared by realtime board rooms. */
(function (root) {
  'use strict';
  const side = p => (p ? (p === p.toUpperCase() ? 'w' : 'b') : '');
  const other = s => (s === 'w' ? 'b' : 'w');
  const KN = [[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]];
  const DIAG = [[1,1],[1,-1],[-1,1],[-1,-1]], ORTH = [[1,0],[-1,0],[0,1],[0,-1]];

  const chess = {
    W: 8, H: 8,
    start() {
      const b = 'rnbqkbnr' + 'p'.repeat(8) + '.'.repeat(32) + 'P'.repeat(8) + 'RNBQKBNR';
      return { b: [...b].map(c => c === '.' ? '' : c), turn: 'w', castle: 'KQkq', ep: -1, half: 0, full: 1 };
    },
    positionKey(s) {
      // An en-passant target distinguishes positions only if a legal EP capture exists.
      const epAvailable = s.ep >= 0 && this.pseudo(s).some(m => m.ep && !this.inCheck(this.apply(s,m),s.turn));
      return s.b.map(p => p || '.').join('') + '|' + s.turn + '|' + (s.castle || '-') + '|' + (epAvailable ? s.ep : '-');
    },
    attacked(b, sq, by) {
      if (sq < 0) return true;
      const x = sq % 8, y = sq >> 3;
      const at = (i,j) => i >= 0 && i < 8 && j >= 0 && j < 8 ? b[j * 8 + i] : null;
      const is = (p,t) => p && side(p) === by && t.includes(p.toLowerCase());
      const py = by === 'w' ? 1 : -1;
      if (is(at(x-1,y+py),'p') || is(at(x+1,y+py),'p')) return true;
      if (KN.some(([dx,dy]) => is(at(x+dx,y+dy),'n'))) return true;
      if ([...DIAG,...ORTH].some(([dx,dy]) => is(at(x+dx,y+dy),'k'))) return true;
      for (const [dirs, types] of [[DIAG,'bq'],[ORTH,'rq']]) for (const [dx,dy] of dirs) {
        for (let i=x+dx,j=y+dy; at(i,j)!==null; i+=dx,j+=dy) {
          const p=at(i,j); if (p) { if (is(p,types)) return true; break; }
        }
      }
      return false;
    },
    inCheck(s, who) { return this.attacked(s.b, s.b.indexOf(who === 'w' ? 'K' : 'k'), other(who)); },
    pseudo(s) {
      const b=s.b, me=s.turn, out=[];
      const inb=(x,y)=>x>=0&&x<8&&y>=0&&y<8;
      for(let from=0;from<64;from++) {
        const p=b[from]; if(side(p)!==me) continue;
        const x=from%8,y=from>>3,t=p.toLowerCase();
        const push=(i,j,extra)=>out.push(Object.assign({from,to:j*8+i},extra||{}));
        if(t==='p') {
          const d=me==='w'?-1:1, last=me==='w'?0:7, home=me==='w'?6:1;
          const add=(i,j,extra)=>j===last?['q','r','b','n'].forEach(pr=>push(i,j,Object.assign({promo:pr},extra||{}))):push(i,j,extra);
          if(inb(x,y+d)&&!b[(y+d)*8+x]) { add(x,y+d); if(y===home&&!b[(y+2*d)*8+x]) push(x,y+2*d,{dbl:true}); }
          for(const dx of [-1,1]) {
            if(!inb(x+dx,y+d)) continue;
            const to=(y+d)*8+x+dx;
            if(b[to]&&side(b[to])!==me) add(x+dx,y+d);
            else if(to===s.ep) push(x+dx,y+d,{ep:true});
          }
          continue;
        }
        const step=t==='n'?KN:t==='k'?[...DIAG,...ORTH]:null;
        if(step) step.forEach(([dx,dy])=>{if(inb(x+dx,y+dy)&&side(b[(y+dy)*8+x+dx])!==me)push(x+dx,y+dy);});
        else for(const [dx,dy] of (t==='b'?DIAG:t==='r'?ORTH:[...DIAG,...ORTH])) {
          for(let i=x+dx,j=y+dy;inb(i,j);i+=dx,j+=dy) {
            const q=b[j*8+i]; if(side(q)===me) break; push(i,j); if(q) break;
          }
        }
        if(t==='k') {
          const r=me==='w'?7:0, base=r*8, foe=other(me);
          const kingRook=me==='w'?'R':'r', king=me==='w'?'K':'k';
          if(from===base+4&&p===king&&!this.attacked(b,from,foe)) {
            if((s.castle||'').includes(me==='w'?'K':'k')&&b[base+7]===kingRook&&!b[base+5]&&!b[base+6]&&!this.attacked(b,base+5,foe)&&!this.attacked(b,base+6,foe)) push(6,r,{rook:[base+7,base+5]});
            if((s.castle||'').includes(me==='w'?'Q':'q')&&b[base]===kingRook&&!b[base+1]&&!b[base+2]&&!b[base+3]&&!this.attacked(b,base+3,foe)&&!this.attacked(b,base+2,foe)) push(2,r,{rook:[base,base+3]});
          }
        }
      }
      return out;
    },
    apply(s,m) {
      const b=s.b.slice(), p=b[m.from], cap=b[m.to];
      b[m.to]=m.promo?(s.turn==='w'?m.promo.toUpperCase():m.promo):p; b[m.from]='';
      if(m.ep) b[m.to+(s.turn==='w'?8:-8)]='';
      if(m.rook){b[m.rook[1]]=b[m.rook[0]];b[m.rook[0]]='';}
      let castle=s.castle||''; const drop=c=>{castle=castle.replace(c,'');};
      if(p==='K'){drop('K');drop('Q');} if(p==='k'){drop('k');drop('q');}
      for(const [sq,c] of [[63,'K'],[56,'Q'],[7,'k'],[0,'q']]) if(m.from===sq||m.to===sq) drop(c);
      return {b,turn:other(s.turn),castle,ep:m.dbl?(m.from+m.to)/2:-1,half:p.toLowerCase()==='p'||cap||m.ep?0:(s.half||0)+1,full:(s.full||1)+(s.turn==='b'?1:0)};
    },
    legal(s) { const enemyKing=s.b.indexOf(s.turn==='w'?'k':'K'); return this.pseudo(s).filter(m => m.to!==enemyKing && !this.inCheck(this.apply(s,m),s.turn)); },
    insufficient(s) {
      const pieces=s.b.filter(Boolean), non=pieces.filter(p=>p.toLowerCase()!=='k');
      if(!non.length) return true;
      if(non.length===1 && 'bn'.includes(non[0].toLowerCase())) return true;
      if(non.every(p=>p.toLowerCase()==='b')) {
        const colors=s.b.map((p,i)=>p&&p.toLowerCase()==='b'?(i%8+(i>>3))%2:null).filter(v=>v!==null);
        if(colors.length && colors.every(v=>v===colors[0])) return true;
      }
      // Under FIDE dead-position logic, K+2N vs K is not automatically drawn:
      // a legal mate position can still arise if the defender cooperates.
      return false;
    },
    canClaimDraw(s, counts) {
      const key=this.positionKey(s);
      return (s.half||0)>=100 || (counts && Number(counts[key]||0)>=3);
    },
    result(s, counts) {
      const legal=this.legal(s);
      if(!legal.length) return this.inCheck(s,s.turn)?{winner:other(s.turn),why:'Chiếu hết'}:{winner:'',why:'Hết nước đi (hòa)'};
      const key=this.positionKey(s);
      if(Number(counts?.[key]||0)>=5) return {winner:'',why:'Hòa tự động: lặp vị trí 5 lần'};
      if((s.half||0)>=150) return {winner:'',why:'Hòa tự động theo luật 75 nước'};
      if(this.insufficient(s)) return {winner:'',why:'Hòa do không đủ quân chiếu hết'};
      return null;
    }
  };

  const xiangqi = {
    W:9,H:10,
    start() {
      const rows=['rheakaehr','.........','.c.....c.','p.p.p.p.p','.........','.........','P.P.P.P.P','.C.....C.','.........','RHEAKAEHR'];
      return {b:[...rows.join('')].map(c=>c==='.'?'':c),turn:'w'};
    },
    positionKey(s){return s.b.map(p=>p||'.').join('')+'|'+s.turn;},
    pseudo(s,who) {
      const b=s.b,me=who||s.turn,out=[]; const inb=(x,y)=>x>=0&&x<9&&y>=0&&y<10; const at=(x,y)=>inb(x,y)?b[y*9+x]:null;
      const palace=(x,y)=>x>=3&&x<=5&&(me==='w'?y>=7:y<=2); const own=(y)=>me==='w'?y>=5:y<=4;
      for(let from=0;from<90;from++) {
        const p=b[from]; if(side(p)!==me)continue;
        const x=from%9,y=Math.floor(from/9),t=p.toLowerCase();
        const push=(i,j)=>{if(inb(i,j)&&side(at(i,j))!==me)out.push({from,to:j*9+i});};
        if(t==='k') ORTH.forEach(([dx,dy])=>{if(palace(x+dx,y+dy))push(x+dx,y+dy);});
        else if(t==='a') DIAG.forEach(([dx,dy])=>{if(palace(x+dx,y+dy))push(x+dx,y+dy);});
        else if(t==='e') DIAG.forEach(([dx,dy])=>{const i=x+2*dx,j=y+2*dy;if(inb(i,j)&&own(j)&&!at(x+dx,y+dy))push(i,j);});
        else if(t==='h') KN.forEach(([dx,dy])=>{const lx=x+(Math.abs(dx)===2?dx/2:0),ly=y+(Math.abs(dy)===2?dy/2:0);if(inb(x+dx,y+dy)&&!at(lx,ly))push(x+dx,y+dy);});
        else if(t==='p') {push(x,y+(me==='w'?-1:1));if(!own(y)){push(x-1,y);push(x+1,y);}}
        else for(const [dx,dy] of ORTH) {
          let screen=false;
          for(let i=x+dx,j=y+dy;inb(i,j);i+=dx,j+=dy) {
            const q=at(i,j);
            if(t==='r'){push(i,j);if(q)break;}
            else if(!screen){if(q)screen=true;else push(i,j);}
            else if(q){push(i,j);break;}
          }
        }
      }
      return out;
    },
    inCheck(s,who) {
      const k=s.b.indexOf(who==='w'?'K':'k'), ek=s.b.indexOf(who==='w'?'k':'K');
      if(k<0||ek<0)return true;
      if(k%9===ek%9) {let clear=true;for(let i=Math.min(k,ek)+9;i<Math.max(k,ek);i+=9)if(s.b[i]){clear=false;break;}if(clear)return true;}
      return this.pseudo(s,other(who)).some(m=>m.to===k);
    },
    apply(s,m){const b=s.b.slice();b[m.to]=b[m.from];b[m.from]='';return {b,turn:other(s.turn)};},
    legal(s){
      const enemyGeneral=s.b.indexOf(s.turn==='w'?'k':'K');
      return this.pseudo(s).filter(m=>m.to!==enemyGeneral&&!this.inCheck(this.apply(s,m),s.turn));
    },
    result(s,counts,history) {
      const legal=this.legal(s);
      if(!legal.length)return {winner:other(s.turn),why:this.inCheck(s,s.turn)?'Chiếu bí':'Hết nước đi'};
      const key=this.positionKey(s), arr=history?.positionHistory||[];
      const occurrences=[]; for(let i=0;i<arr.length;i++)if(arr[i]===key)occurrences.push(i);
      if(occurrences.length>=3) {
        const start=occurrences[occurrences.length-2], end=arr.length-1, moves=(history?.moveHistory||[]).slice(start,end);
        const checkers=['w','b'].filter(color=>{const ownMoves=moves.filter(m=>m.side===color);return ownMoves.length>0&&ownMoves.every(m=>m.gaveCheck);});
        if(checkers.length===1)return {winner:other(checkers[0]),why:'Thua do lặp chiếu liên tục'};
        return {winner:'',why:'Hòa do lặp lại vị trí'};
      }
      return null;
    }
  };

  // Both UI layers call G.chess.side(piece) / G.xiangqi.side(piece).
  // Export the shared side helper on each engine so Xiangqi pieces render correctly.
  chess.side = side;
  xiangqi.side = side;



  // Card id = suit * 13 + rankOffset; suits ♠ ♣ ♦ ♥, ranks 3..A,2.
  const cardRank = id => Number(id) % 13 + 3;
  const cardSuit = id => Math.floor(Number(id) / 13);
  const cardText = id => {
    const r=cardRank(id), s=['♠','♣','♦','♥'][cardSuit(id)]||'';
    return `${r<=10?r:r===11?'J':r===12?'Q':r===13?'K':r===14?'A':'2'}${s}`;
  };
  const shuffledDeck = (rng, openingHandSize = 0) => {
    const a=Array.from({length:52},(_,i)=>i);
    const random=typeof rng==='function'?rng:()=>{
      if(typeof crypto!=='undefined'&&crypto.getRandomValues){const b=new Uint32Array(1);crypto.getRandomValues(b);return b[0]/4294967296;}
      return Math.random();
    };
    for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}
    // A required opening card must be in a uniformly selected dealt slot.
    const opener = a.indexOf(0);
    if (openingHandSize && opener >= openingHandSize) {
      const slot = Math.floor(random() * openingHandSize);
      [a[opener],a[slot]] = [a[slot],a[opener]];
    }
    return a;
  };
  const cardScore = id => {const r=cardRank(id);return r===14?1:r===15?2:r;};
  const nextSeat = (players, seat) => players[(players.indexOf(seat)+1)%players.length];
  const seatAfter = (players, seat) => nextSeat(players,seat);
  const sortedRanks = cards => cards.map(cardRank).sort((a,b)=>a-b);
  const classifySam = cards => {
    if(!Array.isArray(cards)||!cards.length)return null;
    const ids=[...cards].map(Number);
    if(new Set(ids).size!==ids.length||ids.some(x=>!Number.isInteger(x)||x<0||x>51))return null;
    const ranks=ids.map(cardRank), suits=ids.map(cardSuit), sorted=[...ranks].sort((a,b)=>a-b);
    const same=sorted.every(r=>r===sorted[0]);
    if(ids.length===1)return {type:'single',size:1,rank:sorted[0],suit:suits[0]};
    if(ids.length===2&&same)return {type:'pair',size:2,rank:sorted[0],topSuit:Math.max(...suits)};
    if(ids.length===3&&same)return {type:'triple',size:3,rank:sorted[0]};
    if(ids.length===4&&same)return {type:'four',size:4,rank:sorted[0]};
    // In Sâm lốc a straight has at least 3 consecutive ranks and never contains 2.
    if(ids.length>=3&&new Set(sorted).size===ids.length&&sorted.every(r=>r<=14)&&sorted.every((r,i)=>i===0||r===sorted[i-1]+1))
      return {type:'straight',size:ids.length,rank:sorted[sorted.length-1]};
    return null;
  };
  const beatsSam = (next, prev) => {
    if(!next)return false; if(!prev)return true;
    // Tứ quý beats a single 2; larger tứ quý beats smaller tứ quý.
    if(next.type==='four'&&prev.type==='single'&&prev.rank===15)return true;
    if(next.type!==prev.type||next.size!==prev.size)return false;
    if(next.rank!==prev.rank)return next.rank>prev.rank;
    if(next.type==='single')return next.suit>prev.suit;
    if(next.type==='pair')return next.topSuit>prev.topSuit;
    return false;
  };
  const samWhiteWin = hand => {
    if(hand.length!==10)return '';
    const counts={}; hand.forEach(c=>counts[cardRank(c)]=(counts[cardRank(c)]||0)+1);
    if(counts[15]===4)return 'Tứ quý 2 · tới trắng';
    if(Object.values(counts).filter(n=>n===2).length===5)return 'Năm đôi · tới trắng';
    const ranks=sortedRanks(hand);
    if(ranks[0]<=14&&ranks[ranks.length-1]<=14&&new Set(ranks).size===10&&ranks.every((r,i)=>i===0||r===ranks[i-1]+1))return 'Sảnh rồng · tới trắng';
    const colors=new Set(hand.map(c=>cardSuit(c)<2?'đen':'đỏ'));
    if(colors.size===1)return 'Mười lá đồng màu · tới trắng';
    return '';
  };
  const samPenalty = hand => hand.reduce((sum,c)=>sum+(cardRank(c)===15?15:cardRank(c)===14?10:cardRank(c)>=11?10:1),0);
  const samloc = {
    start(players,rng){
      const seats=players.slice(0,4),deck=shuffledDeck(rng,seats.length*10),hands={};
      seats.forEach(s=>hands[s]=deck.splice(0,10));
      const starter=seats.find(s=>hands[s].includes(0))||seats[0];
      const state={players:seats,hands,turn:starter,trick:null,passed:[],lastPlayer:null,firstMove:true,moveHistory:[],winner:null,samCaller:null,samBlocked:false,samBlocker:null,handCounts:Object.fromEntries(seats.map(s=>[s,hands[s].length]))};
      // Tới trắng is checked for every dealt hand, not only the 3♠ starter.
      const whiteSeat=seats.find(s=>samWhiteWin(hands[s]));
      if(whiteSeat){state.winner=whiteSeat;state.result={winner:whiteSeat,winners:[whiteSeat],why:samWhiteWin(hands[whiteSeat]),kind:'white_win',penalties:seats.filter(s=>s!==whiteSeat).map(s=>({seat:s,points:samPenalty(hands[s])}))};}
      return state;
    },
    action(state,seat,action){
      if(!state||state.turn!==seat||!state.players.includes(seat)||state.winner)return {error:'not_turn'};
      const out=JSON.parse(JSON.stringify(state)), hand=out.hands[seat]||[];
      if(action?.type==='declare_sam'){
        if(!out.firstMove||out.samCaller)return {error:'cannot_declare_sam'};
        if(!hand.includes(0))return {error:'sam_caller_must_hold_three_spades'};
        out.samCaller=seat;out.moveHistory.push({seat,type:'declare_sam',at:Date.now()});
      } else if(action?.type==='pass'){
        if(!out.trick||out.lastPlayer===seat||out.passed.includes(seat))return {error:'cannot_pass'};
        out.passed=[...out.passed,seat];out.moveHistory.push({seat,type:'pass',at:Date.now()});
        if(out.passed.length>=out.players.length-1){out.turn=out.lastPlayer;out.trick=null;out.passed=[];out.lastPlayer=null;}
        else out.turn=nextSeat(out.players,seat);
      } else if(action?.type==='play'){
        const cards=(action.cards||[]).map(Number), group=classifySam(cards);
        if(!group||cards.some(c=>!hand.includes(c)))return {error:'invalid_cards'};
        if(out.firstMove&&!cards.includes(0))return {error:'must_play_three_spades'};
        if(cards.length===1&&cardRank(cards[0])===15&&hand.length===1)return {error:'cannot_finish_with_two'};
        const prev=out.trick?.group||null;if(!beatsSam(group,prev))return {error:'not_beating'};
        if(out.samCaller&&seat!==out.samCaller&&!out.samBlocked){out.samBlocked=true;out.samBlocker=seat;}
        out.hands[seat]=hand.filter(c=>!cards.includes(c));out.trick={cards,group};out.lastPlayer=seat;out.passed=[];out.firstMove=false;
        out.moveHistory.push({seat,type:'play',cards,at:Date.now()});
        if(!out.hands[seat].length){
          out.winner=seat;
          const successfulSam=out.samCaller===seat&&!out.samBlocked;
          const failedSam=!!out.samCaller&&out.samBlocked;
          out.result={winner:seat,winners:[seat],why:successfulSam?'Báo Sâm thành công':failedSam?`Báo Sâm bị chặn bởi ${out.samBlocker}`:`${seat} đã đánh hết bài`,kind:successfulSam?'sam_success':failedSam?'sam_failed':'normal',samCaller:out.samCaller,samBlocked:out.samBlocked,samBlocker:out.samBlocker,samPenalty:failedSam?{seat:out.samCaller,paidTo:out.samBlocker,points:20}:null,penalties:out.players.filter(s=>s!==seat).map(s=>({seat:s,points:samPenalty(out.hands[s])}))};
        } else out.turn=nextSeat(out.players,seat);
      } else return {error:'invalid_action'};
      out.handCounts=Object.fromEntries(out.players.map(s=>[s,out.hands[s].length]));
      return {state:out,result:out.result||null};
    },
    classify:classifySam,beats:beatsSam,whiteWin:samWhiteWin,penalty:samPenalty,cardText,cardRank,cardSuit
  };

  const isPhomMeld = cards => {
    if(!Array.isArray(cards)||cards.length<3||cards.length>13||new Set(cards).size!==cards.length)return false;
    const ranks=cards.map(cardRank), suits=cards.map(cardSuit);
    // A set can contain three or four cards of the same rank, one per suit.
    if(cards.length<=4&&ranks.every(r=>r===ranks[0])&&new Set(suits).size===cards.length)return true;
    // A suited sequence may be longer than four cards. Ace may be low (A-2-3)
    // or high (Q-K-A), but K-A-2 is not a valid wrap-around sequence.
    if(new Set(suits).size===1&&new Set(ranks).size===ranks.length){
      const highAces=ranks.map(r=>r===15?2:r).sort((a,b)=>a-b);
      const lowAces=ranks.map(r=>r===14?1:r===15?2:r).sort((a,b)=>a-b);
      const run=a=>a.every((v,i)=>i===0||v===a[i-1]+1);
      if(run(highAces)||run(lowAces))return true;
    }
    return false;
  };
  const phomScore = cards => {
    const n=cards.length, full=(1<<n)-1, total=cards.reduce((a,c)=>a+cardScore(c),0), melds=[];
    for(let mask=1;mask<=full;mask++){
      const subset=[];for(let i=0;i<n;i++)if(mask&(1<<i))subset.push(cards[i]);
      if(isPhomMeld(subset))melds.push({mask,cards:subset,score:subset.reduce((a,c)=>a+cardScore(c),0)});
    }
    const memo=new Map();
    function best(mask){
      if(!mask)return {value:0,groups:[]};
      if(memo.has(mask))return memo.get(mask);
      let bit=mask&-mask, chosen=best(mask^bit), answer={value:chosen.value,groups:chosen.groups};
      for(const g of melds){if((g.mask&bit)&&((g.mask&mask)===g.mask)){
        const rest=best(mask^g.mask), candidate={value:rest.value+g.score,groups:[g.cards,...rest.groups]};
        if(candidate.value>answer.value||(candidate.value===answer.value&&candidate.groups.flat().length>answer.groups.flat().length))answer=candidate;
      }}
      memo.set(mask,answer);return answer;
    }
    const bestResult=best(full), used=bestResult.groups.flat();
    return {deadwood:total-bestResult.value,melds:bestResult.groups,usedCards:used,deadwoodCards:cards.filter(c=>!used.includes(c))};
  };
  const canEatDiscard = (hand,card) => hand.some((a,i)=>hand.some((b,j)=>j>i&&isPhomMeld([a,b,card])));
  const canLayoff = (meld,card) => isPhomMeld([...meld,card]);
  const finishPhomRound = out => {
    const scores=out.players.map(seat=>{
      const hand=out.hands[seat]||[], details=phomScore(hand), penalty=Number(out.chotPenalty?.[seat]||0), mom=details.melds.length===0, deadwood=mom?1000+penalty:details.deadwood+penalty;
      return {seat,deadwood,rawDeadwood:details.deadwood,penalty,mom,melds:out.melds?.[seat]||details.melds,deadwoodCards:details.deadwoodCards};
    }).sort((a,b)=>a.deadwood-b.deadwood);
    const min=scores[0]?.deadwood??0, winners=scores.filter(s=>s.deadwood===min).map(s=>s.seat);
    out.scores=scores;out.winner=winners.length===1?winners[0]:null;out.phase='ended';
    out.result={winner:out.winner||'',winners,why:winners.length>1?`Hòa điểm Phỏm (${min} điểm)`:`${winners[0]} thắng Phỏm · ${min} điểm`,kind:'score',scores};
  };
  const phom = {
    start(players,rng){
      const seats=players.slice(0,4),deck=shuffledDeck(rng),hands={};
      seats.forEach((s,i)=>hands[s]=deck.splice(0,i===0?10:9));
      const first=seats[0], initialU=phomScore(hands[first]).deadwood===0;
      return {players:seats,hands,turn:first,stock:deck,stockCount:deck.length,discard:[],discardBy:[],firstTurn:true,drew:false,drawSource:null,roundTurns:0,maxTurns:seats.length*4,turnsTaken:Object.fromEntries(seats.map(s=>[s,0])),chotPenalty:Object.fromEntries(seats.map(s=>[s,0])),moveHistory:[],winner:initialU?first:null,phase:initialU?'ended':'playing',melds:{},shown:[],layoffPassed:[],handCounts:Object.fromEntries(seats.map(s=>[s,hands[s].length])),result:initialU?{winner:first,winners:[first],why:'Ù ngay sau khi chia bài',kind:'u'}:null};
    },
    action(state,seat,action){
      if(!state||state.turn!==seat||!state.players.includes(seat)||state.winner||state.phase==='ended')return {error:'not_turn'};
      const out=JSON.parse(JSON.stringify(state)),hand=out.hands[seat]||[];
      if(out.phase==='playing'){
        if(action?.type==='draw'){
          if(out.firstTurn||out.drew)return {error:'cannot_draw'};
          let card,discarder=null;
          if(action.source==='discard'){
            card=out.discard[out.discard.length-1];
            if(card===undefined)return {error:'no_cards'};
            if(!canEatDiscard(hand,card))return {error:'discard_does_not_form_phom'};
            out.discard.pop();discarder=out.discardBy.pop()||null;
            if((out.turnsTaken[seat]||0)>=3&&discarder)out.chotPenalty[discarder]=(out.chotPenalty[discarder]||0)+5;
          } else {
            card=out.stock.pop();if(card===undefined)return {error:'no_cards'};
          }
          out.hands[seat].push(card);out.drew=true;out.drawSource=action.source==='discard'?'discard':'stock';out.stockCount=out.stock.length;
          out.moveHistory.push({seat,type:'draw',source:out.drawSource,card,from:discarder||'',at:Date.now()});
          if(phomScore(out.hands[seat]).deadwood===0){out.winner=seat;out.phase='ended';out.result={winner:seat,winners:[seat],why:discarder?`${seat} Ù khi ăn bài của ${discarder} · đền ăn chốt`:`${seat} Ù · tất cả bài đều vào phỏm`,kind:'u',debtor:discarder||'',den:!!discarder};}
        } else if(action?.type==='discard'){
          if(!out.firstTurn&&!out.drew)return {error:'must_draw'};
          const card=Number(action.card);if(!hand.includes(card))return {error:'card_not_in_hand'};
          if(hand.length!==(out.firstTurn?10:10))return {error:'invalid_hand_size'};
          out.hands[seat]=hand.filter(c=>c!==card);out.discard.push(card);out.discardBy.push(seat);out.firstTurn=false;out.drew=false;out.drawSource=null;out.roundTurns++;out.turnsTaken[seat]=(out.turnsTaken[seat]||0)+1;out.stockCount=out.stock.length;
          out.moveHistory.push({seat,type:'discard',card,at:Date.now()});
          const scored=phomScore(out.hands[seat]);
          if(out.hands[seat].length===9&&scored.deadwood===0){out.winner=seat;out.phase='ended';out.result={winner:seat,winners:[seat],why:`${seat} Ù · không còn bài rác`,kind:'u'};}
          else if(out.roundTurns>=out.maxTurns||out.stock.length===0){
            out.phase='showdown';out.shown=[];out.melds={};out.turn=out.players[0];out.drew=false;
          } else out.turn=nextSeat(out.players,seat);
        } else return {error:'invalid_action'};
      } else if(out.phase==='showdown'){
        if(action?.type!=='show')return {error:'must_show_phom'};
        if(out.shown.includes(seat))return {error:'already_shown'};
        const detail=phomScore(hand);out.melds[seat]=detail.melds;out.shown.push(seat);
        out.moveHistory.push({seat,type:'show',melds:detail.melds,at:Date.now()});
        if(out.shown.length===out.players.length){out.phase='layoff';out.turn=out.players[0];out.layoffPassed=[];}
        else out.turn=out.players.find(s=>!out.shown.includes(s));
      } else if(out.phase==='layoff'){
        if(action?.type==='layoff'){
          const card=Number(action.card),target=String(action.target||''),index=Number(action.meldIndex);
          if(!hand.includes(card))return {error:'card_not_in_hand'};
          if(!phomScore(hand).deadwoodCards.includes(card))return {error:'cannot_send_phom_card'};
          if(!out.players.includes(target)||target===seat||!Array.isArray(out.melds[target])||!out.melds[target][index])return {error:'invalid_layoff_target'};
          const meld=out.melds[target][index];if(!canLayoff(meld,card))return {error:'card_does_not_fit_phom'};
          out.hands[seat]=hand.filter(c=>c!==card);out.melds[target][index].push(card);
          out.moveHistory.push({seat,type:'layoff',card,target,meldIndex:index,at:Date.now()});
          out.layoffPassed=[];
          // The current player may send more than one card before passing.
        } else if(action?.type==='pass_layoff'){
          if(!out.layoffPassed.includes(seat))out.layoffPassed.push(seat);
          out.moveHistory.push({seat,type:'pass_layoff',at:Date.now()});
          if(out.layoffPassed.length>=out.players.length){finishPhomRound(out);}
          else out.turn=nextSeat(out.players,seat);
        } else return {error:'invalid_action'};
      } else return {error:'invalid_phase'};
      out.handCounts=Object.fromEntries(out.players.map(s=>[s,out.hands[s].length]));
      return {state:out,result:out.result||null};
    },
    score:phomScore,isMeld:isPhomMeld,canEatDiscard,canLayoff,cardText,cardRank,cardSuit
  };

  root.PZGames={chess,xiangqi,samloc,phom,cardText,cardRank,cardSuit};
  if(typeof module!=='undefined')module.exports=root.PZGames;

})(typeof window!=='undefined'?window:globalThis);
