// Character arcs for the four partners and three of the townsfolk: each wants something, disagrees with you (or with a neighbour)
// about it, and is changed by what you answer. Saved per world in pals.a (stage), pals.c (your answer) and pals.d (days and places).
import {
  addItem,BIO,burst,chapterCard,countItem,dlgBusy,dropItem,enemies,floatText,FOERIG,folk,H,isNight,ITEMS,lore,makeRig,NPCDEF,npcs,npcSpeaker,
  palUp,PARTNERS,partnerCheer,partnerSpeaker,pals,player,playerSpeaker,projs,quests,removeItem,renderQuests,rigFree,rigPlay,rigUpdate,RIGS,say,scene,
  setInvDirty,setPartner,setTint,SFX,SPAWNX,stat,state,surf,T,tileAt,toast,visited,worldDay,rand,rewardTxt,reduceMotion,boss,biomeAt,
} from './game.js';

// ================= character arcs =================
// Stages: 1 they told you what they want; 2 (partners) they fell out with you and left, and wait somewhere; 3 you answered; 4 it settled.
// A partner's arc starts after their personal quest: `want` (when), `there` (you brought them where they asked), the falling-out, then
// Interact with them where they wait, and one of two answers. Townsfolk do it in conversation: `want`, `have` (what they asked for is
// done), the answer. `perk` says what each answer leaves you with; arcPerk(id, answer) is checked where the effect runs.
// Lines are [who, line or lines]; who is 'me', a partner or a townsperson.
const cabin=()=>Math.abs(player.x-SPAWNX)<9&&Math.abs(player.y-surf[SPAWNX])<8;
const letters=n=>['l1','l2','l3','l4','l5'].filter(k=>lore.f[k]).length>=n;
const glueX=()=>BIO.glue?BIO.glue.c:SPAWNX+60;
const atShore=()=>{const l=BIO.lake;return!!l&&Math.abs(player.x-l[0])<l[1]+9&&Math.abs(player.y-l[2])<14;};
const under=()=>biomeAt(Math.floor(player.x),Math.floor(player.y))==='under';
export const ARCS={
  lumi:{n:'The Window',goal:['Take Lumi home to the cabin after dark','Lumi is waiting in the cabin window'],
    want:()=>letters(2),there:()=>isNight()&&cabin(),
    ask:[['lumi',['{sad}I have been listening while you read Wren\'s letters. Not one of them says when she is *coming back.*','{neutral}A window with no light in it is how people get lost. I had one job, and I left it to follow you around.','{sad}Take me home tonight? To the cabin. Just so I can ~see it dark.~']]],
    row:[['lumi',['{neutral}This is it. I burned in that window every night until you came.','{sad}What if she walked past, on one of the nights we were out?']],['me','{neutral}Lumi, she wrote those letters a very long time ago.'],
      ['lumi',['{angry}You always say things like that and then you walk *out the door!* I was made to stay. That is the whole of what I am.','{angry}So go. I am *staying.*']]],
    find:[['lumi',['{sad}Oh. It is you. I thought, for a second.','{neutral}I have been burning as bright as I can. All it does is show me how empty the path is.','{sad}You have read everything she left. Tell me honestly. What do I *do?*']]],
    opts:[['She is not coming back, Lumi. But I am out there.',[['lumi',['{sad}...','{sad}I think I knew. A lamp knows how long a night is.','{neutral}She did not light me so *she* could see. She was already inside. {happy}It was for whoever was still out in the dark. That is *you.*']]]],
      ['Then we keep the window lit, together.',[['me','{happy}Leave a flame here. I will help you trim it. Then it is lit when you are away, too.'],['lumi',['{surprised}You can *do* that? One light, two places?','{happy}Then I can wait for her and *not* be waiting. Come on. Before I think too hard about it.']]]]],
    after:[[['lumi',['{neutral}I still look back at the window when we leave.','{happy}But I look *forward* first now. Things keep further off when I do.']]],[['lumi',['{happy}The window is still lit. I can feel it from here, like a hand on my back.','{neutral}If she comes, she will know somebody lives there. If she does not, *we* do.']]]],
    perk:['Fewer foes come out at night on the surface while Lumi is with you.','You mend faster at night while Lumi is with you.']},
  snip:{n:'A Smaller Grudge',goal:['Take Snip to the meadow the King Slime ruined','Snip is waiting in the meadow outside town'],
    want:()=>!!quests.king,there:()=>!isNight()&&Math.abs(player.x-glueX())<16&&Math.abs(player.y-surf[Math.floor(player.x)])<9,
    ask:[['snip',['{angry}Thirty slimes. I thought it would feel *better* than this.','{neutral}The King is gone, but his meadow is still out there. There will be more of them. The *family.*','{angry}Take me there. In daylight. I want them to see who it is.']]],
    row:[['snip',['{surprised}There! Under the flowers. A tiny one. It is wearing a bit of his ~crown.~','{angry}Stand aside.']],['me','{neutral}Snip, it is asleep.'],
      ['snip',['{angry}*I* was asleep! I woke up in a jar! A whole year of looking at the world through jelly, and nobody told *him* to stand aside.','{angry}You are taking its side. Fine. *Fine.* I do not need holding by the handles.']]],
    find:[['snip',['{neutral}It woke up. It has been following me. I snip, it bounces. It thinks this is a *game.*','{sad}I have had the blades open since you left. I keep not closing them.','{neutral}Well? You had plenty to say before.']]],
    opts:[['It never put anybody in a jar.',[['snip',['{sad}No. It is about the size I was.','{neutral}The King was *frightened* of me. Did you know that? Scissors, next to a seam. I would have jarred me too.','{happy}There. I only cut the crown off. Now it is just a slime. {neutral}I am good at cutting things *off* people, it turns out.']]]],
      ['I will not stop you. Do what you need to.',[['snip',['{angry}Right. Good. Here I go.','{surprised}...It is looking at me the way I used to look at the *lid.*','{sad}Go on, get out of here, you little drip. Before I change my mind. {neutral}I am still angry, you know. I would just rather spend it on something that *bites.*']]]]],
    after:[[['snip',['{happy}Saw the little one again. It has made a friend. They bounce at each other. It is *stupid* and I watched for an hour.','{neutral}I would rather cut the thing that is flying at you than the thing that is running away.']]],[['snip',['{neutral}You let me decide. Nobody has let me decide anything since the jar.','{angry}So I have decided. The big ones. *Every* big one. {happy}You point.']]]],
    perk:['Snip cuts a shot out of the air for you every few seconds.','Snip\'s cuts hit half again as hard.']},
  smudge:{n:'What the Lake Said',goal:['Take Smudge to the Ink Lake','Smudge is waiting on the shore of the Ink Lake'],
    want:()=>!!quests.lev&&!!BIO.lake,there:atShore,
    ask:[['smudge',['{neutral}Can I tell you a thing? The lake says my name. At night, when you sleep.','{sad}It does not say *Smudge.* It says the name from before. I do not know how I know it is mine.','{neutral}I want to go and see. Can we? It is a *walk.* You like walks.']]],
    row:[['smudge',['{surprised}It is so *big.* It is all me. I am all it!','{neutral}It says if I get in, I get to remember everything. It says it does not hurt. It says I would not be a dog any more.']],['me','{surprised}Then you are not getting in!'],
      ['smudge',['{sad}You did not even ask if I *wanted* to.','{angry}You say dig, I dig. You say fetch, I fetch! I am the oldest thing you ever met and you say *good boy!*','{sad}I am going to sit here. You go and dig your *own* hole.']]],
    find:[['smudge',['{sad}I did not go in. I put one paw in. It came out with *more* paw on it.','{neutral}The ink is not bad. It is only lonely. It wants everybody back in one puddle.','{neutral}I will listen now if you want to say something. But *ask* me. Do not tell me.']]],
    opts:[['Will you stay? I would miss you.',[['smudge',['{surprised}You would miss *me?* Not the digging?','{happy}Nobody ever missed the ink before. They only ran out of it.','{happy}I will stay. I told the lake it can have the paw print. {neutral}And I get to choose where we dig *sometimes.*']]]],
      ['What do you want? I will wait here either way.',[['smudge',['{neutral}...I want to know. And I want to come *back.*','{surprised}Hold my stick.']],['smudge',['{surprised}It was so LOUD in there! I was a mountain! I was the letter *G!*','{happy}And then I heard you breathing on the shore, and I remembered which bit was me. {neutral}I brought some of it out. Digging is going to be *easy.*']]]]],
    after:[[['smudge',['{happy}The lake said goodnight to me yesterday. It said *Smudge.* It learned it!','{surprised}Also there is something good under here. And there. I will *show* you.']]],[['smudge',['{neutral}I know what the world was before it was drawn. Do you want to know?','{happy}It was *waiting.* I think it is happier now. I am.']]]],
    perk:['Dig turns up a little something: coins, and now and then a fossil.','Dig recharges twice as fast.']},
  ember:{n:'The Rest of the Page',goal:['Take Ember down to the Burnt Underworld','Ember is waiting in the Burnt Underworld'],
    want:()=>!!quests.folio,there:under,
    ask:[['ember',['{neutral}The Folio knew how to fold everything there is. Every hill. Every feather. And I am one word off the last page.','{sad}The rest is down there, as *ash.* It is still warm. Nobody has even swept it up.','{neutral}Take me back down. I want to try something. You will not like it.']]],
    row:[['ember',['{surprised}Feel that? All of it, still glowing. If I burn hot enough I could take it in. I could be the *book.*','{happy}Everything held in its place again. Every crease *told* where to go!']],['me','{sad}Being held is what broke the keepers, Ember.'],
      ['ember',['{angry}And being let go is what is breaking everything *else!* Someone has to know how it goes!','{angry}You would let the last copy blow away because it makes you *uncomfortable.* I am going to read what I can. Leave me be.']]],
    find:[['ember',['{sad}I read for as long as I could stand. It is all orders. *Crease here. Hold. Hold. Hold.*','{sad}There is a page for you, you know. It says where you should have stood.','{neutral}I could still do it. Say something, before I am too big to hear you.']]],
    opts:[['The one word you kept was ask. Not tell.',[['ember',['{surprised}...Out of all of it. I jumped with *that.*','{sad}I thought it was an accident which word it was.','{happy}Let it blow away. I would sooner ask you every morning if you are all right than *know* where you are supposed to be.']]]],
      ['Then write it down, and we carry it. Nobody obeys it.',[['ember',['{surprised}A book you are allowed to *argue* with?','{happy}Notes in the margins. Crossings out. A page that says *hold*, and under it, in your handwriting, *why?*','{neutral}The Folio would have burned itself down. {happy}Again! Come on, I know how to fold a very *sharp* fire now.']]]]],
    after:[[['ember',['{happy}Are you all right?','{neutral}I am just asking. {happy}I am going to keep asking. And if the answer is ever *no*, I will be quick.']]],[['ember',['{neutral}Margin note, page nine hundred: *the crane says it was tired.* I put that in. It should have been in there.','{happy}It is getting to be a better book.']]]],
    perk:['Once a day, Ember catches you before a deadly hit and sets you back on your feet.','Ember\'s bolts hit half again as hard.']},
  farmer:{n:'The Drowned Field',goal:['Bring the Farmer 6 Moon Ink','Answer the Farmer'],
    want:()=>folk.q.supper===2&&quests.crane,have:()=>countItem('moonink')>=6,pay:()=>removeItem('moonink',6),need:()=>`${Math.min(6,countItem('moonink'))} of 6 Moon Ink`,
    ask:[['farmer',['{neutral}You have fed this whole town with me, so you should know. This is not my *first* field.','{sad}I had forty rows, where the Ink Lake is now. One purple moon and it was a drawing of a field. Flat. You could see every furrow.','{neutral}I walk my rows at night because if I stop, I hear it. {angry}Bring me ink off that moon. *Six drops.* I am going to make it grow something, or I am going to know why not.']]],
    row:[['farmer',['{neutral}That is it. That is the colour. I would know it anywhere.','{surprised}And look, the seedling is *drinking* it.']],['nurse','{angry}You want to plant *that* in the middle of town? I have been picking that stuff out of people all year!'],
      ['farmer','{angry}It took my land! I say it *owes* me! {sad}You tell her. Or tell me. I cannot tell any more which of us is right.']],
    opts:[['Plant it here, where you can watch it.',[['farmer',['{sad}Where I can watch it. Aye. Not where I can *fight* it.','{happy}First row goes in by the well. If it so much as looks at the wheat funny, the Nurse can have it.']]]],
      ['You do not have to win the old field back.',[['farmer',['{sad}...Forty rows. My mother cut half of them.','{neutral}I have been farming at that lake for years. Never once *for* anybody here.','{happy}Pour it out. I am going in to bake. Mind you come by in the mornings.']]]]],
    after:[[['farmer',['{surprised}It came up *green.* Ink, and it came up green!','{happy}Slept right through last night. Everything is growing quicker. Even the Nurse has asked for a cutting.']]],[['farmer',['{happy}Did you get the bread? I have started leaving it for everyone. There is nobody up at that hour but me and the birds.','{neutral}I do not hear the lake now. I hear the *oven.*']]]],
    perk:['Crops grow a third faster.','The Farmer bakes you a loaf every dawn.']},
  scout:{n:'The Finished Map',goal:['Find somewhere that is not on any map: the sky islands, the Pressed Deep, or a dungeon','Answer the Cartographer'],
    want:()=>folk.q.regions===2,have:()=>!!(BIO.seen&&(BIO.seen.sky||BIO.seen.deep))||['scrap','clock','arch','obs','temple'].some(k=>quests[k]),need:()=>'Not found yet',
    ask:[['scout',['{sad}I finished it. The whole map. I hung it up and stood back and I *hated* it.','{neutral}All my life I said every blank page was a promise. Well, I kept them. Now it is a drawing of places I have not been, because *you* went.','{angry}Tell me there is somewhere it is wrong. Up. Down. Behind a door. *Anything.* Find me one place I missed.']]],
    row:[['scout',['{surprised}There is a whole *place* there? And it was over my head the entire time?','{happy}I am going. I am packing. I am going *tonight!*']],['merchant','{sad}Going? You have a house here. You have a *hook* with your name on it. Who is going to tell people which way north is?'],
      ['scout','{sad}I know. I know! I never had a hook before. {neutral}You have been out there. Would you go?']],
    opts:[['Go. And send word.',[['scout',['{surprised}You would not think less of me?','{happy}I will come back between trips. Keep the hook free. {neutral}And I will send you whatever I find that I cannot make sense of. That is most things.']]]],
      ['Stay, and leave the map unfinished.',[['scout',['{neutral}Unfinished on *purpose?*','{surprised}Rub out the edges. Let people pencil things in. The Merchant can have a corner. {happy}Oh, that is a much worse map. I *love* it.','{happy}Here, let me show you how I look at a horizon. You have been squinting at it.']]]]],
    after:[[['scout',['{happy}Back for supper, gone by morning! Did my parcels reach you? I have walked in circles in *four* new places.','{neutral}I kept a page blank at the back. Just the one. So I am never finished again.']]],[['scout',['{happy}Eleven people have drawn on the map. One of them drew a *horse.* There is no horse there.','{surprised}I went to check. I went *outside!* On my own! There was very nearly a horse.']]]],
    perk:['Every few days the Cartographer sends you a treasure map.','You see further when exploring: more of the map is filled in as you go.']},
  curator:{n:'Behind Glass',goal:['Find all five of Wren\'s letters for the Curator','Answer the Curator'],
    want:()=>folk.q.exhibit===2&&letters(1),have:()=>letters(5),need:()=>`${['l1','l2','l3','l4','l5'].filter(k=>lore.f[k]).length} of 5 letters`,
    ask:[['curator',['{neutral}You have been carrying letters around. In a *backpack.* With fish.','{angry}Those are the last words of the last Folder, and you have folded them in *half!* Find me all five. They belong behind glass.','{neutral}I know about looking after things. I was not always a curator. I used to be the reason ruins had *nothing left in them.*']]],
    row:[['curator',['{surprised}All five. Her handwriting gets smaller toward the end, do you see? She was running out of paper.','{neutral}No more hands on them. No air, no light. They will last for *ever.*']],['guide','{sad}She left them in chests for *whoever came along,* Curator. Nobody can read a letter through a locked case.'],
      ['curator',['{angry}People *take* things! I should know! I took half of what is in this room before I ever thought to put it back!','{sad}...You found them. You say.']]],
    opts:[['Put them behind glass. They are safe with you.',[['curator',['{surprised}Safe with *me.* Do you know, nobody has ever said that.','{neutral}I will copy each one out by hand, large, for the wall. The glass is for her. The wall is for whoever comes along.']]]],
      ['Leave them on the table. Let people hold them.',[['curator',['{angry}They will be *ruined!* Thumbs! Jam!','{sad}...She wrote "be kind to the paper." She did not write "keep it."','{neutral}One table. One chair. One rule: you put it back for the next person. {happy}I suppose that is a thing I could learn, too.']]]]],
    after:[[['curator',['{happy}They come in and stand very quietly in front of the wall. Then they pay. I did not *ask* them to pay.','{neutral}I have written to four ruins to say I am bringing some things back.']]],[['curator',['{surprised}There is jam on the third letter. There is also a *reply.* Someone wrote her a reply!','{happy}There are nine now. People leave little presents for you, too. I have been told to pass them on, and I have, which is *new* for me.']]]],
    perk:['Museum visitors leave coins for you every dawn.','Readers leave you a small present every few dawns.']},
};
const KEYS=Object.keys(ARCS),PAL=['lumi','snip','smudge','ember'];
export const arcStage=id=>pals.a[id]||0;
// the answer c was given and has its effect (a partner's only while that partner is with you)
export const arcPerk=(id,c)=>arcStage(id)>=3&&pals.c[id]===c&&(!PAL.includes(id)||player.partner===id);
export const palAway=k=>PAL.includes(k)&&arcStage(k)===2;
export const arcPlace=k=>pals.d[k+'At']||null;
// what the arc says in the Goals list, on the Party page and in a townsperson's panel
export function arcText(id){const A=ARCS[id],s=arcStage(id);if(!A||!s)return '';if(s>=3)return `✓ ${A.n}: ${A.perk[pals.c[id]||0]}`;return `${A.n}: ${A.goal[s-1]}.${s===1&&A.need?` (${A.need()})`:''}`;}
export function arcJournal(){const L=KEYS.filter(k=>arcStage(k)===1||arcStage(k)===2);return L.length?'<b class="sj">Their stories</b>'+L.map(k=>`<div class="side"><i></i>${ARCS[k].goal[arcStage(k)-1]} <small>(${PARTNERS[k]?PARTNERS[k].name:NPCDEF[k].name})</small></div>`).join(''):'';}
const speaker=w=>{if(w==='me')return playerSpeaker();if(PARTNERS[w]){const s=stray&&stray.k===w&&stray;return s?{...partnerSpeaker(w),at:()=>({x:s.x,y:s.y+1})}:partnerSpeaker(w);}
  const n=npcs.find(n=>n.type===w);return n?npcSpeaker(n):{k:w,name:NPCDEF[w].name,at:null};};
