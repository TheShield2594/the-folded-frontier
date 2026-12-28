// Saves on the self-hosted server (issue #57): the game's side of server/save-server.mjs. Off until the player connects.
import {
  $,confirmTap,initAudio,last,loadCode,okUid,packLast,save,SIZES,toast,
  saveUid,
} from './game.js';

// ================= server saves =================
// When the page is served next to a save server (GET api/health answers), the title gets a Server worlds button. Once connected
// (a name, the instance password if it has one, and an optional PIN for the name), every save also goes to the server as
// <name>/<world id>.json: {ff: 1, uid, n, t, code}, where code is the same FF1: save code the pause menu makes, so a file from the
// server's volume can be pasted into any build. The browser's own save stays as the cache: with the server away the game plays on
// and the next save catches up. srv (localStorage, SRVK) keeps the connection and, per world id, rev (the server's revision this
// browser last saw), dirty (saved here since) and n (the stamps of the uploads tried since then, which tell our own upload
// apart from somebody else's when its answer never arrived). A write only goes in over the rev it knows, so the same world open in two
// places is caught: nothing more is sent until the player picks one, and the other is kept on the server as a second world.
const SRVK='folded-frontier-server';
const srv=Object.assign({on:false,player:'',pass:'',pin:'',w:{}},(()=>{try{return JSON.parse(localStorage.getItem(SRVK))||{};}catch(e){return {};}})());
if(!srv.w||typeof srv.w!=='object')srv.w={};
const keep=()=>{try{localStorage.setItem(SRVK,JSON.stringify(srv));}catch(e){}};
// st: '' nothing yet, 'ok' stored, 'busy', 'offline', 'auth' (refused), 'wait' (too many wrong PINs), 'full' (too large), 'clash' (changed elsewhere)
// auth: does the server have a password? null until it has said, and the sign-in form asks for one unless it said no
export const srvS={found:false,auth:null,st:'',t:0,worlds:[]};
const recOf=u=>srv.w[u]||(srv.w[u]={rev:'',dirty:0,n:[]});
class SrvErr extends Error{constructor(code,body){super(body&&body.error||'server error '+code);this.code=code;this.body=body||{};}}
async function api(path,o={},ms=20000){const h=Object.assign({},o.headers);if(srv.pass)h.Authorization='Bearer '+srv.pass;if(srv.pin)h['X-FF-Pin']=encodeURIComponent(srv.pin);
  const r=await fetch(new URL('api/'+path,document.baseURI),Object.assign({},o,{headers:h,cache:'no-store',signal:AbortSignal.timeout(ms)}));
  if(!r.ok)throw new SrvErr(r.status,await r.json().catch(()=>null));return r;}
