// Paper tricks away from their marked spots: tearing a foe's armor open, folding across a gap, sewing a parried foe to the page.
import * as THREE from 'three';
import {
  actName,boss,bossHeld,burst,canvasTex,countItem,enemies,floatText,H,held,hitPause,hook,ink,isSolid,kick,mk,pad,player,reduceMotion,rumble,scene,
  SFX,shake,stat,state,T,tileAt,toast,touch,tut,W,worldClock,DASH_CD,hurtEnemy,playerCheer,
} from './game.js';

// ================= field tricks =================
// The three tools of tricks.js also work out in the open, on inputs you already use:
//   tear (Seam Ripper): after a boss refolds, and now and then in between, a stitched seam shows on it for a few seconds. Interact
//     beside it rips the armor open: for RIP_T s its defense counts for nothing and hits land RIP_MUL harder. Heavily armored foes show
//     one while they are stunned (a parry does it).
//   fold (Bone Folder): a dash at the edge of a gap folds the page, and you step off on the far side. Holding down dashes as usual.
//   stitch (Golden Needle): a parried foe is sewn to the page for a moment (stitchFoe, from parry()).
// Seams on foes are never saved.
export const SEAM_T=5.5,SEAM_GAP=17,RIP_T=9,RIP_MUL=1.25,SEAM_R=3.2;
export const STEP_MIN=3,STEP_MAX=11,STEP_CD=2.5;
let seam=null,gapT=SEAM_GAP*.6,stepCD=0,fold=null,warned=false;
const armored=e=>!e.d.boss&&!e.parent&&(e.trait==='armored'||e.type==='scarab'||e.d.def>=8);
export const seamOn=()=>seam&&seam.e;
const seamTex=()=>{const c=mk(64,128),t=c.getContext('2d');t.beginPath();t.moveTo(32,6);for(let y=18;y<=112;y+=12)t.lineTo(32+(y/12%2?5:-5),y);ink(t,9,'#fbf5e6');ink(t,4,'#1c1520');
  for(let y=18;y<=106;y+=15){t.beginPath();t.moveTo(18,y-3);t.lineTo(46,y+4);ink(t,8,'#fbf5e6');ink(t,4.5,'#d4483b');}t.beginPath();t.moveTo(34,108);t.quadraticCurveTo(52,112,46,124);ink(t,4,'#d4483b');return canvasTex(c);};
let seamM=null;
// a seam shows on e for t seconds, if you carry something that could rip it
export function showSeam(e,t=SEAM_T){if(seam||e.dying||e.broke>worldClock||e.ripT>0||!countItem('ripper'))return;seam={e,t,max:t};SFX.rustle(.3,.6);floatText(e.x,e.y+e.h+.8,'loose seam','nice');
  if(!warned&&!tut.seen.rip){warned=true;tut.seen.rip=1;toast(`A seam has come loose! ${pad.active?`Get close and press ${actName('interact')}`:touch.on?'Get close and tap it':'Get close and right-click'} to rip the armor open.`,'gold');}}
const seamDist=()=>Math.min(...[seam.e].concat((seam.e.segs||[]).filter(s=>!s.dying)).map(distTo));
const distTo=e=>{const p=player;return Math.hypot(Math.max(0,Math.abs(p.x-e.x)-e.w/2),Math.max(0,p.y-(e.y+e.h),e.y-(p.y+p.h)));};
export const seamNear=()=>!!seam&&!!countItem('ripper')&&!player.dead&&seamDist()<SEAM_R&&!bossHeld(seam.e)&&seam.e.act!=='phase';
// Interact: true when it ripped a seam
export function seamNow(){if(!seamNear())return false;const e=seam.e,d=e.x>player.x?1:-1;seam=null;gapT=SEAM_GAP;
  if(e.folded){e.folded=false;e.act=null;e.cd=1;}
  e.ripT=RIP_T;hurtEnemy(e,Math.max(12,e.max*(e.d.boss?.035:.15)),d,2,true);if(e.dying)return true;e.stun=Math.max(e.stun||0,e.d.boss?.8:1.6);
  SFX.tear();shake(.3);kick(d,0,.25);hitPause(.1);rumble(.6,.5,160);floatText(e.x,e.y+e.h+1.2,'RIPPED OPEN!','nice');burst(e.x,e.y+e.h/2,['#fbf8f0','#e9dcc0','#d4483b'],30,7,{grav:8,life:1.1});stat('rips');return true;}
export const ripMul=e=>e.ripT>0?RIP_MUL:1;
// parry() calls this: the needle pins whoever struck
export function stitchFoe(e){if(!countItem('needle')||e.dying)return;e.stun=Math.max(e.stun||0,e.d.boss?1.1:3);e.vx=0;if(!e.d.fly)e.vy=Math.min(e.vy,0);e.sewn=e.stun;floatText(e.x,e.y+e.h+1,'stitched!','nice');SFX.nice();stat('pins');}