// play a list of [who, lines] as one conversation; the last one may end in a choice
let running=null;
function play(id,parts,done,opts){running=id;parts.forEach(([w,l],i)=>{const last=i===parts.length-1;say(speaker(w),l,last?{done:()=>{running=null;done&&done();},ask:opts}:{});});}
function set(id,s){pals.a[id]=s;renderQuests();setInvDirty(true);}
const give=(id,n)=>{const l=addItem(id,n);if(l)dropItem(id,l,player.x,player.y+1);};
// the choice at the end of a talk, and what they say to it
function choose(id){const A=ARCS[id];return A.opts.map(([label,reply],c)=>({t:label,run:()=>{if(arcStage(id)>=3)return;pals.c[id]=c;pals.d[id]=worldDay;if(A.pay)A.pay();set(id,3);stat('arcs');play(id,reply,()=>settle(id));}}));}
function settle(id){const A=ARCS[id];SFX.nice();toast(`${A.n}: ${A.perk[pals.c[id]]}`,'gold');if(PAL.includes(id)){dropStray();setPartner(id);partnerCheer(1.4);}}

// ---- a partner who walked out: the paper figure waiting where you fell out
let stray=null,arcT=4,cutT=0;
export const strayAt=()=>stray&&[stray.x,stray.y,stray.k];
function dropStray(){if(!stray)return;rigFree(stray.R);if(stray.friend)rigFree(stray.friend);stray=null;}
export function clearArcs(){dropStray();running=null;arcT=4;}
function placeStray(k){const at=arcPlace(k);if(!at)return;dropStray();const R=makeRig('p_'+k,{},'p_'+k);R.mesh.position.z=.16;stray={k,x:at[0],y:at[1],gy:at[1],R,t:0,friend:null};
  if(k==='snip'){stray.friend=makeRig('slime',{col:'#8fd16a'},'arcslime');stray.friend.mesh.position.z=.15;stray.friend.mesh.scale.set(.6,.6,1);}}
