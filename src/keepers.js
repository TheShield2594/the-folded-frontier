// The keepers' failing seams: what a keeper's loose hold does to its region before you fight it, and how the region heals after.
import {
  BIO,biomeAt,burst,camera,chapterCard,clamp,emit,explored,H,idx,isNight,player,quests,rand,setTile,SFX,stat,surf,SPAWNX,SOLID,T,
  tiles,meta,toast,W,walls,partnerCheer,crops,boss,fireProj,hasBuff,hurtPlayer,randi,worldClock,
  TP,
} from './game.js';

// ================= keepers =================
// Each keeper has its own record in BIO, planned once per world (older saves on their next load; null once its boss is already
// beaten): seen (its card was shown), done 1 the boss is beaten, 2 healed. KEEP at the end of the file lists what each one does.
// They all keep the same rules: they only touch open air, small plants and the trees they were planned with, on natural ground with no
// placed wall, and healing only takes their own tiles back, so nothing is written into a player's build.
// ---- the King Slime (BIO.glue)
// The King Slime is the glue of the surface, and it is coming loose (docs/STORY.md): gel (T.GEL) wells up in the stretch of
// Paper Meadow nearest the town and creeps further every dawn. It slows whoever wades through it, brings slimes, and can be
// scraped up for the gel that a Gel Crown needs. Once the King is beaten the meadow waits for you to come back, then lets go
// from where you stand, and flowers come up where the gel was; it stays a calmer place by day.
// BIO.glue: x0/x1 the stretch, c its middle, r how far the gel reaches (deep over the inner GLUE_DEEP of it), seen (the card was shown), done;
// null when a world has no open meadow for it. Like the seasons, it only fills open air and small plants on natural ground
// with no placed wall, and only ever takes its own tiles back, so nothing is written into a player's build.
export const GLUE_MIN=11,GLUE_R=24,GLUE_STEP=6,GLUE_DEEP=.6,TOWN_R=42;
const COVER=new Set([T.AIR,T.TUFT,T.FLOWER,T.FLOWER2,T.DRIFT]),GELCOL=['#5aa7e0','#8fcaf0','#cfe8fa'];
const hash=x=>((x*2654435761)>>>0)%997/997;
// the cell just above the natural ground at column x if gel can lie there (or lies there now), else -1
function gelCell(x){for(let y=Math.min(H-3,surf[x]+12);y>Math.max(2,surf[x]-8);y--){const t=tiles[idx(x,y)];if(COVER.has(t)||t===T.GEL)continue;
  if(t!==T.GRASS&&t!==T.DIRT)return -1;const i=idx(x,y+1);return walls[i]<2&&(COVER.has(tiles[i])||tiles[i]===T.GEL)?y+1:-1;}return -1;}
const meadow=x=>x>5&&x<W-6&&Math.abs(x-SPAWNX-6)>=TOWN_R&&biomeAt(x,surf[x])==='forest';
// the stretch outside the town with the most open meadow (dungeons, ruins and lakes stand on some of it), nearer ones first
export function planGlue(){
  const n=new Int16Array(W+1);for(let x=0;x<W;x++)n[x+1]=n[x]+(meadow(x)&&gelCell(x)>0?1:0);let best=null;
  for(let c=8;c<W-8;c++){if(n[c+1]===n[c])continue;const x0=Math.max(4,c-GLUE_R),x1=Math.min(W-5,c+GLUE_R),k=n[x1+1]-n[x0],s=k-Math.abs(c-SPAWNX-6)*.25;if(k>=GLUE_MIN&&(!best||s>best.s))best={s,c,x0,x1};}
  return best&&{x0:best.x0,x1:best.x1,c:best.c,r:6,seen:0,done:0};}
