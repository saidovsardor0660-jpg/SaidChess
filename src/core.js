export function elo(a,b,s){const d=Math.round(32*(s-1/(1+10**((b-a)/400))));return [a+d,b-d]}
export function resultFor(chess){return chess.isCheckmate()?(chess.turn()==='w'?'b':'w'):chess.isDraw()?'draw':null}
export function timeLeft(g,now){const t={...g.clock};if(!g.result)t[g.turn]=Math.max(0,t[g.turn]-(now-g.at));return t}
export function pair(ids){const out=[];for(let i=0;i<ids.length;i+=2)out.push([ids[i],ids[i+1]||null]);return out}