export const arcNear=()=>!!stray&&!running&&!player.dead&&state==='play'&&Math.hypot(player.x-stray.x,player.y+.9-stray.y)<3.2;
// Interact beside a partner who left: hear them out and answer. true when it opened
export function arcNow(){if(!arcNear()||dlgBusy())return false;const id=stray.k,A=ARCS[id];play(id,A.find,null,choose(id));return true;}
// talking to a townsperson whose arc has something to say comes before their usual lines. true when it opened
export function arcTalk(n){const id=n.type,A=ARCS[id];if(!A||PAL.includes(id)||dlgBusy())return false;const s=arcStage(id);
  if(!s&&A.want()){play(id,A.ask,()=>{set(id,1);toast(`${A.n}: ${A.goal[0]}.`,'good');});return true;}
  if((s===1||s===2)&&A.have()){if(s===1)set(id,2);play(id,A.row,null,choose(id));return true;}
  if(s===3&&worldDay>(pals.d[id]||0)){play(id,A.after[pals.c[id]||0],()=>set(id,4));return true;}return false;}
const busy=()=>!!boss||enemies.some(e=>!e.dying&&Math.hypot(e.x-player.x,e.y-player.y)<14);
export function updateArcs(dt){if(running&&!dlgBusy())running=null;const p=player;
  if(stray){const S=stray,R=S.R,fly=PARTNERS[S.k].fly;S.t+=dt;R.mesh.visible=true;R.mesh.position.set(S.x,S.y+(fly&&!reduceMotion()?Math.sin(S.t*2)*.12:0),.16);const f=p.x>S.x?0:Math.PI;R.mesh.rotation.y+=(f-R.mesh.rotation.y)*Math.min(1,dt*8);
    rigPlay(R,R.S.whole?'pidle':fly&&RIGS[R.k].clips.fly?'fly':'idle');if(fly)R.mat.uniforms.uTint.value.set(1.1,1.08,1.02);else setTint(R.mat,S.x,S.y);rigUpdate(R,dt);
    if(S.friend){const F=S.friend;F.mesh.position.set(S.x+1.3,S.gy-.62+Math.abs(Math.sin(S.t*3))*.25,.15);setTint(F.mat,S.x+1.3,S.y);rigPlay(F,RIGS.slime.clips.idle?'idle':Object.keys(RIGS.slime.clips)[0]);rigUpdate(F,dt);}
    if(Math.random()<dt*1.2)burst(S.x,S.y+.9,['#fbf5e6','#f1c04f'],1,.6,{grav:-1,life:.8});}
  // Snip, once the grudge is smaller, cuts shots out of the air
  cutT-=dt;if(cutT<=0&&arcPerk('snip',0)&&!p.dead){const i=projs.findIndex(q=>q.hostile&&Math.hypot(q.x-p.x,q.y-p.y-1)<2.6);if(i>=0){const q=projs[i];cutT=5;burst(q.x,q.y,['#fbf8f0','#d4483b'],12,4,{grav:3,life:.4});scene.remove(q.m);projs.splice(i,1);SFX.swing();floatText(q.x,q.y+.4,'snip!','nice');}}
  if((arcT-=dt)>0||state!=='play'||p.dead)return;arcT=1;
  const away=PAL.find(palAway);if(away?!stray||stray.k!==away:stray)away?placeStray(away):dropStray();
  const k=p.partner;if(!k||away||running||dlgBusy()||busy()||!palUp(k))return;const A=ARCS[k],s=arcStage(k);
  if(!s&&A.want()&&p.onGround)play(k,A.ask,()=>{set(k,1);toast(`${A.n}: ${A.goal[0]}.`,'good');});
  else if(s===1&&A.there()&&p.onGround)play(k,A.row,()=>leave(k));
  else if(s===3&&worldDay>(pals.d[k]||0))play(k,A.after[pals.c[k]||0],()=>{set(k,4);partnerCheer(1);});}