// fills the stretch as far as the gel has crept; put(x, y, tile, meta) writes one cell
function spread(put){const g=BIO.glue;for(let x=Math.max(g.x0,g.c-g.r);x<=Math.min(g.x1,g.c+g.r);x++){const d=Math.abs(x-g.c);if(!meadow(x)||d>4&&hash(x)<.1)continue;const y=gelCell(x);if(y>0&&tiles[idx(x,y)]!==T.GEL)put(x,y,T.GEL,d<=GLUE_DEEP*g.r?1:0);else if(y>0&&d<=GLUE_DEEP*g.r&&!meta[idx(x,y)])put(x,y,T.GEL,1);}}
const raw=(x,y,t,m=0)=>{const i=idx(x,y);tiles[i]=t;meta[i]=m;if(t===T.CROP)crops.add(i);else crops.delete(i);};
// takes one column's gel back and leaves a plant in its place
function healCol(x,put){let n=0;for(let y=Math.min(H-2,surf[x]+13);y>Math.max(2,surf[x]-9);y--)if(tiles[idx(x,y)]===T.GEL){const h=hash(x*7+3);put(x,y,h<.3?T.FLOWER:h<.55?T.FLOWER2:h<.85?T.TUFT:T.AIR,0);n++;if(put===setTile){burst(x+.5,y+.4,GELCOL,5,2.5,{grav:-3,life:.9,bright:1});emit('petals',x+.5,y+1,{n:2});}}return n;}
export const inGlue=x=>{const g=BIO&&BIO.glue;return !!g&&!g.done&&Math.abs(x-g.c)<=g.r+3&&x>=g.x0-3&&x<=g.x1+3;};
export const calmMeadow=x=>{const g=BIO&&BIO.glue;return !!g&&g.done===2&&x>=g.x0&&x<=g.x1;};
const surfAt=x=>surf[clamp(Math.floor(x),0,W-1)];
const above=()=>player.y>surfAt(player.x)-6&&player.y<surfAt(player.x)+22;

// ---- the Great Crane (BIO.pine)
// It held the pine fold so tightly that its feathers turned sharp. The snowfield's pines lie creased flat (T.FLATP, meta = the
// height each stood at, which is the wood it gives), more of them each dawn out from the middle, and razor feathers come
// down the wind in gusts. Beaten, the pines stand back up. t: the columns of the trees it was planned with (a tree you grew is never
// touched), nw: bare spots of those still to get a pine (thin woods are filled up to one every PINE_GAP or so), c the middle, r how
// far the flattening reaches.
export const PINE_STEP=9,PINE_GAP=7;
const inSnow=x=>x>=BIO.snow[0]&&x<=BIO.snow[1];
// the bottom trunk cell of a tree standing on natural ground at column x, or the flat pine lying there, else -1
function treeAt(x){for(let y=Math.max(2,surf[x]-5);y<Math.min(H-14,surf[x]+9);y++){const t=tiles[idx(x,y)];if((t===T.TRUNK||t===T.FLATP)&&tiles[idx(x,y-1)]!==T.TRUNK&&walls[idx(x,y)]<2)return y;}return -1;}
function planPine(){const[a,b]=BIO.snow,t=[];for(let x=Math.max(3,a);x<=Math.min(W-4,b);x++)if(Math.abs(x-SPAWNX-6)>=TOWN_R){const y=treeAt(x);if(y>0&&tiles[idx(x,y+3)]===T.TRUNK)t.push(x);} // whole trees, not the stumps a dungeon left
  const nw=[];for(let x=Math.max(5,a+2);x<=Math.min(W-6,b-2);x++)if(Math.abs(x-SPAWNX-6)>=TOWN_R&&t.concat(nw).every(v=>Math.abs(v-x)>=PINE_GAP)&&snowSpot(x)>0)nw.push(x);t.push(...nw);const c=Math.round((a+b)/2);return{c,r:Math.round((b-a)*.22),t,nw,seen:0,done:0};}
// the cell above open, untouched snow with room for a young pine at column x, else -1
function snowSpot(x){for(let y=Math.min(H-14,surf[x]+6);y>surf[x]-5;y--){const t=tiles[idx(x,y)];if(t===T.AIR||t===T.BLOOM||t===T.DRIFT||t===T.TUFT)continue;if(t!==T.SNOW)return -1;
  for(let j=1;j<=8;j++){const i=idx(x,y+j);if(walls[i]>=2||j>1&&tiles[i]!==T.AIR)return -1;}return y+1;}return -1;}
