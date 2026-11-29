import html from './index.html';

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const adjacent = (a,b) => Math.abs(Math.floor(a/5)-Math.floor(b/5))+Math.abs(a%5-b%5)===1;
export function mapWinner(body) {
  if (!body || !Array.isArray(body.cells) || body.cells.length !== 25 || body.cells.some(c=>c!=='X'&&c!=='Y') || (body.cells.filter(c=>c==='X').length!==12 && body.cells.join('')!=="XYYXYYXXYXXXYXYYXXXYYYYYY") || !Array.isArray(body.regions) || body.regions.length!==5) return null;
  const used=new Set(), wins={X:0,Y:0};
  for(const group of body.regions){
    if(!Array.isArray(group)||group.length!==5||group.some(i=>!Number.isInteger(i)||i<0||i>=25||used.has(i))||new Set(group).size!==5)return null;
    const seen=new Set([group[0]]),queue=[group[0]];
    while(queue.length){const a=queue.pop();for(const b of group)if(!seen.has(b)&&adjacent(a,b)){seen.add(b);queue.push(b)}}
    if(seen.size!==5)return null;
    group.forEach(i=>used.add(i));wins[group.filter(i=>body.cells[i]==='X').length>=3?'X':'Y']++;
  }
  return used.size===25?(wins.X>=3?'X':'Y'):null;
}

export class SharedResults {
  constructor(ctx){this.storage=ctx.storage}
  async fetch(request){
    const path=new URL(request.url).pathname;
    if(request.method==='GET')return json(await this.storage.get('totals')||{X:0,Y:0});
    let body;try{body=await request.json()}catch{return json({error:'Invalid JSON.'},400)}
    if(path==='/api/results/reset'){
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(body?.password||''))))).map(b=>b.toString(16).padStart(2,'0')).join('');
      // Only a password digest is stored in server code, never in the page.
      if(digest!=='55a7c34286d12385817c6512fc158c9fb937f0a582b261434610ef5a63d2283f')return json({error:'Incorrect password.'},403);
      await this.storage.put('totals',{X:0,Y:0});
      return json({X:0,Y:0});
    }
    const winner=mapWinner(body);
    if(!winner||typeof body.id!=='string'||!/^[a-f0-9-]{36}$/i.test(body.id))return json({error:'A complete valid map is required.'},400);
    const totals=await this.storage.transaction(async txn=>{
      const totals=await txn.get('totals')||{X:0,Y:0};
      // Retain receipts after a reset so retries cannot restore old results.
      if(!await txn.get('map:'+body.id)){totals[winner]++;await txn.put('map:'+body.id,true);await txn.put('totals',totals)}
      return totals;
    });
    return json(totals);
  }
}
export default {
  async fetch(request,env){
    const {pathname,origin}=new URL(request.url);
    if(pathname==='/api/results'||pathname==='/api/results/reset'){
      if(!((pathname==='/api/results'&&request.method==='GET')||request.method==='POST'))return json({error:'Method not allowed.'},405);
      if(pathname.endsWith('/reset')&&request.method!=='POST')return json({error:'Method not allowed.'},405);
      if(request.method==='POST'){
        if(request.headers.get('Origin')&&request.headers.get('Origin')!==origin)return json({error:'Origin not allowed.'},403);
        if(!request.headers.get('Content-Type')?.includes('application/json'))return json({error:'JSON required.'},415);
        if(Number(request.headers.get('Content-Length'))>8192)return json({error:'Request too large.'},413);
      }
      try{return await env.RESULTS.get(env.RESULTS.idFromName('global')).fetch(request)}catch{return json({error:'Results temporarily unavailable.'},503)}
    }
    if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405,headers:{Allow:'GET, HEAD'}});
    if(pathname!=='/'&&pathname!=='/index.html')return new Response('Not found',{status:404});
    return new Response(request.method==='HEAD'?null:html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin'}});
  }
};