// ---- fold across a gap
const free=(x,y)=>x>1&&x<W-2&&y>1&&y<H-3&&!isSolid(x,y);
const stand=(x,y)=>free(x,y)&&free(x,y+1)&&(isSolid(x,y-1)||tileAt(x,y-1)===T.PLATFORM);
// where a fold in direction d would set you down: [x, y] of the cell, or null. The gap starts within two columns, is STEP_MIN to STEP_MAX
// wide, and the way over it must be open at head height, both where you start and where you land, so walls and gates still stop you. A gap with a sketched bridge across it
// (T.SKETCH), level with the banks or up to 8 rows under them (built up since), is meant to be popped, so it can't be folded shut.
export function foldSpot(d){const p=player,x0=Math.floor(p.x),y0=Math.floor(p.y+.05),near=x=>{for(const k of[0,1,-1,2,-2,3,-3])if(stand(x,y0+k))return y0+k;return null;};
  let g=0;for(let k=1;k<=2&&!g;k++){const x=x0+d*k;if(!free(x,y0)||!free(x,y0+1))return null;if(![0,-1,-2].some(j=>stand(x,y0+j)))g=k;}if(!g)return null;
  for(let k=g;k<=g+STEP_MAX;k++){const x=x0+d*k,y=near(x);if(k-g>=STEP_MIN&&y!=null&&(near(x+d)!=null||!free(x+d,y))){for(let j=g;j<=k;j++){const c=x0+d*j;if(j<k&&(!free(c,y0)||!free(c,y0+1)))return null;for(let r=Math.max(y0,y);r<=Math.max(y0,y)+1;r++)if(!free(c,r))return null;for(let r=Math.max(y0,y)+1;r>=Math.min(y0,y)-8&&r>0;r--){if(tileAt(c,r)===T.SKETCH)return null;if(r<Math.min(y0,y)&&isSolid(c,r))break;}}return[x,y];}
    if(y!=null&&k-g<STEP_MIN)return null;}
  return null;}
// dashPress() asks this first: true when the page folded instead
export function foldStep(d){const p=player;if(stepCD>0||!p.onGround||p.mount||held('down')||hook.state||!countItem('folder'))return false;const s=foldSpot(d);if(!s)return false;
  const ax=p.x,ay=p.y;p.x=s[0]+.5;p.y=s[1];p.vx=d*3;p.vy=0;p.face=d;p.dashCD=DASH_CD;p.dashI=.25;p.dodged=false;stepCD=STEP_CD;fold={x0:ax,y0:ay,x1:p.x,y1:p.y,t:0};
  const cols=['#e9dcc0','#fbf8f0','#b06ad0'];burst(ax,ay+1,cols,14,4,{grav:0});burst(p.x,p.y+1,cols,18,5,{grav:0});SFX.unfold();SFX.dash();shake(.12);rumble(.2,.3,90);stat('steps');
  if(!tut.seen.step){tut.seen.step=1;toast('The Bone Folder folds the gap shut under you!','gold');playerCheer(.6);}return true;}

// ---- per frame: the seam mark, seams coming loose, and the fold closing behind you
let foldM=null;
export function updateField(dt){stepCD=Math.max(0,stepCD-dt);
  for(const e of enemies){if(e.ripT>0){e.ripT-=dt;if(!e.dying&&Math.random()<dt*9)burst(e.x+(Math.random()-.5)*e.w*.7,e.y+e.h*(.3+Math.random()*.5),['#fbf8f0','#e9dcc0'],1,1.5,{grav:5,life:.7});}
    if(e.sewn>0){e.sewn-=dt;if(!(e.stun>0))e.sewn=0;else if(Math.random()<dt*14)burst(e.x+(Math.random()-.5)*e.w,e.y+Math.random()*e.h,['#f1c04f','#d4483b'],1,.3,{grav:0,life:.4,bright:1});}
    if(!seam&&e.stun>.6&&armored(e))showSeam(e,Math.min(2.4,e.stun));}
  const b=boss;if(b&&!b.dying&&enemies.includes(b)&&!bossHeld(b)&&b.act!=='phase'){if(!seam&&(gapT-=dt)<=0){gapT=SEAM_GAP;showSeam(b);}}else if(!b)gapT=SEAM_GAP*.6;
  if(seam){const e=seam.e;seam.t-=dt;if(seam.t<=0||e.dying||!enemies.includes(e)||e.act==='defeat')seam=null;}
  if(!seam){if(seamM)seamM.visible=false;}
  else{if(!seamM){seamM=new THREE.Mesh(new THREE.PlaneGeometry(.5,1),new THREE.MeshBasicMaterial({map:seamTex(),transparent:true,depthWrite:false,fog:false}));seamM.renderOrder=5;scene.add(seamM);}
    const e=seam.e,s=Math.max(1.3,Math.min(3.2,e.h*.75)),near=seamNear(),w=reduceMotion()?0:Math.sin(worldClock*9)*.06;seamM.visible=true;seamM.position.set(e.x,e.y+e.h*.5,.42);seamM.rotation.z=.12+w;seamM.scale.setScalar(s*(near?1.15:1));
    seamM.material.opacity=Math.min(1,seam.t*2,(seam.max-seam.t)*5)*(near?1:.8);}
  if(fold){fold.t+=dt;const k=Math.min(1,fold.t/.28);if(!foldM){foldM=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({color:0xfbf5e6,transparent:true,depthWrite:false,fog:false}));foldM.renderOrder=3;scene.add(foldM);}
    // the strip of page you crossed shuts toward where you landed
    const f=fold,w=Math.abs(f.x1-f.x0)*(1-k),d=Math.sign(f.x1-f.x0);foldM.visible=!reduceMotion()&&k<1;foldM.scale.set(Math.max(.01,w),2.1*(1-k*.4),1);foldM.position.set(f.x1-d*w/2,f.y1+1,.3);foldM.material.opacity=.55*(1-k);if(k>=1)fold=null;}
  else if(foldM)foldM.visible=false;
  if(state==='title')seam=null;}
export function bossSeam(e){gapT=SEAM_GAP;seam=null;showSeam(e,SEAM_T);}
export function clearField(){seam=null;fold=null;stepCD=0;for(const m of[seamM,foldM])if(m)m.visible=false;}