function press(put){const k=BIO.pine;let n=0;k.nw=(k.nw||[]).filter(x=>{if(Math.abs(x-k.c)>k.r)return true;const y=snowSpot(x);if(y>0){put(x,y,T.FLATP,5+Math.floor(hash(x)*4));n++;}return false;});
  for(const x of k.t){if(Math.abs(x-k.c)>k.r)continue;const y=treeAt(x);if(y<0||tiles[idx(x,y)]!==T.TRUNK)continue;let h=0;while(tiles[idx(x,y+h)]===T.TRUNK&&walls[idx(x,y+h)]<2)h++;if(tiles[idx(x,y+h)]===T.TRUNK)continue;for(let j=1;j<h;j++)put(x,y+j,T.AIR,0);put(x,y,T.FLATP,Math.min(15,h));n++;}return n;}
// a flat pine stands up again, as tall as there is room for (it stays down where something was built over it)
function stand(x,put){if(!BIO.pine.t.includes(x))return 0;const y=treeAt(x);if(y<0||tiles[idx(x,y)]!==T.FLATP)return 0;const h=meta[idx(x,y)]||6;let n=1;while(n<h&&tiles[idx(x,y+n)]===T.AIR&&walls[idx(x,y+n)]<2)n++;if(n<3)return 0;
  for(let j=0;j<n;j++)put(x,y+j,T.TRUNK,j===n-1?3:0);if(put===setTile){burst(x+.5,y+n,['#fbf8f0','#e6f1f7','#3f7a5b'],16,4,{grav:5,life:.9,up:2});burst(x+.5,y+.3,['#fbf8f0','#e6f1f7'],8,3,{grav:6});SFX.rustle(.25,.5);}return 1;}
// a gust: the wind picks up on one side, then a few feathers fly low across the snow. Hills and walls stop them; a shield parries them.
let gust=null,gustT=6;
function pineTick(dt){const p=player;if(!inSnow(p.x)||!above()||boss||walls[idx(Math.floor(p.x),Math.floor(p.y+1))]>=2){gust=null;return;}
  if(!gust){if((gustT-=dt)<=0){gustT=rand(13,22);gust={s:Math.random()<.5?-1:1,t:1.2,n:quests.king?5:3};SFX.rustle(.5,.5);}return;}
  gust.t-=dt;const s=gust.s;if(Math.random()<dt*30)emit('dustSnow',p.x+s*rand(4,16),p.y+rand(.5,5),{n:1,spd:.5,grav:.5,life:.8});
  if(gust.t<=0){const x=p.x+s*17,y=Math.max(p.y+rand(.4,2.6),surfAt(x)+1.6);fireProj('feather',x,y,-s*13,rand(-.4,.2),quests.king?14:9,{hostile:true});SFX.swing();gust.t=.32;if(--gust.n<=0)gust=null;}}

// ---- the Inkwell Leviathan (BIO.tide)
// It kept the lake calm. Now the ink stands up out of the water in pillars (T.TIDE over the water line, c: [column, full height]
// two wide), higher each dawn (r), and they carry a swimmer up and throw them out of the top (p.inTide in gameplay.js). Now and
// then one spits ink. T.TIDE is its own tile because ink near the player flows (simLiquids). Beaten, they fall back and the lake lies still.
export const TIDE_MAX=9;
const tideFree=(x,h)=>{for(let y=BIO.lake[2]+1;y<=BIO.lake[2]+h+1;y++){const i=idx(x,y);if(walls[i]||tiles[i]!==T.AIR&&tiles[i]!==T.TIDE)return false;}return true;};
function planTide(){const[lx,lw,wl]=BIO.lake,c=[];if(wl+TIDE_MAX+4>=H)return null;for(let x=lx-lw+3;x<lx+lw-3;x+=5+Math.floor(hash(x)*3)){const h=4+Math.floor(hash(x*5+1)*(TIDE_MAX-3));if([x,x+1].every(v=>tiles[idx(v,wl)]===T.INK&&tiles[idx(v,wl-1)]===T.INK&&tideFree(v,h)))c.push([x,h]);}return c.length?{c,r:4,seen:0,done:0}:null;}
function swell(put){const k=BIO.tide,wl=BIO.lake[2];let n=0;for(const[x0,h0]of k.c)for(const x of[x0,x0+1]){const h=Math.min(h0,k.r);if(!TP[tiles[idx(x,wl)]].liq||!tideFree(x,h))continue;
  for(let y=wl+1;y<=wl+h;y++)if(tiles[idx(x,y)]!==T.TIDE){put(x,y,T.TIDE,0);n++;}}return n;}
