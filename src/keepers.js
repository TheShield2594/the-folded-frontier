// The keepers' failing seams: what a keeper's loose hold does to its region before you fight it, and how the region heals after.
import {
  BIO,biomeAt,burst,camera,chapterCard,clamp,emit,explored,H,idx,isNight,player,quests,rand,setTile,SFX,stat,surf,SPAWNX,T,
  tiles,meta,toast,W,walls,partnerCheer,crops,
} from './game.js';

// ================= keepers =================
// The King Slime is the glue of the surface, and it is coming loose (docs/STORY.md): gel (T.GEL) wells up in the stretch of
// Paper Meadow nearest the town and creeps further every dawn. It slows whoever wades through it, brings slimes, and can be
// scraped up for the gel that a Gel Crown needs. Once the King is beaten the meadow waits for you to come back, then lets go
// from where you stand, and flowers come up where the gel was; it stays a calmer place by day.
// BIO.glue: x0/x1 the stretch, c its middle, r how far the gel reaches (deep over the inner GLUE_DEEP of it), seen (the card was shown), done 1 the King is beaten,
// 2 healed; null when a world has no open meadow for it. Like the seasons, it only fills open air and small plants on natural ground
// with no placed wall, and only ever takes its own tiles back, so nothing is written into a player's build.
export const GLUE_MIN=11,GLUE_R=24,GLUE_STEP=6,GLUE_DEEP=.6,TOWN_R=42;
const COVER=new Set([T.AIR,T.TUFT,T.FLOWER,T.FLOWER2,T.DRIFT]),GELCOL=['#5aa7e0','#8fcaf0','#cfe8fa'];
const hash=x=>((x*2654435761)>>>0)%997/997;
// the cell just above the natural ground at column x if gel can lie there (or lies there now), else -1
function gelCell(x){for(let y=Math.min(H-3,surf[x]+12);y>Math.max(2,surf[x]-8);y--){const t=tiles[idx(x,y)];if(COVER.has(t)||t===T.GEL)continue;
  if(t!==T.GRASS&&t!==T.DIRT)return -1;const i=idx(x,y+1);return walls[i]<2&&(COVER.has(tiles[i])||tiles[i]===T.GEL)?y+1:-1;}return -1;}
const meadow=x=>x>5&&x<W-6&&Math.abs(x-SPAWNX-6)>=TOWN_R&&biomeAt(x,surf[x])==='forest';
// the stretch outside the town with the most open meadow (dungeons, ruins and lakes stand on some of it), nearer ones first
export function planGlue(){if(!BIO||!BIO.uw||BIO.glue!==undefined)return;BIO.glue=null;if(quests.king)return;
  const n=new Int16Array(W+1);for(let x=0;x<W;x++)n[x+1]=n[x]+(meadow(x)&&gelCell(x)>0?1:0);let best=null;
  for(let c=8;c<W-8;c++){if(n[c+1]===n[c])continue;const x0=Math.max(4,c-GLUE_R),x1=Math.min(W-5,c+GLUE_R),k=n[x1+1]-n[x0],s=k-Math.abs(c-SPAWNX-6)*.25;if(k>=GLUE_MIN&&(!best||s>best.s))best={s,c,x0,x1};}
  if(best)BIO.glue={x0:best.x0,x1:best.x1,c:best.c,r:6,seen:0,done:0};}
// fills the stretch as far as the gel has crept; put(x, y, tile, meta) writes one cell
function spread(put){const g=BIO.glue;for(let x=Math.max(g.x0,g.c-g.r);x<=Math.min(g.x1,g.c+g.r);x++){const d=Math.abs(x-g.c);if(!meadow(x)||d>4&&hash(x)<.1)continue;const y=gelCell(x);if(y>0&&tiles[idx(x,y)]!==T.GEL)put(x,y,T.GEL,d<=GLUE_DEEP*g.r?1:0);else if(y>0&&d<=GLUE_DEEP*g.r&&!meta[idx(x,y)])put(x,y,T.GEL,1);}}
const raw=(x,y,t,m)=>{const i=idx(x,y);tiles[i]=t;meta[i]=m;crops.delete(i);};
// before the chunks are built, for a new world or a loaded one (older saves get the gel on their next load, unless the King is
// already beaten); a save left halfway through the healing finishes it here
export function keeperWorld(){planGlue();const g=BIO&&BIO.glue;if(!g)return;if(g.done===2){for(let x=g.x0;x<=g.x1;x++)healCol(x,raw);}else if(!g.done)spread(raw);}
// each dawn the gel creeps on, and wells back where it was scraped up
export function keeperDawn(){const g=BIO&&BIO.glue;if(!g||g.done||quests.king)return;const r0=g.r,full=Math.max(g.c-g.x0,g.x1-g.c);g.r=Math.min(full,g.r+GLUE_STEP);spread(setTile);
  if(g.seen&&g.r>r0)toast(g.r>=full?'The Weeping Meadow is drowned in gel from end to end.':'The gel has crept further across the meadow overnight.','bad');}