// they stay behind where you stand; whoever else is in your party steps in
function leave(k){const p=player;pals.d[k+'At']=[+(p.x-p.face*1.2).toFixed(2),+(p.y+(PARTNERS[k].fly?1.7:.62)).toFixed(2)];if(tileAt(Math.floor(p.x-p.face*1.2),Math.floor(p.y+.5))!==T.AIR)pals.d[k+'At'][0]=+p.x.toFixed(2);
  set(k,2);SFX.rustle(.4,.5);placeStray(k);const next=p.partners.find(q=>!palAway(q));setPartner(next||null);chapterCard(null,ARCS[k].n,`${PARTNERS[k].name} has stayed behind. Give it a moment, then go and talk.`,'A falling-out');}
// Ember's catch: called as you would die, once a day. true when it saved you
export function emberCatch(){const p=player;if(!arcPerk('ember',0)||pals.d.catch===worldDay)return false;pals.d.catch=worldDay;p.hp=Math.round(p.max*.3);p.inv_t=2;p.vy=Math.max(p.vy,8);burst(p.x,p.y+1,['#ff7a2d','#ffd66b','#fbf8f0'],50,8,{grav:-2,bright:1});SFX.potion();floatText(p.x,p.y+2.6,'Not yet!','nice');toast('Ember caught you.','gold');return true;}
export function arcDawn(){const d=worldDay;
  if(arcPerk('farmer',1)){give('bread',1);toast('The Farmer left a warm loaf for you.','good');}
  if(arcPerk('scout',0)&&d%4===0){give('tmap',1);toast('A parcel from the Cartographer: a map they could not make sense of.','good');}
  if(arcPerk('curator',0)){give('coin',40);toast('Museum visitors left 40 coins for you.','good');}
  if(arcPerk('curator',1)&&d%3===0){const id=['potion','cardpack','potregen'][(d/3|0)%3];give(id,1);toast(`Somebody left you a present at the museum: ${ITEMS[id].name}.`,'good');}}
// a speech-bubble mark on the map where a partner is waiting
export function drawArcMarks(g,S){const k=PAL.find(palAway),at=k&&arcPlace(k);if(!at)return;g.save();g.translate(at[0]*S,(H-at[1])*S);g.lineWidth=2;g.strokeStyle='#2a2130';g.fillStyle='#fbf5e6';g.beginPath();g.ellipse(0,-7,8,6,0,0,7);g.fill();g.stroke();g.fillStyle='#d4483b';for(const x of[-4,0,4]){g.beginPath();g.arc(x,-7,1.3,0,7);g.fill();}g.restore();}