function settle(x,put){const wl=BIO.lake[2];if(!BIO.tide.c.some(c=>x===c[0]||x===c[0]+1))return 0;let n=0;for(let y=wl+TIDE_MAX;y>wl;y--){if(tiles[idx(x,y)]!==T.TIDE)continue;put(x,y,T.AIR,0);n++;if(put===setTile)emit('splashInk',x+.5,y+.5,{n:3});}
  if(n&&put===setTile)SFX.land('ink',.7);return n;}
// the lake's bed is far below its water, so the ground line that above() goes by doesn't work here
const atLake=r=>Math.abs(player.x-BIO.lake[0])<BIO.lake[1]+r&&player.y>BIO.lake[2]-14&&player.y<BIO.lake[2]+24;
let spitT=5,spit=null;
function tideTick(dt){const p=player,k=BIO.tide,wl=BIO.lake[2];if(!atLake(16)){spit=null;return;}
  const top=x=>{let y=wl;while(tiles[idx(x,y+1)]===T.TIDE)y++;return y;};
  if(Math.random()<dt*16){const x=pickC(k.c)[0]+rand(0,2),y=top(Math.floor(x));emit('ink',x,y+1,{n:1,spd:.4,grav:-5,life:1.4});}
  if(boss)return;if(!spit){if((spitT-=dt)<=0){spitT=rand(7,12);const near=k.c.filter(c=>Math.abs(c[0]-p.x)<14&&top(c[0])>wl);if(near.length)spit={x:pickC(near)[0],t:1};}return;}
  spit.t-=dt;const y=top(spit.x)+1;if(Math.random()<dt*40)emit('splashInk',spit.x+1,y,{n:1});
  if(spit.t<=0){for(const v of[-1,0,1])fireProj('inkglob',spit.x+1,y+.5,clamp((p.x-spit.x)*.7,-7,7)+v*2.2,9+rand(0,2),quests.crane?20:14,{hostile:true});SFX.bow();spit=null;}}
const pickC=a=>a[randi(0,a.length-1)];

// ---- the Charred Folio (BIO.burn)
// It held the instructions for every fold, and it is on fire. Creases have torn open along the underworld's floor (T.BTEAR), more
// each dawn, and breathe flame in turn: sparks, then a jet. Beaten, each one closes and an emberbloom opens there. t: [x, y] of
// every spot, in the order they open; r how many are open.
const BT=4.4,BT_WARN=2.6,BT_FIRE=3.4;
function planBurn(){const t=[];let last=-9;for(let x=6;x<W-6;x++){if(x-last<4||hash(x*3+2)>.3)continue;for(let y=9;y<BIO.uw-2;y++){const i=idx(x,y);if(tiles[i-W]===T.ASH&&tiles[i]===T.AIR&&tiles[i+W]===T.AIR&&tiles[i+W*2]===T.AIR&&walls[i]<2){t.push([x,y]);last=x;break;}}}
  t.sort((a,b)=>hash(a[0]*11+5)-hash(b[0]*11+5));return t.length?{t,r:Math.ceil(t.length*.45),seen:0,done:0}:null;}
