// The asking: the second way to end the fight at the ink shrine. The Folio's last line says the First Page must never be
// flattened, only asked, and Ember carries the word. Once you know it, The Unfolded goes still now and then and listens.
import {
  actName,boss,bossPhase,bossRest,burst,emit,enemies,floatText,lore,pad,partnerSpeaker,player,playerSpeaker,projs,quests,
  rand,say,SFX,stat,toast,tone,touch,
} from './game.js';

// ================= asking =================
// While the fight runs, e.act==='listen' holds the boss still for LISTEN_T seconds (it can't hurt or be hurt, bossHeld() in
// boss.js); Interact near it asks. It answers with a question of its own, and you can only reply if you have found the Journal
// page that knows (ASKS[n].know, one list per way of knowing it). Each reply pulls the fight on to its next phase, so the
// asking path still meets every attack; the third lays the First Page to rest (e.asked, bossRest). Fighting on works as ever.
// How it ended is saved as lore.end ('asked', or unset when it was fought), by killEnemy() once it has lain down.
export const LISTEN_T=6,ASK_FIRST=7,ASK_GAP=13,ASK_R=8;
export const ASKS=[
  {know:[['l4']],miss:'how the folds began to fail, in one of Wren\'s later letters',
    q:['{neutral}Small fold. You carry a word I *know.*','{sad}Every crease was pressed into me, and nobody asked. Did they even know that I ~felt~ it?'],
    a:()=>['{sad}Wren knew. She found the corner of you that never took a crease, and wrote down that you *remember being flat.*','{neutral}She wrote that nobody would win this by folding faster. I am not here to win. I am here to *ask.*'],
    r:['{surprised}Someone wrote that ~down~?','{sad}I am still so tired. I do not know how to stop pulling.']},
  {know:[['king','crane','lev','folio']],miss:'what became of all four keepers',
    q:['{neutral}There were four who held my seams. I felt them let go, one by one.','{sad}What did all that holding ~do~ to them?'],
    a:()=>['{sad}It wore them through. The slime forgot why it was holding. The crane went sharp. The leviathan went wild, and the Folio *burned.*','{sad}I was the one who stopped them. I think they were glad to let go.'],
    r:['{sad}Nobody should have to hold on for that long. Not them.','{surprised}Not... *me?*']},
  {know:[['m4'],['l5']],miss:'what comes after, on a mural in the ruins or in Wren\'s last letter',
    q:['{sad}If I let go, the hills fall flat. The lake. The little lit windows. *You.*','{neutral}So tell me, small fold. What happens to them?'],
    a:()=>[lore.f.m4?'{surprised}Someone painted it, down in the ruins. The page lies flat, and then the world folds *itself.*':'{neutral}The Folders pressed themselves into the creases, to hold them from the inside. They are *still holding.* It was never only you.',
      '{neutral}So I am not telling you to stop. I am *asking.* Will you rest, and let us keep our own shape?'],
    r:['{surprised}...','{sad}In all this time, nobody ever *asked.*','{neutral}There is someone pressed into my last crease. She has been talking to me for years. I think she would like to speak to you.']}];
export const askKnown=n=>ASKS[n].know.some(l=>l.every(k=>lore.f[k]));
// Ember's page (or the Folio's scorched line, once Ember has explained it) is the word itself
export const askWord=()=>!!lore.f.ember;

const pageSpeaker=e=>({k:'unfolded',name:'The First Page',at:()=>({x:e.x,y:e.y+e.h+.3})});
const wrenSpeaker=e=>({k:'wren',name:'Wren',at:()=>({x:e.x,y:e.y+e.h+.3})});
// several speakers in a row; done() runs after the last line (Escape skips one speaker at a time)
function talk(list,done){const[c,...rest]=list;if(!c){done();return;}say(c[0],c[1],{done:()=>talk(rest,done)});}

// The Unfolded's AI calls this when it could start an attack: true when it goes still instead
export function askOpen(e){if(!askWord()||e.askT>0||player.dead||Math.abs(player.x-e.x)>22)return false;
  e.act='listen';e.at=LISTEN_T;e.vx=0;e.asks=e.asks||0;SFX.refold();
  toast(`The First Page goes still. It's listening. ${pad.active?`Get close and press ${actName('interact')}`:touch.on?'Get close and tap it':'Get close and right-click'} to ask.`,'gold');return true;}
export function askTick(e,dt){e.vx*=Math.pow(.02,dt);e.vy-=48*dt;e.face=player.x>e.x?1:-1;if(e.talking)return;
  e.at-=dt;if(Math.random()<dt*12)emit('fireflies',e.x+rand(-e.w/2,e.w/2),e.y+rand(.3,e.h),{});
  const s=Math.ceil(e.at/1.5);if(s!==e.askN){e.askN=s;floatText(e.x,e.y+e.h+.4,'…?','nice');tone(330,350,.5,'sine',.05);}
  if(e.at<=0){e.act=null;e.cd=.6;e.askT=ASK_GAP;}}
// close enough to ask right now
export const askNear=()=>!!boss&&boss.act==='listen'&&!boss.talking&&!player.dead&&Math.hypot(boss.x-player.x,boss.y-player.y)<ASK_R;
// Interact: true when it was an ask
export function askNow(){if(!askNear())return false;const e=boss,n=e.asks,A=ASKS[n],P=pageSpeaker(e),me=playerSpeaker(),live=()=>enemies.includes(e)&&e.act==='listen';
  e.talking=true;for(const q of projs)if(q.hostile){q.hostile=false;q.t=1e9;} // nothing in the air lands while you talk
  const back=()=>{e.talking=false;e.act=null;e.askT=ASK_GAP;e.cd=1.2;};
  if(!askKnown(n)){talk([[P,A.q],[me,'{sad}I... don\'t have an answer for that.'],[P,'{sad}Then you are only another hand, come to fold me.']],()=>{if(!live())return;back();toast(`You need to know ${A.miss}.`);});return true;}
  if(n<ASKS.length-1){talk([[P,A.q],[me,A.a()],[P,A.r]],()=>{if(!live())return;back();e.asks=n+1;SFX.nice();if((e.phase||0)<e.asks)bossPhase(e,e.asks);});return true;}
  const lumi=player.partners.includes('lumi');
  talk([[P,A.q],[me,A.a()],[P,A.r],
    [wrenSpeaker(e),['{surprised}You read my letters! {happy}I was never sure that anyone would.','{sad}We were so careful with the folds that we forgot to be careful with the *paper.* {neutral}Thank you for being kinder than we were.',lumi?'{happy}Is that Lumi\'s light? I can see it from in here. I could *always* see it.':'{happy}Leave a lantern in the window for me.']],
    ...(lumi?[[partnerSpeaker('lumi'),['{surprised}*Wren?* {happy}I kept it lit. Every night, I kept it ~lit.~']]]:[]),
    [P,['{happy}Then I will lie down now.','{neutral}~Goodnight,~ small fold.']]],
    ()=>{if(!live())return;e.talking=false;e.asked=true;bossRest(e);burst(e.x,e.y+e.h/2,['#fff3c0','#fbf8f0','#f1c04f'],30,3,{grav:-1,life:1.6,bright:1});});
  return true;}
// the altar tells whoever knows the word what they still have to find out
export function altarHint(){if(!askWord()||quests.unfolded)return;const miss=ASKS.filter((a,n)=>!askKnown(n));
  toast(miss.length?`The stones seem to be listening. Before you ask, find out ${miss[0].miss}.`:'The stones seem to be listening. You know the word, and you know what to say.','gold');}