const wpath=u=>`saves/${srv.player}/${u}`,revOf=r=>(r.headers.get('etag')||'').replace(/^W\//,'').replace(/"/g,'');
async function getWorld(u){const r=await api(wpath(u)),rev=revOf(r),d=await r.json();if(!d||typeof d.code!=='string')throw new Error('That file on the server is not a world.');return{rev,d};}
async function putWorld(u,body,rev){const r=await api(wpath(u),{method:'PUT',headers:Object.assign({'Content-Type':'application/json'},rev?{'If-Match':`"${rev}"`}:{'If-None-Match':'*'}),body:JSON.stringify(body)},60000);return(await r.json()).rev;}
const stamp=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
function setSt(s){if(s==='ok')srvS.t=Date.now();const was=srvS.st;srvS.st=s;if(s===was)return drawSrv();
  if(s==='offline'&&was!=='')toast('The server can\'t be reached. Your world is saved in this browser and will be sent once it is back.','bad');
  else if(s==='auth')toast('The server refused the save: check the name, password and PIN under Server.','bad');
  else if(s==='wait')toast('Too many wrong PINs were tried for this name. Your world is saved in this browser; the server takes saves again in a minute.','bad');
  else if(s==='full')toast('The server says this world is too large for it. It is still saved in this browser.','bad');
  else if(s==='clash')toast('This world was also played somewhere else. Pause and open Server to pick which one to keep.','bad');
  else if(s==='ok'&&was==='offline')toast('The server is back, and your world is safe on it.','good');drawSrv();}
const failSt=e=>setSt(e instanceof SrvErr?(e.code===401||e.code===403?'auth':e.code===413?'full':e.code===429?'wait':'offline'):'offline');

// ---- sending: one upload at a time, always of the newest save
let sendP=null,again=false;
// while disconnected a world the server knows is still marked, so signing in again sends it or finds the clash
export function srvSaved(){if(!last||!okUid(last.uid)||!srv.on&&!srv.w[last.uid])return;recOf(last.uid).dirty=1;keep();if(srv.on)srvSend();}
export function srvSend(){if(sendP){again=true;return sendP;}
  return sendP=(async()=>{do{again=false;await sendOnce();}while(again&&srvS.st==='ok');})().catch(e=>{console.warn('Server save:',e.message);failSt(e);}).finally(()=>{sendP=null;});}
async function sendOnce(){if(!srv.on||!last||last.bad||!okUid(last.uid))return;const L=last,u=L.uid,r=recOf(u);if(r.clash)return setSt('clash');setSt('busy');
  const code=await packLast(L);for(let k=0;k<3;k++){const n=stamp();r.n=r.n.slice(-9).concat(n);keep();
    try{r.rev=await putWorld(u,{ff:1,uid:u,n,t:Date.now(),code},r.rev);r.n=[n];if(last===L)r.dirty=0;keep();return setSt('ok');}
    catch(e){if(!(e instanceof SrvErr)||e.code!==409)throw e;
      if(!e.body.rev){r.rev='';keep();continue;} // taken off the server meanwhile: put it back
      if(await ours(u,r)){keep();continue;}r.clash=1;keep();return setSt('clash');}}
  throw new Error('the save kept changing on the server');}
// is the server's copy the last one this browser sent (its answer was lost)? Then its revision is ours
async function ours(u,r){if(!r.n.length)return false;const{rev,d}=await getWorld(u);if(!r.n.includes(d.n))return false;r.rev=rev;return true;}

// ---- at boot: is there a server, and does it hold a newer copy of this browser's world?
let bootP=null,newer=null;
// true/false when something answered, null when nothing did in time (a slow start, or a server that is away), which is asked again
async function health(){try{const d=await(await fetch(new URL('api/health',document.baseURI),{cache:'no-store',signal:AbortSignal.timeout(5000)})).json();const ok=!!d&&d.ok===true&&d.version>=2;if(ok)srvS.auth=!!d.auth;return ok;}catch(e){return e instanceof SyntaxError?false:null;}}
const showBtns=()=>{$('srvBtn').hidden=$('srv2Btn').hidden=!(srvS.found||srv.on);};
async function hello(tries){const h=await health();srvS.found=!!h;showBtns();if(h===null&&tries>0)setTimeout(()=>hello(tries-1),6000);
  if(!srv.on)return;if(!h){setSt('offline');return;}try{await srvCheck();}catch(e){failSt(e);}}
export function srvBoot(){return bootP||(bootP=/\.github\.io$/.test(location.hostname)?Promise.resolve():hello(5));}
async function srvCheck(){srvS.worlds=await(await api('saves/'+srv.player,{},4000)).json();newer=null;
  // a save from before worlds had ids: put the one it got on load into it (not a new save: the title screen moves the player and the clock)
  if(last&&!last.bad&&!okUid(last.uid))await saveUid();
  const u=last&&!last.bad&&last.uid;if(!okUid(u))return setSt('ok');
  const r=recOf(u),w=srvS.worlds.find(w=>w.world===u);
  if(w&&w.rev!==r.rev&&!await ours(u,r)){if(r.rev&&!r.dirty&&!r.clash)newer=u;else r.clash=1;}else r.clash=0;
  keep();if(r.clash)return setSt('clash');if(newer)return setSt('ok');if(!w||r.dirty){r.dirty=1;srvSend();}else setSt('ok');}
// Continue asks this first: null when the browser's save is the one to load (always without a server), else a promise of true
// when it loaded or showed something itself
export function srvContinue(){if(!srv.on||!bootP)return null;return bootP.then(async()=>{const u=last&&last.uid;
  if(u&&srv.w[u]&&srv.w[u].clash){openSrv();return true;}if(!u||newer!==u)return false;
  try{await takeWorld(u);toast('Welcome back! This is the newer copy from the server.','good');return true;}catch(e){if(e instanceof SrvErr||e instanceof TypeError||e.name==='TimeoutError')failSt(e);else toast(e.message,'bad');return false;}});}

// ---- loading, keeping both and removing
async function takeWorld(u){const{rev,d}=await getWorld(u);await loadCode(d.code,u);Object.assign(recOf(u),{rev,dirty:0,clash:0,n:d.n?[d.n]:[]});keep();newer=null;setSt('ok');await save();}
async function loadWorldFrom(u){const L=last;if(L&&!L.bad&&okUid(L.uid)&&L.uid!==u){const r=recOf(L.uid);
    // the browser holds one world, so the one in it has to be safe on the server before another takes its place
    if(!r.rev||r.dirty||r.clash){await srvSend();if(!r.rev||r.dirty||r.clash)throw new Error('The world in this browser is not safe on the server yet, so it was not replaced.');}}
  await takeWorld(u);}
const twin=u=>u.replace(/-[a-z0-9]{6}$/,'')+'-'+Math.random().toString(36).slice(2,8).padEnd(6,'0');
// a clash: mine true keeps this browser's world under its id, false the server's; the other stays on the server as a world of its own.
// False when the browser's world was kept but couldn't be sent yet (it stays dirty, so the next save sends it)
async function settle(mine){if(sendP)await sendP;const u=last.uid,r=recOf(u),t=twin(u),{rev,d}=await getWorld(u);
  if(mine){await putWorld(t,Object.assign({},d,{uid:t,n:stamp()}),'');r.rev=rev;r.clash=0;r.dirty=1;keep();await srvSend();return!r.dirty&&!r.clash;}
  else{await putWorld(t,{ff:1,uid:t,n:stamp(),t:Date.now(),code:await packLast(last)},'');await takeWorld(u);return true;}}

// ---- the Server worlds dialog (title and pause)
let busy=false,msg='';
const nameOf=u=>{const m=/^(.+)-([smlh])-[a-z0-9]{6}$/.exec(u);return m?{n:m[1],s:(SIZES[m[2]]||{}).name||''}:{n:u,s:''};};
const when=t=>new Date(t).toLocaleString([],{dateStyle:'medium',timeStyle:'short'});
function drawSrv(){const L=$('srvLine'),r=last&&srv.w[last.uid];L.hidden=!srv.on;
  L.textContent={ok:srvS.t?`Saved on the server at ${new Date(srvS.t).toLocaleTimeString([],{timeStyle:'short'})}.`:'Connected to the server.',busy:'Sending to the server…',offline:'Server away. Saved in this browser only.',auth:'The server refused the save. Open Server to check your sign-in.',wait:'Too many wrong PINs. The server takes saves again in a minute.',full:'Too large for the server. Saved in this browser only.',clash:'Also played somewhere else. Open Server to pick one.'}[srvS.st]||'';
  if($('srvBox').hidden)return;$('srvForm').hidden=srv.on;$('srvPassRow').hidden=$('srvPass').hidden=srvS.auth===false;$('srvIn').hidden=!srv.on;$('srvConf').hidden=!(srv.on&&r&&r.clash);
  $('srvGo').hidden=srv.on;$('srvOff').hidden=!srv.on;$('srvWho').textContent=srv.player;$('srvMsg').textContent=busy?'One moment…':msg||(srv.on&&$('srvConf').hidden?L.textContent:'');
  const ul=$('srvList');ul.textContent='';for(const w of srv.on?srvS.worlds:[]){const o=nameOf(w.world),here=last&&last.uid===w.world,li=document.createElement('div');li.className='srvRow';
    const t=document.createElement('div'),b=document.createElement('b'),s=document.createElement('small');b.textContent=o.n;s.textContent=[o.s,when(w.mtime),here?'in this browser':''].filter(Boolean).join(' · ');t.append(b,s);li.append(t);
    const btn=(x,f,g)=>{const e=document.createElement('button');e.type='button';e.textContent=x;if(g)e.className='ghost';e.setAttribute('aria-label',x+' '+o.n);e.addEventListener('click',()=>f(e));li.append(e);};
    if(!here){btn('Load',()=>run(async()=>{await loadWorldFrom(w.world);$('srvBox').hidden=true;toast('World loaded from the server!','gold');}));btn('Remove',e=>confirmTap(e,()=>run(async()=>{await api(wpath(w.world),{method:'DELETE'});delete srv.w[w.world];keep();await list();msg='Removed. The server keeps a copy in its trash folder.';})),1);}ul.append(li);}
  for(const b of $('srvBox').querySelectorAll('button:not(#srvClose),input'))b.disabled=busy;
  if(srv.on&&!srvS.worlds.length&&!busy)ul.textContent='No worlds on the server yet. Yours goes there the next time it saves.';}
async function list(){srvS.worlds=await(await api('saves/'+srv.player)).json();}
const say4=e=>e instanceof SrvErr?({401:'The server asks for its password, or that one is wrong.',403:'That name has a PIN, and this isn\'t it.',404:'That world is no longer on the server.',409:'That world just changed on the server. Try again.',413:'The server says this world is too large.',429:'Too many wrong PINs. Wait a minute and try again.'}[e.code]||'The server ran into a problem.'):e.name==='TimeoutError'||e instanceof TypeError?'The server can\'t be reached.':e.message;
async function run(f){if(busy)return;busy=true;msg='';drawSrv();try{await f();}catch(e){console.warn('Server saves:',e.message);msg=say4(e);}busy=false;drawSrv();}
export function openSrv(){msg='';$('srvName').value=srv.player;$('srvPass').value=srv.pass;$('srvPin').value=srv.pin;$('srvBox').hidden=false;drawSrv();if(srv.on)run(async()=>{if(sendP)await sendP;await list();});}
async function connect(){const player=$('srvName').value.trim(),pass=$('srvPass').value,pin=$('srvPin').value.trim();
  if(!/^[A-Za-z0-9_-]{1,64}$/.test(player))throw new Error('A name can use letters, numbers, - and _, with no spaces.');if(/[^\x20-\x7e]/.test(pass))throw new Error('That password has characters a server password can\'t have.');
  // the worlds' records stay until the sign-in worked, so a save made meanwhile is still marked
  const old=[srv.player,srv.pass,srv.pin];Object.assign(srv,{player,pass,pin});
  try{if(pin)await api(`players/${player}/pin`,{method:'POST'});await list();}catch(e){[srv.player,srv.pass,srv.pin]=old;keep();throw e;}
  if(player!==old[0])srv.w={};srv.on=true;srvS.st='';keep();await srvCheck();if(sendP)await sendP;await list();}
$('srvBtn').addEventListener('click',()=>{initAudio();openSrv();});$('srv2Btn').addEventListener('click',openSrv);
$('srvClose').addEventListener('click',()=>{$('srvBox').hidden=true;});
$('srvGo').addEventListener('click',()=>run(connect));
$('srvOff').addEventListener('click',()=>{srv.on=false;srv.pass=srv.pin='';srvS.worlds=[];srvS.st='';newer=null;keep();showBtns();msg='Disconnected. Your world stays in this browser and on the server.';drawSrv();});
$('srvMine').addEventListener('click',()=>run(async()=>{const sent=await settle(true);await list();msg=sent?'Kept this browser\'s world. The other one is in the list too.':'Kept this browser\'s world, but it could not be sent yet. The next save sends it.';}));
$('srvTheirs').addEventListener('click',()=>run(async()=>{await settle(false);$('srvBox').hidden=true;toast('Loaded the server\'s world. The one from this browser is under Server worlds too.','gold');}));
for(const k of['srvName','srvPass','srvPin'])$(k).addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter')$('srvGo').click();else if(e.key==='Escape')$('srvClose').click();});