function tearOpen(put){const k=BIO.burn;for(const[x,y]of k.t.slice(0,k.r)){const i=idx(x,y);if(tiles[i]===T.AIR&&SOLID[tiles[i-W]]&&walls[i]<2)put(x,y,T.BTEAR,0);}}
function closeTear(x,put){let n=0;for(const[tx,y]of BIO.burn.t)if(tx===x&&tiles[idx(x,y)]===T.BTEAR){if(tiles[idx(x,y-1)]===T.ASH)put(x,y,T.CROP,3*4+2);else put(x,y,T.AIR,0);n++;if(put===setTile)burst(x+.5,y+.5,['#ff8a3d','#ffd66b','#fbf8f0'],12,3,{grav:-3,life:1,bright:1});}return n;}
let nearT=0,near=[];
export const tearPhase=x=>(worldClock+hash(x)*BT)%BT;
function burnTick(dt){const p=player;if(p.y>BIO.uw+10)return;if((nearT-=dt)<=0){nearT=.4;near=BIO.burn.t.filter(([x,y])=>Math.abs(x-p.x)<26&&Math.abs(y-p.y)<16&&tiles[idx(x,y)]===T.BTEAR);}
  for(const[x,y]of near){if(tiles[idx(x,y)]!==T.BTEAR)continue;const c=tearPhase(x);if(c<BT_WARN)continue;if(c<BT_FIRE){if(Math.random()<dt*16)emit('embers',x+rand(.2,.8),y+.4,{n:1,spd:1.2,grav:-3,life:.6});continue;}
    if(Math.random()<dt*70)burst(x+rand(.25,.75),y+.3,['#ff7a2d','#ffd66b','#d4483b'],2,1,{grav:-14,up:5,life:.45,bright:1});
    if(!hasBuff('fire')&&p.inv_t<=0&&Math.abs(p.x-x-.5)<.5+p.w/2&&p.y<y+2.6&&p.y+p.h>y)hurtPlayer(24,x+.5,null,'fire');}}

// ---- all four
// quest: the boss; plan() its record; put(write) the damage as far as it has come; dawn(k) one step further (true if it grew);
// col(x, write) heals a column, x0..x1 the columns; here(k) the player is where it shows; tick(dt) what it does meanwhile
const KEEP={
  glue:{quest:'king',plan:planGlue,put:spread,dawn:g=>{const r0=g.r,full=Math.max(g.c-g.x0,g.x1-g.c);g.r=Math.min(full,g.r+GLUE_STEP);return g.r<=r0?'':g.r>=full?'The Weeping Meadow is drowned in gel from end to end.':'The gel has crept further across the meadow overnight.';},
    col:healCol,span:g=>[g.x0,g.x1],here:g=>above()&&Math.abs(player.x-g.c)<g.r+5,back:g=>above()&&player.x>g.x0-6&&player.x<g.x1+6,
    tick:dt=>{const g=BIO.glue;if(Math.random()>=dt*5)return;const x=Math.floor(camera.position.x+rand(-20,20));if(x>=g.x0&&x<=g.x1){const y=gelCell(x);if(y>0&&tiles[idx(x,y)]===T.GEL)burst(x+rand(.2,.8),y+.4,GELCOL,1,.5,{grav:-1.2,life:1.3,up:.4});}},
    snd:()=>SFX.land('gel',.6),card:['The Weeping Meadow','The glue that holds the surface down is coming loose.'],hint:'All this gel belongs to someone. A Gel Crown, made at an anvil, would get its attention.',
    far:'Somewhere in the Weeping Meadow, the gel has stopped creeping.',healed:['The Meadow Lets Go','The King can rest now. Flowers are coming up through the gel.'],at:g=>[g.c,surf[g.c]+5]},
  pine:{quest:'crane',plan:planPine,put:press,dawn:k=>{const n0=k.r;k.r=Math.min(Math.ceil((BIO.snow[1]-BIO.snow[0])/2)+1,k.r+PINE_STEP);return k.r>n0&&k.t.some(x=>Math.abs(x-k.c)<=k.r&&Math.abs(x-k.c)>n0)?'More of the snowfield\'s pines were creased flat in the night.':'';},
    col:stand,span:()=>BIO.snow,here:()=>above()&&inSnow(player.x),tick:pineTick,snd:()=>SFX.rustle(.6,.6),
    card:['The Flattened Pines','Something is holding the pine fold far too tightly.'],hint:'Razor feathers ride the wind here. A Crane Charm, made at an anvil, would call down whatever sheds them.',
    far:'The wind over the snowfield has lost its edge.',healed:['The Pines Stand Up','The Great Crane has let go of the fold. Listen to the wind.'],at:k=>[k.c,surf[k.c]+5]},
  tide:{quest:'lev',plan:planTide,put:swell,dawn:k=>{const r0=k.r;k.r=Math.min(TIDE_MAX,k.r+2);return k.r>r0?'The ink stands higher over the lake than it did yesterday.':'';},
    col:settle,span:()=>[BIO.lake[0]-BIO.lake[1],BIO.lake[0]+BIO.lake[1]],here:()=>atLake(8),tick:tideTick,snd:()=>SFX.land('ink',.9),
    card:['The Risen Lake','The ink has forgotten which way is down.'],hint:'Something under the lake used to keep it still. A Bottomless Inkwell, made at an anvil, would bring it up.',
    far:'The Ink Lake has gone quiet.',healed:['The Lake Lies Down','The Leviathan can sleep. The ink remembers how to be still.'],at:()=>[BIO.lake[0],BIO.lake[2]+9]},
  burn:{quest:'folio',plan:planBurn,put:tearOpen,dawn:k=>{const r0=k.r;k.r=Math.min(k.t.length,k.r+Math.ceil(k.t.length*.12));return k.r>r0?'Far below, more of the old creases have torn open.':'';},
    col:closeTear,span:()=>[0,W-1],here:()=>player.y<BIO.uw+4,tick:burnTick,snd:()=>SFX.boom(),
    card:['The Burning Creases','The instructions for every fold are on fire, and the folds are coming open.'],hint:'Watch for sparks before each crease breathes fire. A Burnt Bookmark, made at an anvil, would find the page that is burning.',
    far:'Far below, the fires have gone out.',healed:['The Creases Close','The last page has stopped burning. Emberblooms are opening in the ash.'],at:()=>[BIO.snow?Math.round((BIO.snow[0]+BIO.snow[1])/2):W>>1,BIO.uw*.6]}};
