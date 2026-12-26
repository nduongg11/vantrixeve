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

  root.PZGames={chess,xiangqi};
  if(typeof module!=='undefined')module.exports=root.PZGames;
})(typeof window!=='undefined'?window:globalThis);