// takes one column's gel back and leaves a plant in its place
function healCol(x,put){let n=0;for(let y=Math.min(H-2,surf[x]+13);y>Math.max(2,surf[x]-9);y--)if(tiles[idx(x,y)]===T.GEL){const h=hash(x*7+3);put(x,y,h<.3?T.FLOWER:h<.55?T.FLOWER2:h<.85?T.TUFT:T.AIR,0);n++;if(put===setTile){burst(x+.5,y+.4,GELCOL,5,2.5,{grav:-3,life:.9,bright:1});emit('petals',x+.5,y+1,{n:2});}}return n;}
export const inGlue=x=>{const g=BIO&&BIO.glue;return !!g&&!g.done&&Math.abs(x-g.c)<=g.r+3&&x>=g.x0-3&&x<=g.x1+3;};
export const calmMeadow=x=>{const g=BIO&&BIO.glue;return !!g&&g.done===2&&x>=g.x0&&x<=g.x1;};
const above=()=>{const x=clamp(Math.floor(player.x),0,W-1);return player.y>surf[x]-6&&player.y<surf[x]+22;};
let kT=0,heal=null,healBIO=null;
export function updateKeepers(dt){const g=BIO&&BIO.glue;if(healBIO!==BIO){healBIO=BIO;heal=null;}if(!g||player.dead)return;const p=player;
  // the seam lets go in both directions from where you stand
  if(heal){const r0=heal.r;heal.r+=dt*9;let n=0;for(let k=Math.floor(r0)+1;k<=Math.floor(heal.r);k++)for(const x of k?[heal.x-k,heal.x+k]:[heal.x])if(x>=g.x0&&x<=g.x1)n+=healCol(x,setTile);
    if(n&&(heal.s=(heal.s||0)+1)%3===0)SFX.peel();if(heal.x-heal.r<g.x0&&heal.x+heal.r>g.x1){heal=null;SFX.nice();partnerCheer(1.5);}return;}
  if(!g.done&&Math.random()<dt*5){const x=Math.floor(camera.position.x+rand(-20,20));if(x>=g.x0&&x<=g.x1){const y=gelCell(x);if(y>0&&tiles[idx(x,y)]===T.GEL)burst(x+rand(.2,.8),y+.4,GELCOL,1,.5,{grav:-1.2,life:1.3,up:.4});}}
  if((kT-=dt)>0)return;kT=.5;
  if(quests.king&&!g.done){g.done=1;if(!(Math.abs(p.x-g.c)<g.r+8&&above()))setTimeout(()=>toast('Somewhere in the Weeping Meadow, the gel has stopped creeping.','gold'),4000);}
  if(!above())return;
  if(!g.done&&!g.seen&&Math.abs(p.x-g.c)<g.r+5){g.seen=1;chapterCard(null,'The Weeping Meadow','The glue that holds the surface down is coming loose.','A keeper is failing');SFX.land('gel',.6);
    setTimeout(()=>toast('All this gel belongs to someone. A Gel Crown, made at an anvil, would get its attention.'),3500);}
  // let the boss's own fanfare finish first
  else if(g.done===1&&p.x>g.x0-6&&p.x<g.x1+6){g.wait=(g.wait||0)+.5;if(g.wait<3)return;delete g.wait;g.done=2;heal={x:Math.round(clamp(p.x,g.x0,g.x1)),r:-1};
    chapterCard(null,'The Meadow Lets Go','The King can rest now. Flowers are coming up through the gel.','A seam has healed');stat('healed');}}
// the world map: a gel drop over the meadow once you have seen it, a flower once it has healed
export function drawKeeperMarks(g,S){const u=BIO&&BIO.glue;if(!u||!u.seen&&!explored[idx(u.c,Math.min(H-1,surf[u.c]+1))])return;const X=(u.c+.5)*S,Y=(H-surf[u.c]-5)*S;g.save();g.translate(X,Y);g.lineWidth=2;g.strokeStyle='#2a2130';
  if(u.done===2){g.fillStyle='#f4a8c0';for(let k=0;k<5;k++){const a=k*Math.PI*.4-Math.PI/2;g.beginPath();g.arc(Math.cos(a)*5,Math.sin(a)*5,4,0,Math.PI*2);g.fill();g.stroke();}g.beginPath();g.arc(0,0,3.5,0,Math.PI*2);g.fillStyle='#f1c04f';g.fill();g.stroke();}
  else{g.beginPath();g.moveTo(0,-11);g.quadraticCurveTo(9,1,7,5);g.quadraticCurveTo(0,13,-7,5);g.quadraticCurveTo(-9,1,0,-11);g.closePath();g.fillStyle='#5aa7e0';g.fill();g.stroke();}
  g.restore();}