const KKEYS=Object.keys(KEEP);
// before the chunks are built, for a new world or a loaded one (older saves get each keeper's damage on their next load, unless
// that boss is already beaten); a save left halfway through the healing finishes it here
export function keeperWorld(){if(!BIO||!BIO.uw||!BIO.snow)return;for(const n of KKEYS){const K=KEEP[n];if(BIO[n]===undefined)BIO[n]=quests[K.quest]?null:K.plan()||null;const k=BIO[n];if(!k)continue;
  if(k.done===2){const[a,b]=K.span(k);for(let x=Math.max(0,a);x<=Math.min(W-1,b);x++)K.col(x,raw);}else if(!k.done)K.put(raw);}}
// each dawn the damage grows, and what was cleared away comes back
export function keeperDawn(){if(!BIO)return;for(const n of KKEYS){const k=BIO[n],K=KEEP[n];if(!k||k.done||quests[K.quest])continue;const msg=K.dawn(k);K.put(setTile);if(k.seen&&msg)toast(msg,'bad');}}
// a healed region is a calmer place by day
export const keeperCalm=b=>{const k=BIO&&BIO[{snow:'pine',lake:'tide'}[b]];return !!k&&k.done===2;};
const K_SPD=9;let kT=0,heals=[],healBIO=null;
export function updateKeepers(dt){if(healBIO!==BIO){healBIO=BIO;heals=[];gust=spit=null;near=[];}if(!BIO||player.dead)return;const p=player;
  // the seam lets go in both directions from where you stand; past what you could see, the rest follows quickly
  for(let i=heals.length-1;i>=0;i--){const h=heals[i],K=KEEP[h.k],r0=h.r;h.r+=h.r>70?60:dt*K_SPD;let n=0;for(let k=Math.floor(r0)+1;k<=Math.floor(h.r);k++)for(const x of k?[h.x-k,h.x+k]:[h.x])if(x>=h.x0&&x<=h.x1)n+=K.col(x,setTile);
    if(n&&(h.s=(h.s||0)+1)%3===0)SFX.peel();if(h.x-h.r<h.x0&&h.x+h.r>h.x1){heals.splice(i,1);SFX.nice();partnerCheer(1.5);}}
  for(const n of KKEYS){const k=BIO[n];if(k&&!k.done)KEEP[n].tick(dt);}
  if((kT-=dt)>0)return;kT=.5;
  for(const n of KKEYS){const k=BIO[n],K=KEEP[n];if(!k||k.done===2)continue;const here=(K.back&&k.done?K.back:K.here)(k);
    if(quests[K.quest]&&!k.done){k.done=1;if(!here)setTimeout(()=>toast(K.far,'gold'),4000);}
    if(!here)continue;
    if(!k.done&&!k.seen){k.seen=1;chapterCard(null,K.card[0],K.card[1],'A keeper is failing');K.snd();setTimeout(()=>toast(K.hint),3500);return;}
    // let the boss's own fanfare finish first
    if(k.done===1){k.wait=(k.wait||0)+.5;if(k.wait<3)continue;delete k.wait;k.done=2;const[a,b]=K.span(k),x0=Math.max(0,a),x1=Math.min(W-1,b);heals.push({k:n,x:Math.round(clamp(p.x,x0,x1)),r:-1,x0,x1});
      chapterCard(null,K.healed[0],K.healed[1],'A seam has healed');stat('healed');return;}}}
// the world map: each keeper's damage once you have seen it, and what grew back once it has healed, each its own shape
const MARK={
  glue(g,ok){if(ok){g.fillStyle='#f4a8c0';for(let k=0;k<5;k++){const a=k*Math.PI*.4-Math.PI/2;g.beginPath();g.arc(Math.cos(a)*5,Math.sin(a)*5,4,0,Math.PI*2);g.fill();g.stroke();}g.beginPath();g.arc(0,0,3.5,0,Math.PI*2);g.fillStyle='#f1c04f';g.fill();g.stroke();}
    else{g.beginPath();g.moveTo(0,-11);g.quadraticCurveTo(9,1,7,5);g.quadraticCurveTo(0,13,-7,5);g.quadraticCurveTo(-9,1,0,-11);g.closePath();g.fillStyle='#5aa7e0';g.fill();g.stroke();}},
  pine(g,ok){if(!ok)g.rotate(Math.PI/2);g.fillStyle=ok?'#3f7a5b':'#8fa79a';g.fillRect(-1.5,5,3,6);g.strokeRect(-1.5,5,3,6);for(const y of[6,0,-5]){g.beginPath();g.moveTo(-8-y*.5,y);g.lineTo(0,y-8);g.lineTo(8+y*.5,y);g.closePath();g.fill();g.stroke();}},
  tide(g,ok){g.strokeStyle='#2a2130';g.fillStyle=ok?'#a894d0':'#3a2a5a';if(ok){g.beginPath();g.ellipse(0,0,12,5,0,0,Math.PI*2);g.fill();g.stroke();}else for(const[x,h]of[[-8,9],[-1.5,14],[5,7]]){g.beginPath();g.rect(x,6-h,4,h);g.fill();g.stroke();}},
  burn(g,ok){g.beginPath();if(ok){for(let k=0;k<4;k++){const a=k*Math.PI/2;g.moveTo(0,0);g.ellipse(Math.cos(a)*5,Math.sin(a)*5,6,3,a,0,Math.PI*2);}g.fillStyle='#ff8a3d';}
    else{g.moveTo(0,-12);g.quadraticCurveTo(10,-1,6,7);g.quadraticCurveTo(0,12,-6,7);g.quadraticCurveTo(-9,1,-3,-3);g.quadraticCurveTo(-1,-6,0,-12);g.closePath();g.fillStyle='#ff7a2d';}g.fill();g.stroke();}};
export function drawKeeperMarks(g,S){if(!BIO)return;for(const n of KKEYS){const k=BIO[n];if(!k)continue;const[x,y]=KEEP[n].at(k);if(!k.seen&&!(n==='glue'&&explored[idx(k.c,Math.min(H-1,surf[k.c]+1))]))continue;
  g.save();g.translate((x+.5)*S,(H-y)*S);g.lineWidth=2;g.strokeStyle='#2a2130';MARK[n](g,k.done===2);g.restore();}}
