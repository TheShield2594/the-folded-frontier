// Smoke tests: boot, portraits from the rig, new world, the Hollow Archive, save/load through browser storage (IndexedDB, gzipped), seasonal routes and secrets in the save, the vertical layers and the clocktower, save code round trip, hand-made art (atlas cells, sheets and rig parts) loaded from files at boot and applied directly.
// They check that the game starts and its saves survive, not how it plays. Game state is read
// through `import('/src/game.js')`, which on the dev server returns the live modules.
import {test,expect} from '@playwright/test';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {makeServer} from '../server/save-server.mjs';

const SEED='smoke-test';

// Every test starts with an empty localStorage (a fresh browser context). Settings are set before
// the game boots on each load: no sound, no storybook intro, no tutorial hints.
test.beforeEach(async({page})=>{
  page.errors=[];
  page.on('pageerror',e=>page.errors.push(String(e)));
  // the web fonts load from Google and the browser asks for a favicon the game doesn't have: neither is
  // the game's fault, and the fonts can't load offline
  page.on('console',m=>{if(m.type()!=='error')return;const u=m.location().url||'';
    if(/^https?:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u)||/\/favicon\.ico$/.test(u))return;page.errors.push(`${m.text()} ${u}`.trim());});
  await page.addInitScript(()=>{
    localStorage.setItem('folded-frontier-settings',JSON.stringify({snd:false,intro:false,hints:false}));
  });
  await page.addInitScript(installSnapshot);
});
test.afterEach(async({page})=>{
  expect(page.errors,'console errors').toEqual([]);
});

// Waits until an async check in the page comes true. page.waitForFunction doesn't: it takes the promise an async predicate returns
// as a yes and goes on at once.
const until=(page,f,arg)=>expect.poll(()=>page.evaluate(f,arg),{timeout:60_000}).toBeTruthy();

async function boot(page){
  await page.goto('/');
  await expect(page.locator('#title')).toBeVisible();
  await until(page,async()=>{const g=await import('/src/game.js');return g.state==='title'&&g.booted;});
}

async function newSmallWorld(page){
  await page.click('#newBtn');
  await expect(page.locator('#newWorld')).toBeVisible();
  await page.fill('#seedIn',SEED);
  await page.click('#sizeSeg button[data-s="s"]');
  // pick a look: the next hair style and the second shirt color
  await page.click('#lookRows button[data-k="hairS"][data-d="1"]');
  await page.click('#lookRows button[data-k="tunic"][data-v="1"]');
  await expect(page.locator('#lookRows b[data-n="hairS"]')).toHaveText('Long');
  await page.click('#createBtn');
  await expect(page.locator('#title')).toBeHidden();
  await until(page,async()=>(await import('/src/game.js')).state==='play');
}

// A summary of the world and player that should come back unchanged after a save and load. It is
// installed on window so a test can take it in the same task as a load, before a frame runs.
function installSnapshot(){
  window.__snap=g=>{
    let h=2166136261;for(const a of[g.tiles,g.walls,g.meta])for(let i=0;i<a.length;i++)h=Math.imul(h^a[i],16777619)>>>0;
    const p=g.player;
    return {state:g.state,seed:g.seed,seedText:g.seedText,size:g.worldSize,W:g.W,H:g.H,tiles:h,time:g.worldTime,
      x:p.x,y:p.y,hp:p.hp,coins:p.coins,inv:JSON.stringify(p.inv),spawn:JSON.stringify(p.spawn),look:JSON.stringify(p.look),npcs:g.npcs.length};
  };
}
const snapshot=page=>page.evaluate(async()=>window.__snap(await import('/src/game.js')));
// Clicks a title/menu button whose handler loads the world synchronously and takes the snapshot right after.
const clickAndSnap=(page,id)=>page.evaluate(async id=>{const g=await import('/src/game.js');document.getElementById(id).click();return window.__snap(g);},id);
// the save as stored in the browser (IndexedDB), read after any save still being written
const savedWorld=page=>page.evaluate(async()=>(await import('/src/game.js')).storedSave());
// removes the stored save, as a fresh browser would have none
const dropSave=page=>page.evaluate(async()=>{await (await import('/src/game.js')).saveIdle();await new Promise((ok,no)=>{const q=indexedDB.open('folded-frontier');q.onerror=no;q.onsuccess=()=>{const t=q.result.transaction('saves','readwrite');t.objectStore('saves').delete('folded-frontier-save-v1');t.oncomplete=()=>{q.result.close();ok();};t.onerror=no;};});});

// Changes a generated world couldn't have on its own, so a load that regenerates the world instead
// of reading the save is caught.
function markWorld(page){
  return page.evaluate(async()=>{
    const g=await import('/src/game.js');
    g.player.coins=4321;g.addItem('torch',7);
    const x=Math.floor(g.W/3),y=g.surf[x]+5;g.tiles[y*g.W+x]=g.tiles[y*g.W+x]?0:g.T.DIRT;
  });
}

async function pauseGame(page){
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause')).toBeVisible();
  await until(page,async()=>(await import('/src/game.js')).state==='paused');
  // pausing saves; wait for the write to finish, so a reload right after finds it
  await page.evaluate(async()=>{await (await import('/src/game.js')).saveIdle();});
}

test('boots to the title screen with no console errors',async({page})=>{
  await boot(page);
  await expect(page.locator('#newBtn')).toBeVisible();
  // no save yet, so there is nothing to continue
  await expect(page.locator('#contBtn')).toBeHidden();
  // the frame loop is running: the title camera pans
  const x0=await page.evaluate(async()=>(await import('/src/game.js')).camT.x);
  await until(page,async x0=>(await import('/src/game.js')).camT.x!==x0,x0);
});

test('portraits and the look preview are pictures of the human rig, with its expressions',async({page})=>{
  await boot(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js');
    // the head's pixels (design rect around the face) as a string, to tell expressions apart
    const face=c=>Array.from(c.getContext('2d').getImageData(28,26,44,44).data).join();
    const out={bad:[],same:[],heads:g.RIGS.human.parts.find(p=>p.n==='head').v};
    for(const k of['player',...Object.keys(g.FOLK)]){const n=g.facePic(k),f0=face(n);
      if(n.width!==96||n.height!==144)out.bad.push(k);
      for(const e of['happy','surprised','sad','angry']){const c=g.facePic(k,e);if(face(c)===f0)out.same.push(k+':'+e);}
      if(k!=='player'&&(g.SHEETS[k].width!==96||g.SHEETS[k].height!==144))out.bad.push('sheet:'+k);}
    const l=g.lookPic({hairS:2,tunic:1});out.look=[l.width,l.height];return out;});
  expect(r.heads).toEqual(expect.arrayContaining(['','happy','surprised','sad','angry']));
  expect(r.bad).toEqual([]);
  expect(r.same).toEqual([]);
  expect(r.look).toEqual([96,144]);
});

test('creates a small world and spawns the player',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const s=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),p=g.player;
    return {W:g.W,H:g.H,size:g.worldSize,seedText:g.seedText,x:p.x,y:p.y,hp:p.hp,dead:p.dead,visible:p.mesh.visible,
      inv:p.inv.filter(Boolean).map(i=>i.id),look:p.look,saved:!!(await g.storedSave())};
  });
  expect(s.size).toBe('s');
  expect(s.seedText).toBe(SEED);
  expect(s.x).toBeGreaterThan(0);expect(s.x).toBeLessThan(s.W);
  expect(s.y).toBeGreaterThan(0);expect(s.y).toBeLessThan(s.H);
  expect(s.hp).toBeGreaterThan(0);
  expect(s.dead).toBeFalsy();
  expect(s.visible).toBe(true);
  expect(s.inv).toEqual(expect.arrayContaining(['copperpick','coppersword','torch']));
  // the look picked in the dialog
  expect(s.look).toMatchObject({hairS:1,tunic:1});
  // a new world is saved right away
  expect(s.saved).toBe(true);
  await expect(page.locator('canvas').first()).toBeVisible();
});

test('the storybook intro reads its pages, turns them and can be skipped',async({page})=>{
  await boot(page);
  // turn the intro on for this world (the tests boot with it off); no sound, so the pages are timed, not spoken
  await page.evaluate(async()=>{(await import('/src/game.js')).SET.intro=true;});
  await page.click('#newBtn');
  await page.fill('#seedIn',SEED);
  await page.click('#sizeSeg button[data-s="s"]');
  await page.click('#createBtn');
  await until(page,async()=>(await import('/src/game.js')).state==='intro');
  const pages=await page.evaluate(async()=>(await import('/src/game.js')).INTRO.length);
  expect(pages).toBeGreaterThanOrEqual(5);
  await expect(page.locator('#introNo')).toHaveText(`1 / ${pages}`);
  await expect(page.locator('#introTxt p').first()).toContainText('First Page');
  // once the narration has started (its first paragraph shows), Space turns the page
  await expect(page.locator('#introTxt p.on').first()).toBeVisible();
  await page.keyboard.press(' ');
  await expect(page.locator('#introNo')).toHaveText(`2 / ${pages}`);
  await expect(page.locator('#introTxt p').first()).toContainText('Folders');
  expect(await page.evaluate(async()=>(await import('/src/game.js')).state)).toBe('intro');
  // Space on the focused Skip button skips (instead of turning the page), as Esc does
  await page.focus('#introSkip');await page.keyboard.press(' ');
  await until(page,async()=>{const g=await import('/src/game.js');return g.state==='play'||g.state==='talk';});
  await expect(page.locator('#intro')).toBeHidden();
});

test('saves to browser storage and continues the same world after a reload',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  await markWorld(page);
  await pauseGame(page);
  const before=await snapshot(page);
  expect(before.coins).toBe(4321);

  await page.reload();
  await expect(page.locator('#title')).toBeVisible();
  await expect(page.locator('#contBtn')).toBeVisible();
  const after=await clickAndSnap(page,'contBtn');
  expect(after).toEqual({...before,state:'play'});
});

// Saves live in IndexedDB, gzipped (no longer held to localStorage's ~5M characters): the main record holds the JSON without
// the tile arrays, which go in 64-column region records, and a save writes only the regions that changed. A save left in
// localStorage by an older build, or in IndexedDB as one record, still loads; the next save moves it over.
test('saves are stored gzipped in IndexedDB by region, and older saves move over',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  await markWorld(page);
  await pauseGame(page);
  const before=await snapshot(page),saved=await savedWorld(page);
  const rec=await page.evaluate(()=>new Promise((ok,no)=>{const q=indexedDB.open('folded-frontier');q.onerror=no;q.onsuccess=()=>{const t=q.result.transaction('saves','readonly'),r=t.objectStore('saves').get('folded-frontier-save-v1');
    t.oncomplete=()=>{const v=r.result;q.result.close();ok({gz:v.z instanceof Uint8Array&&v.z[0]===0x1f&&v.z[1]===0x8b,bytes:v.z.length,legacy:localStorage.getItem('folded-frontier-save-v1')});};};}));
  expect(rec.gz).toBe(true);
  expect(rec.legacy).toBeNull();
  expect(rec.bytes).toBeLessThan(JSON.stringify(saved).length/4);
  // one region record per 64 columns; dig one tile and only its region is written again, and the world reads back the same
  const reg=await page.evaluate(async()=>{const g=await import('/src/game.js');const keys=await new Promise((ok,no)=>{const q=indexedDB.open('folded-frontier');q.onerror=no;
      q.onsuccess=()=>{const r=q.result.transaction('saves','readonly').objectStore('saves').getAllKeys();r.onsuccess=()=>{q.result.close();ok(r.result);};};});
    const x=Math.floor(g.W/2)+5,y=g.surf[x]-4;g.tiles[y*g.W+x]=g.tiles[y*g.W+x]?0:g.T.DIRT;await g.save();const one=g.savedRegions();await g.save();const none=g.savedRegions();
    const sv=await g.storedSave(),t=Uint8Array.from(atob(sv.tiles),c=>c.charCodeAt(0));let diff=0;for(let i=0;i<g.N;i++)if(t[i]!==g.tiles[i])diff++;
    return {regions:keys.filter(k=>k.startsWith('folded-frontier-save-v1:r:')).length,want:Math.ceil(g.W/64),one,none,diff};});
  expect(reg).toEqual({regions:reg.want,want:reg.want,one:1,none:0,diff:0});
  // another tab's save lands in between (its own write id on the main record): this tab's next save writes every region
  // again instead of mixing its regions with the other tab's, and the save still reads back whole
  const tab=await page.evaluate(async()=>{const g=await import('/src/game.js');await g.saveIdle();
    await new Promise((ok,no)=>{const q=indexedDB.open('folded-frontier');q.onerror=no;q.onsuccess=()=>{const t=q.result.transaction('saves','readwrite'),s=t.objectStore('saves'),r=s.get('folded-frontier-save-v1');
      r.onsuccess=()=>{const m=r.result;m.id+=1;s.put(m,'folded-frontier-save-v1');};t.oncomplete=()=>{q.result.close();ok();};t.onerror=no;};});
    const x=Math.floor(g.W/2)+9,y=g.surf[x]-4;g.tiles[y*g.W+x]=g.tiles[y*g.W+x]?0:g.T.DIRT;const ok=await g.save();
    return {ok,regions:g.savedRegions(),want:Math.ceil(g.W/64),read:!!(await g.storedSave())};});
  expect(tab).toEqual({ok:true,regions:tab.want,want:tab.want,read:true});

  await dropSave(page);
  await page.evaluate(sv=>localStorage.setItem('folded-frontier-save-v1',JSON.stringify(sv)),saved);
  await page.reload();
  await boot(page);
  await expect(page.locator('#contBtn')).toBeVisible();
  const after=await clickAndSnap(page,'contBtn');
  expect(after).toEqual({...before,state:'play'});
  const moved=await page.evaluate(async()=>{const g=await import('/src/game.js');const ok=await g.save();return {ok,legacy:localStorage.getItem('folded-frontier-save-v1'),seed:(await g.storedSave()).seed};});
  expect(moved).toEqual({ok:true,legacy:null,seed:saved.seed});
});

// The Huge size (1800 × 450): its save is too big for localStorage, so it only fits since saves moved to IndexedDB, and the
// lighting queue grows with the world (sizeLight), so the whole sky still lights.
test('a Huge world generates, lights and saves, and builds chunk meshes only near the camera',async({page})=>{
  await boot(page);
  await page.click('#newBtn');
  await page.click('#sizeSeg button[data-s="h"]');
  await expect(page.locator('#sizeNote')).toContainText('1800 × 450');
  await page.click('#nwCancel');
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js');g.newWorld(4242,'h','4242');
    g.ensureLit(0,g.W-1);let dark=0;for(let x=0;x<g.W;x++)if(g.sky[(g.H-1)*g.W+x]!==15)dark++;
    const ok=await g.save(),sv=await g.storedSave(),B=g.BIO;
    // chunk meshes only near the camera: a jump across the world builds the new view at once and lets the old one go
    const all=g.CW*g.CHH,near=g.builtChunks(),key=(x,y)=>Math.floor(y/32)*g.CW+Math.floor(x/32),py=g.surf[1500];
    for(let i=0;i<20;i++)g.updateChunks(g.player.x,g.player.y);const settled=g.builtChunks(),home=key(g.player.x,g.player.y);
    g.updateChunks(1500,py);const moved={here:!!g.chunks[key(1500,py)],home:!!g.chunks[home]};
    g.markChunk(200,200);g.markChunk(1500,py);g.updateChunks(1500,py);
    return {W:g.W,H:g.H,dark,ok,w:sv.w,size:sv.size,chars:JSON.stringify(sv).length,dun:['clock','arch','scrap','temple','obs'].filter(k=>B.dun[k]).length,deep:!!B.deep,isl:B.sky.is.length,
      all,near,settled,moved,dirty:g.dirty.size};});
  expect(r).toMatchObject({W:1800,H:450,dark:0,ok:true,w:1800,size:'h',deep:true});
  expect(r.chars).toBeGreaterThan(4e6);
  expect(r.dun).toBe(5);
  expect(r.isl).toBeGreaterThan(10);
  expect(r.near).toBeGreaterThan(0);
  expect(r.settled).toBeLessThan(r.all/10);
  expect(r.moved).toEqual({here:true,home:false});
  expect(r.dirty).toBe(0);
});

// Light is worked out per 32-column band when something first reads it (world.js, ensureLit), each band from a window wide
// enough that it matches lighting the whole world at once; edits relight the lit bands (computeLightStrip).
test('lighting band by band matches the whole world, before and after edits',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js');
    const diff=()=>{const s=g.sky.slice(),b=g.blk.slice();g.computeLight();let d=0;for(let i=0;i<g.N;i++)if(s[i]!==g.sky[i]||b[i]!==g.blk[i])d++;return d;};
    g.rebuildAll();const near=g.litBands(),nb=Math.ceil(g.W/32);
    g.resetLight();for(const k of[...Array(nb).keys()].reverse())g.ensureLit(k*32);const fresh=diff();
    // light only round the player, then dig and place torches across band edges, relighting as the frame loop does
    g.resetLight();const px=Math.floor(g.player.x);g.ensureLit(px-40,px+40);
    for(const dx of[-33,-32,-1,0,31,32,64,90]){const x=px+dx,y=g.surf[x]-3,i=y*g.W+x;g.tiles[i]=g.T.TORCH;g.tiles[i-g.W]=0;g.computeLightStrip(x-17,x+17);}
    g.ensureLit(0,g.W-1);return {near,nb,fresh,edits:diff()};});
  expect(r.near).toBeLessThan(r.nb);
  expect(r.fresh).toBe(0);
  expect(r.edits).toBe(0);
});

// A stored save with a region missing can't be read: boot copies its records to a backup key and says so on the title,
// instead of treating it as no save and letting a new world's first save replace it.
test('a region save that can\'t be read is kept as a backup, not overwritten',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  await pauseGame(page);
  await page.evaluate(()=>new Promise((ok,no)=>{const q=indexedDB.open('folded-frontier');q.onerror=no;q.onsuccess=()=>{const t=q.result.transaction('saves','readwrite');
    t.objectStore('saves').delete('folded-frontier-save-v1:r:0002');t.oncomplete=()=>{q.result.close();ok();};t.onerror=no;};}));
  // boot() loads the page again; then load it once more, which must not copy the same save twice
  await boot(page);
  await expect(page.locator('.toast',{hasText:'could not be loaded'})).toBeVisible();
  await page.reload();
  await until(page,async()=>(await import('/src/game.js')).booted);
  const keys=await page.evaluate(()=>new Promise((ok,no)=>{const q=indexedDB.open('folded-frontier');q.onerror=no;q.onsuccess=()=>{const r=q.result.transaction('saves','readonly').objectStore('saves').getAllKeys();
    r.onsuccess=()=>{q.result.close();ok(r.result);};};}));
  const bk=keys.filter(k=>k.startsWith('folded-frontier-save-v1-backup-'));
  expect(bk.filter(k=>!k.includes(':r:')).length).toBe(1);
  expect(bk.filter(k=>k.includes(':r:')).length).toBeGreaterThan(3);
  // the failed load is reported to the console on purpose; filtered last, since the message can arrive after the page has booted
  page.errors=page.errors.filter(e=>!e.includes('Could not load the save'));
});

// New worlds are generated in a worker (src/genworker.js) with its own module hub (tools/vite-genhub.mjs), where every
// runtime name is a no-op stub: the same seed built there and on the main thread must give the same world, so generation
// that started to call runtime code would show up here. Chest contents are rolled with Math.random, so only their spots
// are compared.
test('a world generated in the worker is the same as one generated on the main thread',async({page})=>{
  await boot(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js');
    const sum=()=>{let h=2166136261;for(const a of[g.tiles,g.walls,g.meta,g.surf])for(let i=0;i<a.length;i++)h=Math.imul(h^a[i],16777619)>>>0;
      return {W:g.W,H:g.H,h,bio:JSON.stringify(g.BIO),chests:[...g.chests.keys()].sort((a,b)=>a-b).join(),seed:g.seed,avg:g.surfAvg,spawn:JSON.stringify(g.player.spawn)};};
    const out={};for(const size of['s','m']){const pre=await g.genInWorker(4242,size);if(!pre)return {worker:false};
      g.newWorld(4242,size,'4242',undefined,pre);const a=sum();g.newWorld(4242,size,'4242');const b=sum();out[size]={a,b,chests:b.chests.split(',').length};}
    return out;});
  expect(r.worker).not.toBe(false);
  for(const size of['s','m']){expect(r[size].a).toEqual(r[size].b);expect(r[size].chests).toBeGreaterThan(10);}
});

// The map view toggle (issue #159): the Minimap key cycles the corner window, the big overlay and hidden, and the choice is kept
// in the settings; the full map opens on the player and zooms (wheel, keys) and pans (drag); its picture is kept up to date a
// strip at a time instead of being redrawn whole.
test('the minimap modes cycle, and the full map zooms, pans and redraws only what changed on a Huge world',async({page})=>{
  await boot(page);
  await page.click('#newBtn');await page.fill('#seedIn','4242');await page.click('#sizeSeg button[data-s="h"]');await page.click('#createBtn');
  await expect(page.locator('#title')).toBeHidden({timeout:60000});
  await until(page,async()=>(await import('/src/game.js')).state==='play');
  const mode=()=>page.evaluate(async()=>{const g=await import('/src/game.js');return {m:g.SET.mini,saved:JSON.parse(localStorage.getItem('folded-frontier-settings')).mini};});
  await expect(page.locator('#miniWrap')).toBeVisible();await expect(page.locator('#mapOv')).toBeHidden();
  await page.keyboard.press('n');
  await expect(page.locator('#mapOv')).toBeVisible();await expect(page.locator('#miniWrap')).toBeHidden();
  expect(await mode()).toEqual({m:'overlay',saved:'overlay'});
  await page.waitForFunction(()=>document.getElementById('mapOv').width>100);
  // the overlay doesn't pause play and stays out of the way of the backpack
  expect(await page.evaluate(async()=>(await import('/src/game.js')).state)).toBe('play');
  await page.keyboard.press('e');await expect(page.locator('#mapOv')).toBeHidden();await page.keyboard.press('e');await expect(page.locator('#mapOv')).toBeVisible();
  await page.keyboard.press('n');
  await expect(page.locator('#mapOv')).toBeHidden();await expect(page.locator('#miniWrap')).toBeHidden();
  expect(await mode()).toEqual({m:'off',saved:'off'});
  await page.keyboard.press('n');
  await expect(page.locator('#miniWrap')).toBeVisible();
  expect(await mode()).toEqual({m:'corner',saved:'corner'});

  // the full map opens on the player at a readable zoom
  await page.keyboard.press('m');
  await expect(page.locator('#map')).toBeVisible();
  const mv=()=>page.evaluate(async()=>{const g=await import('/src/game.js');return {x:g.mv.x,y:g.mv.y,s:g.mv.s,px:g.player.x,W:g.W};});
  const a=await mv();
  expect(a.s).toBe(4);expect(Math.abs(a.x-a.px)).toBeLessThan(1);
  const box=await page.locator('#mapC').boundingBox();
  expect(box.width).toBeGreaterThan(600);
  const cx=box.x+box.width/2,cy=box.y+box.height/2;
  // the wheel zooms in around the cursor, which stays over the same spot
  await page.mouse.move(cx,cy);await page.mouse.wheel(0,-400);
  await page.waitForFunction(s=>import('/src/game.js').then(g=>g.mv.s>s),a.s);
  const b=await mv();expect(Math.abs(b.x-a.x)).toBeLessThan(.5);
  // dragging pans: the map follows the pointer
  await page.mouse.down();await page.mouse.move(cx-200,cy,{steps:4});await page.mouse.up();
  const c=await mv();expect(c.x-b.x).toBeGreaterThan(100/c.s);
  await page.click('#mapMe');
  const d=await mv();expect(Math.abs(d.x-d.px)).toBeLessThan(1);
  // zoomed all the way out, the whole world fits and sits in the middle
  const cam0=await page.evaluate(async()=>(await import('/src/game.js')).camDist);
  for(let i=0;i<12;i++)await page.keyboard.press('-');
  // the map's zoom keys leave the play camera alone
  expect(await page.evaluate(async()=>(await import('/src/game.js')).camDist)).toBe(cam0);
  const e=await mv();expect(e.s*e.W).toBeLessThanOrEqual(box.width+1);expect(e.x).toBeCloseTo(e.W/2,3);
  await page.keyboard.press('Escape');
  await expect(page.locator('#map')).toBeHidden();

  // the picture is repainted a strip at a time: all of it once, then only marked strips (and one more in turn)
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js');const n=Math.ceil(g.W/g.MSTRIP);
    g.mapAll();g.paintMap();const all=g.mapPainted;g.paintMap();const idle=g.mapPainted;
    let x=1000,y=g.surf[x]-10;while(!g.tiles[y*g.W+x])y--;g.explored[y*g.W+x]=0;g.reveal(x+.5,y+.5,.6);g.paintMap();const one=g.mapPainted;
    const px=g.mbx.getImageData(x,g.H-1-y,1,1).data,dark=px[0]===34&&px[1]===27&&px[2]===40;
    return {n,all,idle,one,dark};});
  expect(r.all).toBe(r.n);expect(r.idle).toBe(1);expect(r.one).toBeLessThanOrEqual(2);expect(r.dark).toBe(false);
});

test('seasonal routes undo themselves over a year, and secrets and records are saved',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const s=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),count=t=>{let n=0;for(let i=0;i<g.N;i++)if(g.tiles[i]===t)n++;return n;};
    const start=g.tiles.slice(),day=g.worldDay,seen={};
    // walk the seasons one at a time from summer back round to the season the world started in
    for(const d of[5,10,15,20]){g.setWorldDay(day+d);g.seasonWorld();seen[g.season().k]={thin:count(g.T.THIN),drift:count(g.T.DRIFT)};}
    let diff=0;for(let i=0;i<g.N;i++)if(g.tiles[i]!==start[i])diff++;
    g.setWorldDay(day);g.angler.rec.minnow=12;await g.save();
    const d=await g.storedSave();
    return {seen,diff,sea:d.bio.sea,sec:d.bio.sec,rec:d.angler.rec};
  });
  expect(s.seen.winter.thin).toBeGreaterThan(0);
  expect(s.seen.summer.thin+s.seen.summer.drift).toBe(0);
  expect(s.diff).toBe(0);
  expect(s.sea.po.length+s.sea.fl.length).toBeGreaterThan(0);
  expect(s.sec.fake.length).toBeGreaterThan(0);
  expect(s.sec.ink.length).toBeGreaterThan(0);
  expect(s.rec).toEqual({minnow:12});
});

test('elite traits and the meteor shower, eclipse and migration events run',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),p=g.player,out={};
    // one elite of every trait: it spawns, moves, draws its trait mark, is defeated (explosive ones burst after a fuse)
    for(const k of Object.keys(g.TRAITS)){const e=g.makeElite(g.spawnEnemy('slime',p.x+6,p.y+2),k);g.updateEnemies(1/30);g.hurtEnemy(e,99999,1);}
    for(let i=0;i<12;i++)g.updateEnemies(.1);
    out.traits=Object.keys(g.bestiary.slime.tr).sort();out.left=g.enemies.length;
    const rnd=Math.random;
    // meteor shower at dusk: a crater far from town gets ore
    g.wev.cd=0;g.setWorldDay(5);Math.random=()=>.2;g.evDusk();Math.random=rnd;out.meteor=g.wev.k;
    const top=x=>{let y=Math.min(g.H-8,g.surf[x]+24);while(y>4&&!g.isSolid(x,y))y--;return y;},nat=[g.T.GRASS,g.T.DIRT,g.T.SAND,g.T.SNOW,g.T.STONE];
    let x=g.SPAWNX+30;while(x<g.W-8&&!nat.includes(g.tileAt(x,top(x))))x++;const y=top(x);
    const ores=[g.T.GOLD,g.T.FROST,g.T.INKORE,g.T.EMBERORE,g.T.FOIL],ore=()=>{let n=0;for(let dx=-4;dx<=4;dx++)for(let dy=-4;dy<=2;dy++)if(ores.includes(g.tileAt(x+dx,y+dy)))n++;return n;};
    const o0=ore();g.meteorStrike(x,y);out.ore=ore()-o0;for(let i=0;i<8;i++)g.updateEvents(.5,21);g.evDawn();out.afterDawn=g.wev.k;
    // eclipse: pending in the morning, starts at its hour, darkens the sky, ends at dusk
    g.wev.cd=0;g.wev.pend='eclipse';g.wev.at=11;g.updateEvents(1/30,12);out.eclipse=g.wev.k;for(let i=0;i<40;i++)g.updateEvents(.5,12);out.eclF=g.eclF;g.spawnLogic(1);g.evDusk();out.afterDusk=g.wev.k;
    // migration: its foes turn up in the target biome, and defeating enough of them ends it with a reward
    g.wev.mig={from:'snow',to:'forest',days:3,n:0,goal:3};Math.random=()=>.1;out.pick=g.migPick('forest',false,false);Math.random=rnd;g.updateEvents(1/30,12);
    const coins=p.coins+g.countItem('coin');for(let i=0;i<3;i++)g.evKill({mig:true});out.mig=g.wev.mig;out.paid=p.coins+g.countItem('coin')>coins;
    return out;
  });
  expect(r.traits).toEqual(Object.keys(await page.evaluate(async()=>(await import('/src/game.js')).TRAITS)).sort());
  expect(r.meteor).toBe('meteor');
  expect(r.ore).toBeGreaterThan(0);
  expect(r.afterDawn).toBeNull();
  expect(r.eclipse).toBe('eclipse');
  expect(r.eclF).toBeGreaterThan(.5);
  expect(r.afterDusk).toBeNull();
  expect(['foldfox','flurry','snowroll','frostpuff']).toContain(r.pick);
  expect(r.mig).toBeNull();
  expect(r.paid).toBe(true);
});

test('every foe and boss is a paper rig that poses for what it is doing',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),p=g.player,out={noRig:[],clips:{},pics:[]};
    const clear=()=>{for(const e of g.enemies)g.removeEnemy(e);g.enemies.length=0;g.setBoss(null);};
    // each foe spawns on its rig and is stepped through its AI states; the clip it plays in each is recorded
    const ACTS=[null,'wind','dash','open','dive','puff','aim','strike','fuse','hang','leap','exposed','swoop','volley','lunge','fire','shred','fold','chime'];
    for(const k of Object.keys(g.EN)){if(g.EN[k].worm&&k!=='lev')continue;const e=g.spawnEnemy(k,p.x+5,p.y+3);if(!e.rig||e.rig.k!==g.FOERIG[g.EN[k].sheet][0])out.noRig.push(k);
      const seen=new Set();for(const a of ACTS){for(const o of g.enemies){o.act=a;o.at=5;o.shots=3;o.next='fire';o.st2=1;}g.updateEnemies(1/30);seen.add(e.rig.c);}
      out.clips[k]=[...seen].sort();for(const o of g.enemies)if(o.parent&&!o.rig)out.noRig.push(o.type);clear();
      // the bestiary sketch is a still of the rig
      const s=g.SHEETS[g.EN[k].sheet];if(!s||s.width!==g.EN[k].fw||s.height!==g.EN[k].fh)out.pics.push(k);}
    // the Mainspring's hands keep time
    const m=g.spawnEnemy('mainspring',p.x+5,p.y+4);m.act=null;g.updateEnemies(1/30);const h0=m.rig.abs[m.rig.d.pi.handM];for(let i=0;i<10;i++)g.updateEnemies(1/30);out.tick=m.rig.abs[m.rig.d.pi.handM]!==h0;clear();
    out.sheets=['crumple','crane','folio','unfolded','wraith'].filter(k=>g.SHEETS[k+'T']&&g.SHEETS[k+'T'].image.width===g.EN[k].fw*2);
    return out;});
  expect(r.noRig).toEqual([]);
  expect(r.pics).toEqual([]);
  expect(r.sheets).toEqual([]);
  expect(r.tick).toBe(true);
  for(const[k,c]of[['scarab','open'],['clockbug','open'],['toadstool','wind'],['dunefin','flop'],['sunkite','dive'],['frostpuff','puff'],['inkwisp','strike'],['foldfox','wind'],['cracker','fuse'],['ashspider','hang'],
    ['crane','swoop'],['lev','lunge'],['folio','turn'],['unfolded','shred'],['mainspring','chime']])expect(r.clips[k],k).toContain(c);
});

test('new worlds get sky islands, the Pressed Deep and the Folded Clocktower, which can be cleared and is saved',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const s=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),B=g.BIO,d=B.dun.clock,P=g.player;
    // the deep band keeps an unbroken crust: every column has at least three slate tiles in a row
    let holes=0;for(let x=0;x<g.W;x++){let run=0,best=0;for(let y=B.deep[0]-4;y<=B.deep[1]+4;y++){const t=g.tiles[y*g.W+x];run=t===g.T.DEEP||t===g.T.MACHINE?run+1:0;best=Math.max(best,run);}if(best<3)holes++;}
    // template cell (column, row from the top) to tile; walk through the tower by calling the dungeon code directly
    const at=(c,r)=>g.tiles[(d.y+d.h-1-r)*g.W+d.x+c],put=(c,r)=>{P.x=d.x+c+.5;P.y=d.y+d.h-1-r;P.vx=P.vy=0;P.onGround=true;},tick=()=>{for(let k=0;k<4;k++)g.updateDungeons(.3);};
    g.gateAt(d.x,d.y+1);const shut=at(0,38)===g.T.GATE;g.quests.crane=true;g.gateAt(d.x,d.y+1);const door=at(0,38);
    g.crankAt(d.x+20,d.y+8);await new Promise(r=>setTimeout(r,900));const puzzle=at(1,24);
    put(8,17);tick();const mini=g.enemies.find(e=>e.type==='sentinel');g.hurtEnemy(mini,1e6,1);for(let k=0;k<30;k++)g.updateEnemies(.05);tick();const arena=at(12,10);
    put(4,9);tick();const b=g.boss&&g.boss.type;g.boss.act=null;g.hurtEnemy(g.boss,1e6,1);for(let k=0;k<120;k++)g.updateEnemies(.05);tick();
    const reward=g.chests.get((d.y+d.h-1-9)*g.W+d.x+16);
    await g.save();const sv=await g.storedSave();
    // a save from before the layers (v3, no sky, deep or dungeon data) still loads; it gets no deep layer
    const old=JSON.parse(JSON.stringify(sv));old.v=3;delete old.bio.sky;delete old.bio.dun;delete old.bio.deep;g.loadWorld(old);
    return {H:g.H,holes,islands:sv.bio.sky.is.length,shut,door,puzzle,arena,b,clock:g.quests.clock,roof:at(10,1),wings:!!reward&&reward.some(i=>i&&i.id==='clockwings'),st:sv.bio.dun.clock.st,
      T:{AIR:g.T.AIR,PLATFORM:g.T.PLATFORM},oldDeep:g.BIO.deep||null,oldDun:typeof g.BIO.dun};
  });
  expect(s.H).toBe(200);
  expect(s.holes).toBe(0);
  expect(s.islands).toBeGreaterThan(2);
  expect(s.shut).toBe(true);
  expect(s.door).toBe(s.T.AIR);
  expect(s.puzzle).toBe(s.T.PLATFORM);
  expect(s.arena).toBe(s.T.PLATFORM);
  expect(s.b).toBe('mainspring');
  expect(s.clock).toBe(true);
  expect(s.roof).toBe(s.T.AIR);
  expect(s.wings).toBe(true);
  expect(s.st).toMatchObject({e:1,g:1,m:1,c:1});
  expect(s.oldDeep).toBeNull();
  expect(s.oldDun).toBe('object');
});

test('new worlds get the Hollow Archive: a seam, a crank and a torn curtain, the Warden, the Bookmoth, and a key to the Lost Stacks',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const s=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),d=g.BIO.dun.arch,P=g.player,T=g.T,out={};
    // template cell (column, row from the top) to world cell; walk through by calling the dungeon code directly
    const xy=(c,r)=>[d.x+c,d.y+d.h-1-r],at=(c,r)=>{const[x,y]=xy(c,r);return g.tiles[y*g.W+x];},put=(c,r)=>{const[x,y]=xy(c,r);P.x=x+.5;P.y=y;P.vx=P.vy=0;P.onGround=true;},
      tick=()=>{for(let k=0;k<4;k++){put(...tick.at);g.updateDungeons(.3);}},wait=ms=>new Promise(r=>setTimeout(r,ms));
    // the whole template came through the rest of world generation
    const want={'#':T.SEAL,S:T.SEAM,P:T.RIP,K:T.CRANK,L:T.PEEL,E:T.GATE,G:T.GATE,A:T.GATE,B:T.GATE,r:T.ROPE};let diff=0;
    g.DUNGEONS.arch.rows.forEach((row,r)=>[...row].forEach((ch,c)=>{if(want[ch]!=null&&at(c,r)!==want[ch])diff++;}));out.diff=diff;out.lay=g.layerAt(...xy(5,40));
    g.gateAt(...xy(0,4));out.shut=at(0,4)===T.GATE;g.quests.lev=true;g.gateAt(...xy(0,4));out.door=at(0,4);
    put(9,13);g.trickAt(T.SEAM,...xy(11,12));out.seamNoTool=at(11,12)===T.SEAM;g.addItem('ripper',1);g.trickAt(T.SEAM,...xy(11,12));await wait(600);out.seam=[11,12,13].map(r=>at(11,r));
    g.crankAt(...xy(16,13));await wait(900);out.gateG=[2,3,4].map(c=>at(c,14));
    put(6,20);g.addItem('needle',1);g.trickAt(T.RIP,...xy(9,18));await wait(800);out.curtain=[17,18,19,20].map(r=>at(9,r));
    tick.at=[8,30];tick();const mini=g.enemies.find(e=>e.type==='warden');out.mini=!!mini&&mini.elite;g.hurtEnemy(mini,1e6,1);for(let k=0;k<30;k++)g.updateEnemies(.05);tick();out.gateA=at(11,31);
    tick.at=[4,45];tick();out.boss=g.boss&&g.boss.type;g.boss.act=null;g.hurtEnemy(g.boss,1e6,1);for(let k=0;k<120;k++)g.updateEnemies(.05);tick();
    out.quest=!!g.quests.arch;out.B=[43,44,45].map(r=>at(22,r));const[rx,ry]=xy(16,45),rw=g.chests.get(ry*g.W+rx);out.key=!!rw&&rw.some(i=>i&&i.id==='archkey');
    // the Lost Stacks open only with the key
    const st=g.BIO.dun.stacks,s0=st[0];out.stacks=st.length;g.stacksAt(s0[0],s0[1]);out.locked=g.tiles[s0[1]*g.W+s0[0]]===T.STACKS;
    g.addItem('archkey',1);const n0=g.META.stats.stacks||0;g.stacksAt(s0[0],s0[1]+1);g.stacksAt(s0[0],s0[1]);out.once=(g.META.stats.stacks||0)-n0;await wait(600);out.open=[0,1,2].map(k=>g.tiles[(s0[1]+k)*g.W+s0[0]]);
    await g.save();const sv=await g.storedSave();out.st=sv.bio.dun.arch.st;out.saved=sv.bio.dun.stacks[0][2];
    // a save from before the Archive keeps its terrain: it gets neither the Archive nor the Lost Stacks
    const old=JSON.parse(JSON.stringify(sv));delete old.bio.dun.arch;delete old.bio.dun.stacks;g.loadWorld(old);out.oldArch=g.BIO.dun.arch;out.oldStacks=g.BIO.dun.stacks;out.oldClock=!!g.BIO.dun.clock;
    out.T={AIR:T.AIR,ROPE:T.ROPE,PLATFORM:T.PLATFORM,SEWN:T.SEWN};return out;
  });
  const{AIR,ROPE,PLATFORM,SEWN}=s.T;
  expect(s.diff).toBe(0);
  expect(s.lay).toBe('archive');
  expect(s.shut).toBe(true);
  expect(s.door).toBe(AIR);
  expect(s.seamNoTool).toBe(true);
  expect(s.seam).toEqual([AIR,AIR,AIR]);
  expect(s.gateG).toEqual([PLATFORM,ROPE,PLATFORM]);
  expect(s.curtain).toEqual([SEWN,AIR,AIR,AIR]);
  expect(s.mini).toBe(true);
  expect(s.gateA).toBe(PLATFORM);
  expect(s.boss).toBe('bookmoth');
  expect(s.quest).toBe(true);
  expect(s.B).toEqual([AIR,AIR,AIR]);
  expect(s.key).toBe(true);
  expect(s.stacks).toBe(2);
  expect(s.locked).toBe(true);
  expect(s.open).toEqual([AIR,AIR,AIR]);
  expect(s.once).toBe(1);
  expect(s.st).toMatchObject({e:1,g:1,m:1,c:1});
  expect(s.saved).toBe(1);
  expect(s.oldArch).toBeNull();
  expect(s.oldStacks).toBeNull();
  expect(s.oldClock).toBe(true);
});

test('new worlds get the Origami Observatory among the sky islands: a fold to the crank, the Stargazer, the Starfold, and a lens for the Star Vaults',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const s=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),d=g.BIO.dun.obs,P=g.player,T=g.T,out={};
    // template cell (column, row from the top) to world cell; walk through by calling the dungeon code directly
    const tpl=g.DUNGEONS.obs.rows,G=28,xy=(c,r,o=d)=>[o.x+c,o.y+(tpl.length-1-G)+(G-r)],at=(c,r,o=d)=>{const[x,y]=xy(c,r,o);return g.tiles[y*g.W+x];},
      put=(c,r)=>{const[x,y]=xy(c,r);P.x=x+.5;P.y=y;P.vx=P.vy=0;P.onGround=true;},cell=()=>[Math.floor(P.x),Math.floor(P.y)],
      tick=()=>{for(let k=0;k<4;k++){put(...tick.at);g.updateDungeons(.3);}},wait=ms=>new Promise(r=>setTimeout(r,ms));
    // the whole template came through the rest of world generation, in the sky over the islands
    const want={'#':T.DOME,Q:T.CREASE,q:T.CREASE,K:T.CRANK,L:T.PEEL,V:T.SCOPE,Y:T.SKYSTONE,U:T.CLOUD,E:T.GATE,G:T.GATE,A:T.GATE,B:T.GATE,r:T.ROPE};
    const diff=o=>{let n=0;tpl.forEach((row,r)=>[...row].forEach((ch,c)=>{if(want[ch]!=null&&at(c,r,o)!==want[ch])n++;}));return n;};
    out.diff=diff(d);out.sky=d.y>g.BIO.sky.y;out.lay=g.layerAt(...xy(12,24));
    g.gateAt(...xy(4,26));out.shut=at(4,26)===T.GATE;g.quests.folio=true;g.gateAt(...xy(4,26));out.door=at(4,26);
    // the crank is sealed in a vault: only the crease on the hall floor reaches it, and only with the Bone Folder
    const[qx,qy]=xy(8,27),[ix,iy]=xy(6,22);put(8,27);g.trickAt(T.CREASE,qx,qy);out.foldNoTool=cell().join()===[qx,qy].join();
    g.addItem('folder',1);g.trickAt(T.CREASE,qx,qy);out.folded=cell().join()===[ix,iy].join();
    g.crankAt(...xy(9,22));await wait(900);out.gateG=[22,23,24].map(c=>at(c,19));
    // the vault's own crease folds you back out, tool or not
    g.removeItem('folder',1);g.trickAt(T.CREASE,ix,iy);out.back=cell().join()===[qx,qy].join();
    tick.at=[10,18];tick();const mini=g.enemies.find(e=>e.type==='gazer');out.mini=!!mini&&mini.elite;g.hurtEnemy(mini,1e6,1);for(let k=0;k<30;k++)g.updateEnemies(.05);tick();out.gateA=[14,15,16].map(c=>at(c,11));
    tick.at=[8,10];tick();out.boss=g.boss&&g.boss.type;g.boss.act=null;g.hurtEnemy(g.boss,1e6,1);for(let k=0;k<120;k++)g.updateEnemies(.05);tick();
    out.quest=!!g.quests.obs;out.B=[14,15,16].map(c=>at(c,0));const[rx,ry]=xy(20,10),rw=g.chests.get(ry*g.W+rx);out.lens=!!rw&&rw.some(i=>i&&i.id==='starlens');
    // the Star Vaults open only with the lens
    const v=g.BIO.dun.vaults,v0=v[0];out.vaults=v.length;g.vaultAt(v0[0],v0[1]);out.locked=g.tiles[v0[1]*g.W+v0[0]]===T.STARDOOR;
    g.addItem('starlens',1);const n0=g.META.stats.vaults||0;g.vaultAt(v0[0],v0[1]+1);g.vaultAt(v0[0],v0[1]);out.once=(g.META.stats.vaults||0)-n0;await wait(600);out.open=[0,1,2].map(k=>g.tiles[(v0[1]+k)*g.W+v0[0]]);
    await g.save();const sv=await g.storedSave();out.st=sv.bio.dun.obs.st;out.saved=sv.bio.dun.vaults[0][2];
    // a save from before the Observatory gets one on its next load, in empty sky, leaving everything already there alone
    const old=JSON.parse(JSON.stringify(sv)),was=[d.x,d.y];delete old.bio.dun.obs;delete old.bio.dun.vaults;g.loadWorld(old);const o=g.BIO.dun.obs;
    out.oldObs=!!o&&diff(o)===0&&(o.x!==was[0]||o.y!==was[1]);out.oldKept=g.tiles[(was[1]+4)*g.W+was[0]+4];out.oldVaults=g.BIO.dun.vaults.length;
    out.T={AIR:T.AIR,ROPE:T.ROPE,PLATFORM:T.PLATFORM,DOME:T.DOME};return out;
  });
  const{AIR,ROPE,PLATFORM,DOME}=s.T;
  expect(s.diff).toBe(0);
  expect(s.sky).toBe(true);
  expect(s.lay).toBe('observatory');
  expect(s.shut).toBe(true);
  expect(s.door).toBe(AIR);
  expect(s.foldNoTool).toBe(true);
  expect(s.folded).toBe(true);
  expect(s.gateG).toEqual([PLATFORM,ROPE,PLATFORM]);
  expect(s.back).toBe(true);
  expect(s.mini).toBe(true);
  expect(s.gateA).toEqual([PLATFORM,ROPE,PLATFORM]);
  expect(s.boss).toBe('starfold');
  expect(s.quest).toBe(true);
  expect(s.B).toEqual([AIR,ROPE,AIR]);
  expect(s.lens).toBe(true);
  expect(s.vaults).toBe(2);
  expect(s.locked).toBe(true);
  expect(s.open).toEqual([AIR,AIR,AIR]);
  expect(s.once).toBe(1);
  expect(s.st).toMatchObject({e:1,g:1,m:1,c:1});
  expect(s.saved).toBe(1);
  expect(s.oldObs).toBe(true);
  expect(s.oldKept).toBe(DOME);
  expect(s.oldVaults).toBeGreaterThan(0);
});

test('new worlds get the Great Scrapworks: a peel wall, a crank, a shredder pit, the Foreman, the Pulper, and a crowbar for the Supply Crates',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const s=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),d=g.BIO.dun.scrap,P=g.player,T=g.T,out={};
    const tpl=g.DUNGEONS.scrap.rows,xy=(c,r)=>[d.x+c,d.y+d.h-1-r],at=(c,r)=>{const[x,y]=xy(c,r);return g.tiles[y*g.W+x];},
      put=(c,r)=>{const[x,y]=xy(c,r);P.x=x+.5;P.y=y;P.vx=P.vy=0;P.onGround=true;},tick=()=>{for(let k=0;k<4;k++){put(...tick.at);g.updateDungeons(.3);}},wait=ms=>new Promise(r=>setTimeout(r,ms));
    const want={'#':T.SCRAP,Z:T.SHRED,K:T.CRANK,L:T.PEEL,k:T.SKETCH,E:T.GATE,G:T.GATE,A:T.GATE,B:T.GATE,r:T.ROPE};let diff=0;
    tpl.forEach((row,r)=>[...row].forEach((ch,c)=>{if(want[ch]!=null&&at(c,r)!==want[ch])diff++;}));out.diff=diff;out.lay=g.layerAt(...xy(8,31));
    g.gateAt(...xy(22,32));out.shut=at(22,32)===T.GATE;g.quests.king=true;g.gateAt(...xy(22,32));out.door=at(22,32);
    // the shredders bite and throw you up
    put(9,26);P.onGround=false;P.inv_t=0;const hp=P.hp;g.updateDungeons(.01);out.shred=[P.hp<hp,P.vy>0];P.hp=P.max;
    g.crankAt(...xy(3,33));await wait(900);out.gateG=[1,2,3].map(c=>at(c,24));
    tick.at=[8,17];tick();const mini=g.enemies.find(e=>e.type==='foreman');out.mini=!!mini&&mini.elite;g.hurtEnemy(mini,1e6,1);for(let k=0;k<30;k++)g.updateEnemies(.05);tick();out.gateA=[10,11,12].map(c=>at(c,10));
    tick.at=[6,9];tick();out.boss=g.boss&&g.boss.type;g.boss.act=null;g.hurtEnemy(g.boss,1e6,1);for(let k=0;k<120;k++)g.updateEnemies(.05);tick();
    out.quest=!!g.quests.scrap;out.B=[10,11,12].map(c=>at(c,2));const[rx,ry]=xy(16,9),rw=g.chests.get(ry*g.W+rx);out.bar=!!rw&&rw.some(i=>i&&i.id==='crowbar');
    // the Supply Crates open only with the crowbar
    const c=g.BIO.dun.crates,c0=c[0];out.crates=c.length;g.crateAt(c0[0],c0[1]);out.locked=g.tiles[c0[1]*g.W+c0[0]]===T.CRATE;
    g.addItem('crowbar',1);const n0=g.META.stats.crates||0;g.crateAt(c0[0],c0[1]+1);g.crateAt(c0[0],c0[1]);out.once=(g.META.stats.crates||0)-n0;await wait(600);out.open=[0,1,2].map(k=>g.tiles[(c0[1]+k)*g.W+c0[0]]);
    await g.save();const sv=await g.storedSave();out.st=sv.bio.dun.scrap.st;out.saved=sv.bio.dun.crates[0][2];
    // a save from before the Scrapworks loads: it gets one only on untouched ground, and crates only with it
    const old=JSON.parse(JSON.stringify(sv));delete old.bio.dun.scrap;delete old.bio.dun.crates;g.loadWorld(old);const o=g.BIO.dun.scrap;
    out.oldOk=o===null?g.BIO.dun.crates===null:!!o.w&&Array.isArray(g.BIO.dun.crates);out.oldClock=!!g.BIO.dun.clock;
    out.T={AIR:T.AIR,ROPE:T.ROPE,PLATFORM:T.PLATFORM};return out;
  });
  const{AIR,ROPE,PLATFORM}=s.T;
  expect(s.diff).toBe(0);
  expect(s.lay).toBe('scrapworks');
  expect(s.shut).toBe(true);
  expect(s.door).toBe(AIR);
  expect(s.shred).toEqual([true,true]);
  expect(s.gateG).toEqual([PLATFORM,ROPE,PLATFORM]);
  expect(s.mini).toBe(true);
  expect(s.gateA).toEqual([PLATFORM,ROPE,PLATFORM]);
  expect(s.boss).toBe('pulper');
  expect(s.quest).toBe(true);
  expect(s.B).toEqual([AIR,ROPE,AIR]);
  expect(s.bar).toBe(true);
  expect(s.crates).toBeGreaterThanOrEqual(2);
  expect(s.locked).toBe(true);
  expect(s.open).toEqual([AIR,AIR,AIR]);
  expect(s.once).toBe(1);
  expect(s.st).toMatchObject({e:1,g:1,m:1,c:1});
  expect(s.saved).toBe(1);
  expect(s.oldOk).toBe(true);
  expect(s.oldClock).toBe(true);
});

test('new worlds get the Sunken Inkwell Temple: an ink shaft, every paper trick, the Scribe, the Grand Nib, and a nib for the Ink Wells',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const s=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),d=g.BIO.dun.temple,P=g.player,T=g.T,out={};
    const tpl=g.DUNGEONS.temple.rows,xy=(c,r)=>[d.x+c,d.y+d.h-1-r],at=(c,r)=>{const[x,y]=xy(c,r);return g.tiles[y*g.W+x];},cell=()=>[Math.floor(P.x),Math.floor(P.y)].join(),
      put=(c,r)=>{const[x,y]=xy(c,r);P.x=x+.5;P.y=y;P.vx=P.vy=0;P.onGround=true;},tick=()=>{for(let k=0;k<4;k++){put(...tick.at);g.updateDungeons(.3);}},wait=ms=>new Promise(r=>setTimeout(r,ms));
    const want={'#':T.SEAL,S:T.SEAM,P:T.RIP,Q:T.CREASE,q:T.CREASE,K:T.CRANK,L:T.PEEL,i:T.INK,E:T.GATE,G:T.GATE,A:T.GATE,B:T.GATE,r:T.ROPE};let diff=0;
    tpl.forEach((row,r)=>[...row].forEach((ch,c)=>{if(want[ch]!=null&&at(c,r)!==want[ch])diff++;}));out.diff=diff;out.lay=g.layerAt(...xy(12,30));
    g.gateAt(...xy(0,4));out.shut=at(0,4)===T.GATE;g.quests.unfolded=true;g.gateAt(...xy(0,4));out.door=at(0,4);
    // tear the seam, fold into the crank's vault and back, sew the curtain
    put(12,13);g.addItem('ripper',1);g.trickAt(T.SEAM,...xy(15,10));await wait(1100);out.seam=[7,10,13].map(r=>at(15,r));
    const[qx,qy]=xy(19,13),[ix,iy]=xy(1,10);put(19,13);g.addItem('folder',1);g.trickAt(T.CREASE,qx,qy);out.folded=cell()===[ix,iy].join();
    g.crankAt(...xy(3,10));await wait(900);out.gateG=[19,20,21].map(c=>at(c,14));g.removeItem('folder',1);g.trickAt(T.CREASE,ix,iy);out.back=cell()===[qx,qy].join();
    put(16,19);g.addItem('needle',1);g.trickAt(T.RIP,...xy(10,17));await wait(1200);out.curtain=[15,16,19].map(r=>at(10,r));
    tick.at=[8,27];tick();const mini=g.enemies.find(e=>e.type==='scribe');out.mini=!!mini&&mini.elite;g.hurtEnemy(mini,1e6,1);for(let k=0;k<30;k++)g.updateEnemies(.05);tick();out.gateA=[10,11,12].map(c=>at(c,28));
    tick.at=[6,38];tick();out.boss=g.boss&&g.boss.type;g.boss.act=null;g.hurtEnemy(g.boss,1e6,1);for(let k=0;k<120;k++)g.updateEnemies(.05);tick();
    out.quest=!!g.quests.temple;out.B=[36,37,38].map(r=>at(22,r));const[rx,ry]=xy(16,38),rw=g.chests.get(ry*g.W+rx);out.nib=!!rw&&rw.some(i=>i&&i.id==='wellnib');out.blots=g.enemies.filter(e=>e.type==='blot'&&!e.dying).length;
    // the Ink Wells open only with the Well Nib
    const w=g.BIO.dun.wells,w0=w[0];out.wells=w.length;g.wellAt(w0[0],w0[1]);out.locked=g.tiles[w0[1]*g.W+w0[0]]===T.WELLDOOR;
    g.addItem('wellnib',1);g.wellAt(w0[0],w0[1]);await wait(600);out.open=[0,1,2].map(k=>g.tiles[(w0[1]+k)*g.W+w0[0]]);
    await g.save();const sv=await g.storedSave();out.st=sv.bio.dun.temple.st;out.saved=sv.bio.dun.wells[0][2];
    // a save from before the Temple keeps its terrain: it gets neither the Temple nor the Ink Wells
    const old=JSON.parse(JSON.stringify(sv));delete old.bio.dun.temple;delete old.bio.dun.wells;g.loadWorld(old);out.oldTemple=g.BIO.dun.temple;out.oldWells=g.BIO.dun.wells;
    out.T={AIR:T.AIR,ROPE:T.ROPE,PLATFORM:T.PLATFORM,SEWN:T.SEWN};return out;
  });
  const{AIR,ROPE,PLATFORM,SEWN}=s.T;
  expect(s.diff).toBe(0);
  expect(s.lay).toBe('inkwell');
  expect(s.shut).toBe(true);
  expect(s.door).toBe(AIR);
  expect(s.seam).toEqual([AIR,AIR,AIR]);
  expect(s.folded).toBe(true);
  expect(s.gateG).toEqual([PLATFORM,ROPE,PLATFORM]);
  expect(s.back).toBe(true);
  expect(s.curtain).toEqual([SEWN,AIR,AIR]);
  expect(s.mini).toBe(true);
  expect(s.gateA).toEqual([PLATFORM,PLATFORM,PLATFORM]);
  expect(s.boss).toBe('nib');
  expect(s.quest).toBe(true);
  expect(s.B).toEqual([AIR,AIR,AIR]);
  expect(s.nib).toBe(true);
  expect(s.blots).toBe(0);
  expect(s.wells).toBeGreaterThanOrEqual(2);
  expect(s.locked).toBe(true);
  expect(s.open).toEqual([AIR,AIR,AIR]);
  expect(s.st).toMatchObject({e:1,g:1,m:1,c:1});
  expect(s.saved).toBe(1);
  expect(s.oldTemple).toBeNull();
  expect(s.oldWells).toBeNull();
});

test('paper tricks: seams tear, torn holes stitch and creases fold, only with their tools, and are saved',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),p=g.player,t=g.BIO.trick,out={n:[t.seam.length,t.rip.length,t.fold.length]};
    const at=(x,y)=>g.tiles[g.idx(x,y)];
    // without the tool nothing happens
    const s=t.seam[0],rp=t.rip[0],f=t.fold[0];g.tearSeam(s[0],s[1]);g.stitchRip(rp[0],rp[1]);const x0=p.x;g.foldAt(f[0],f[1]);
    out.locked=[at(s[0],s[1])===g.T.SEAM,at(rp[0],rp[1])===g.T.RIP,p.x===x0];
    // stepping into a torn hole throws you back out, without costing life
    const hp0=p.hp;p.x=rp[0]+.5;p.y=rp[1]+.3;p.vx=p.vy=0;p.inv_t=0;g.updateTricks(1/30);out.thrown=at(Math.floor(p.x),Math.floor(p.y))!==g.T.RIP&&p.hp===hp0;
    // the map marks explored spots: drawTrickMarks draws into a canvas only once the spot is explored
    const mc=document.createElement('canvas');mc.width=g.W*2;mc.height=g.H*2;const inked=()=>mc.getContext('2d').getImageData(0,0,mc.width,mc.height).data.some(v=>v>0);
    // (the cabin floor's seam is in sight from the start, so it is covered up here too)
    for(const[x,y]of[[g.BIO.cellar[0],g.BIO.cellar[1]+1],[s[0],s[1]+1],[rp[0],rp[1]],[f[0],f[1]],[f[2],f[3]]])g.explored[g.idx(x,y)]=0;g.drawTrickMarks(mc.getContext('2d'),2);out.hiddenOnMap=!inked();g.explored[g.idx(s[0],s[1]+1)]=1;g.drawTrickMarks(mc.getContext('2d'),2);out.onMap=inked();
    // the guide hints at a trick the first time it is usable: carrying the tool near its spot
    g.SET.hints=true;g.setTut({s:99,seen:{peel:1,pop:1,flat:1}});g.addItem('ripper',1);p.x=s[0]-2+.5;p.y=s[1];for(let y=s[1]-6;y<=s[1]+6;y++)for(let x=s[0]-6;x<=s[0]+6;x++)g.explored[y*g.W+x]=1;g.updateGuide(1);out.hint=document.getElementById('gdT').textContent;g.SET.hints=false;
    g.addItem('needle',1);g.addItem('folder',1);
    g.tearSeam(s[0],s[1]);g.stitchRip(rp[0],rp[1]);out.pending=[s[2],rp[2]];g.foldAt(f[0],f[1]);out.folded=[Math.floor(p.x),p.y]+''===[f[2],f[3]]+'';g.removeItem('folder',1);g.foldAt(f[2],f[3]);out.back=[Math.floor(p.x),p.y]+''===[f[0],f[1]]+'';
    // the seam and the tear open over a moment
    await new Promise(r=>setTimeout(r,2500));
    out.open=[0,1,2].every(k=>at(s[0],s[1]+k)===g.T.AIR);out.sewn=at(rp[0],rp[1])===g.T.SEWN&&at(rp[0],rp[1]-1)===g.T.AIR;out.flags=[s[2],rp[2]];
    out.seen=g.tut.seen;await g.save();out.saved=(await g.storedSave()).bio.trick;
    return out;});
  expect(r.n.every(n=>n>=1)).toBe(true);
  expect(r.locked).toEqual([true,true,true]);
  expect(r.thrown).toBe(true);
  expect(r.hiddenOnMap).toBe(true);
  expect(r.onMap).toBe(true);
  expect(r.hint).toBe('Tear the seam');
  expect(r.seen.tear&&r.seen.stitch&&r.seen.fold).toBe(1);
  expect(r.folded).toBe(true);
  expect(r.back).toBe(true);
  expect(r.open).toBe(true);
  expect(r.sewn).toBe(true);
  // marked done only once the tiles have changed, so a save in between can't hide an unfinished spot
  expect(r.pending).toEqual([0,0]);
  expect(r.flags).toEqual([1,1]);
  expect(r.saved.seam[0][2]).toBe(1);
  expect(r.saved.rip[0][2]).toBe(1);
});

test('the First Page can be asked to rest: it listens, needs the pages that answer it, and the ending is saved',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player;
    // a flat stage, no wandering foes, and helpers that step the fight and the talk without waiting for frames
    window.__fight=()=>{for(const e of g.enemies)g.removeEnemy(e);g.enemies.length=0;const e=g.spawnEnemy('unfolded',p.x+3,p.y+.1);e.act=null;e.cd=0;e.askT=0;e.vy=0;p.hp=p.max=400;return e;};
    window.__open=e=>{e.act=null;e.cd=0;e.askT=0;for(let i=0;i<90&&e.act!=='listen';i++){if(e.act)e.act=null;e.cd=0;e.x=p.x+3;p.inv_t=1;g.updateEnemies(1/30);}return e.act;};
    window.__talk=()=>{const said=[];for(let i=0;i<60&&(g.dlgBusy()||g.state==='talk');i++){g.updateDlg(1/30);const n=document.getElementById('dlgName').textContent;if(g.state==='talk'&&said.at(-1)!==n)said.push(n);g.dlgNext(true);}return said;};});
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js'),out={};let e=__fight();
    // without the word it never listens
    out.noWord=__open(e);
    g.lore.f.ember=1;out.opens=__open(e);
    // nothing hurts it while it listens, and it goes back to the fight if nobody asks
    const hp=e.hp;g.hurtEnemy(e,500,1);e.st={burn:3};e.burnT=0;e.burnDmg=1e6;g.updateEnemies(1/30);e.st=null;out.held=e.hp===hp&&e.act==='listen';for(let i=0;i<220&&e.act==='listen';i++)g.updateEnemies(1/30);out.gaveUp=e.act!=='listen';
    // asked without the page that answers: no progress, the fight goes on
    __open(e);out.near=g.askNear();out.took=g.askNow();out.again=g.askNow();__talk();out.noAnswer=[e.asks,e.act,e.asked||false];
    // each answer moves the fight on a phase
    g.lore.f.l4=1;__open(e);g.askNow();out.first=__talk();out.p1=[e.asks,e.phase,e.act];
    for(const k of['king','crane','lev','folio'])g.lore.f[k]=1;__open(e);g.askNow();__talk();out.p2=[e.asks,e.phase];
    g.lore.f.l5=1;g.player.partners.push('lumi');__open(e);g.askNow();out.last=__talk();out.rest=[e.asked,e.act,g.lore.end||null,!!g.quests.unfolded];
    out.loot=g.pickups.length;for(let i=0;i<200&&!g.quests.unfolded;i++)g.updateEnemies(1/30);
    out.done=!!g.quests.unfolded;out.boss=!!g.boss;out.dropped=g.pickups.some(k=>k.id==='foldblade');out.end=g.lore.end;
    for(let i=0;i<120&&!g.isAwake();i++)g.updateAwaken(1/30);out.awake=g.isAwake();g.findLore('awake',true);out.page=g.loreRead('awake').includes('somebody to ask');g.clearDlg();
    return out;});
  expect(r.noWord).not.toBe('listen');expect(r.opens).toBe('listen');expect(r.held).toBe(true);expect(r.gaveUp).toBe(true);
  expect([r.near,r.took,r.again]).toEqual([true,true,false]);expect(r.noAnswer).toEqual([0,null,false]);
  expect(r.first).toEqual(['The First Page','You','The First Page']);expect(r.p1).toEqual([1,1,'phase']);expect(r.p2).toEqual([2,2]);
  expect(r.last).toEqual(['The First Page','You','The First Page','Wren','Lumi','The First Page']);
  // recorded once it has lain down, so a save in between can't keep an ending that didn't happen
  expect(r.rest).toEqual([true,'defeat',null,false]);expect(r.end).toBe('asked');
  expect([r.done,r.boss,r.dropped,r.awake,r.page]).toEqual([true,false,true,true,true]);
  // the ending comes back with the save, and a fought ending keeps its own page
  await pauseGame(page);await page.click('#quitBtn');
  const s=await page.evaluate(async()=>{const g=await import('/src/game.js');const d=await g.storedSave();g.loadWorld(d);const asked=g.lore.end;g.lore.end=undefined;return {asked,fought:g.loreRead('awake').includes('the First Page let go')};});
  expect(s).toEqual({asked:'asked',fought:true});
});

test('the King Slime\'s gel creeps over the meadow, slows you, and heals into flowers once the King is beaten',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player,u=g.BIO.glue,out={};g.clearDlg();g.setState('paused');
    const cells=()=>{const a=[];for(let i=0;i<g.N;i++)if(g.tiles[i]===g.T.GEL)a.push(i);return a;};window.__gel=cells;
    const start=cells(),solid=()=>{const o={};for(let i=0;i<g.N;i++)if(g.SOLID[g.tiles[i]]||g.walls[i])o[i]=g.tiles[i]+','+g.walls[i];return JSON.stringify(o);},s0=solid();
    out.start=start.length;out.town=Math.min(...start.map(i=>Math.abs(i%g.W-g.SPAWNX-6)));
    // a placed wall in the meadow keeps its cell clear
    const free=[];for(let x=u.c+u.r+1;x<=u.x1;x++){const y=g.groundY(x);if(y>0)free.push(g.idx(x,y));}const wi=free[0];if(wi)g.walls[wi]=2;
    for(let k=0;k<8;k++)g.keeperDawn();out.full=cells().length;out.inside=cells().every(i=>i%g.W>=u.x0&&i%g.W<=u.x1);out.walled=!wi||g.tiles[wi]!==g.T.GEL;if(wi)g.walls[wi]=0;
    out.town2=Math.min(...cells().map(i=>Math.abs(i%g.W-g.SPAWNX-6)));out.sameGround=solid()===s0;
    // scraped up, it wells back at the next dawn
    const one=cells()[0];g.breakTile(one%g.W,one/g.W|0);out.dug=g.tiles[one]!==g.T.GEL;g.keeperDawn();out.back=g.tiles[one]===g.T.GEL;
    // wading is slow and hops are short
    const gi=cells().find(i=>i%g.W===u.c)??cells()[0];const run=clean=>{p.x=gi%g.W+.5;p.y=gi/g.W|0;p.vx=p.vy=0;p.onGround=true;if(clean)g.setTile(gi%g.W,gi/g.W|0,g.T.AIR);g.updatePlayer(1/60);return p.inGel;};
    out.stuck=run(false);out.freed=run(true);
    // the card shows on first sight, and the King's defeat waits for you to come back
    g.enemies.length=0;for(let i=0;i<4;i++)g.updateKeepers(.3);out.seen=u.seen;
    p.x=g.SPAWNX;p.y=g.surf[g.SPAWNX]+1;g.quests.king=true;for(let i=0;i<20;i++)g.updateKeepers(.3);out.waits=[u.done,cells().length>0];
    g.keeperDawn();out.after=cells().length;return out;});
  expect(r.start).toBeGreaterThan(4);expect(r.full).toBeGreaterThan(r.start);expect(r.town).toBeGreaterThan(40);expect(r.town2).toBeGreaterThan(40);
  expect([r.inside,r.walled,r.sameGround,r.dug,r.back,r.stuck,r.freed,r.seen]).toEqual([true,true,true,true,true,true,false,1]);
  expect(r.waits).toEqual([1,true]);
  // the wait survives a save; coming back heals the whole stretch and leaves flowers, for good
  const h=await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player;await g.save();g.loadWorld(await g.storedSave());const u=g.BIO.glue,out={kept:[u.done,__gel().length>0]};
    p.x=u.c+.5;p.y=g.surf[u.c]+1;p.dead=false;for(let i=0;i<60;i++)g.updateKeepers(.3);out.done=u.done;out.left=__gel().length;out.calm=g.calmMeadow(u.c);
    let f=0;for(let x=u.x0;x<=u.x1;x++)for(let y=g.surf[x]-8;y<g.surf[x]+13;y++)if([g.T.FLOWER,g.T.FLOWER2].includes(g.tiles[g.idx(x,y)]))f++;out.flowers=f;
    await g.save();const d=JSON.parse(JSON.stringify(await g.storedSave()));g.loadWorld(d);out.again=[g.BIO.glue.done,__gel().length];
    // an older save gets the gel on load, unless its King is already beaten
    const old=await g.storedSave(),o2=typeof old==='string'?JSON.parse(old):old;delete o2.bio.glue;g.loadWorld(structuredClone(o2));out.oldKing=g.BIO.glue;delete o2.quests.king;g.loadWorld(structuredClone(o2));out.old=__gel().length;return out;});
  expect(h.kept).toEqual([1,true]);expect([h.done,h.left,h.calm]).toEqual([2,0,true]);expect(h.flowers).toBeGreaterThan(5);expect(h.again).toEqual([2,0]);
  expect(h.oldKing).toBe(null);expect(h.old).toBeGreaterThan(4);
});

test('the Crane\'s pines, the Leviathan\'s lake and the Folio\'s creases fail and heal',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player,B=g.BIO,out={};g.clearDlg();g.setState('paused');g.enemies.length=0;
    const n=window.__n=t=>{let c=0;for(let i=0;i<g.N;i++)if(g.tiles[i]===t)c++;return c;},{T}=g,count=()=>[n(T.FLATP),n(T.TIDE),n(T.BTEAR)];
    out.start=count();const trunks=n(T.TRUNK);
    // built over: a placed wall over the lake, and one where a pine would go, stay as they are
    const tx=B.tide.c[0][0];for(let y=B.lake[2]+5;y<B.lake[2]+9;y++)g.walls[g.idx(tx,y)]=2;for(let y=B.lake[2]+1;y<B.lake[2]+9;y++)for(const x of[tx,tx+1])g.tiles[g.idx(x,y)]=T.AIR;
    for(let k=0;k<9;k++)g.keeperDawn();out.full=count();out.lessTrunks=n(T.TRUNK)<=trunks;out.walled=[1,2,3,4,5,6,7,8].every(h=>g.tiles[g.idx(tx,B.lake[2]+h)]===T.AIR);for(let y=B.lake[2]+5;y<B.lake[2]+9;y++)g.walls[g.idx(tx,y)]=0;
    // the ink stands: it doesn't flow away, and it lifts a swimmer
    const c=B.tide.c[2],put=(x,y)=>{p.x=x;p.y=y;p.vx=p.vy=0;p.dead=false;p.inv_t=0;p.hp=p.max;p.st={};};put(c[0]+1,B.lake[2]+1.2);for(let i=0;i<20;i++)g.simLiquids();out.stands=n(T.TIDE)===out.full[1];
    for(let i=0;i<12;i++)g.updatePlayer(1/60);out.lift=[p.inTide,p.vy>4];
    const see=(x,y)=>{put(x,y);for(let i=0;i<6;i++)g.updateKeepers(.3);};
    see(c[0]+1,B.lake[2]+2);out.seenTide=B.tide.seen;
    // the pines: razor feathers come in gusts
    const px=B.pine.t[0];see(px+.5,g.surf[px]+1);out.seenPine=B.pine.seen;g.projs.length=0;let feathers=0;for(let i=0;i<400;i++){g.updateKeepers(.1);feathers=Math.max(feathers,g.projs.filter(q=>q.kind==='feather'&&q.hostile).length);}out.feathers=feathers;g.projs.forEach(q=>q.t=1e9);
    // a burning crease hurts whoever stands on it while it breathes
    const[bx,by]=B.burn.t[0];see(bx+.5,by);out.seenBurn=B.burn.seen;let hot=0,cold=0;for(let i=0;i<60;i++){put(bx+.5,by);g.updateKeepers(.45);if(p.hp<p.max)hot++;else cold++;g.setWorldClock(g.worldClock+.1);}out.burns=[hot>0,cold>0];
    // beaten: each waits for you to come back
    put(g.SPAWNX,g.surf[g.SPAWNX]+1);g.quests.crane=g.quests.lev=g.quests.folio=true;for(let i=0;i<10;i++)g.updateKeepers(.3);out.waits=[B.pine.done,B.tide.done,B.burn.done];out.kept=count();return out;});
  for(const k of[0,1,2]){expect(r.start[k]).toBeGreaterThan(0);expect(r.full[k]).toBeGreaterThan(r.start[k]);}
  expect([r.lessTrunks,r.walled,r.stands]).toEqual([true,true,true]);expect(r.lift).toEqual([true,true]);expect([r.seenTide,r.seenPine,r.seenBurn]).toEqual([1,1,1]);
  expect(r.feathers).toBeGreaterThan(0);expect(r.burns).toEqual([true,true]);expect(r.waits).toEqual([1,1,1]);expect(r.kept).toEqual(r.full);
  const h=await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player,{T}=g,out={};await g.save();g.loadWorld(await g.storedSave());g.setState('paused');const B=g.BIO,flat=__n(T.FLATP),blooms=__n(T.CROP),tr=__n(T.TRUNK);
    const visit=(x,y,k)=>{p.x=x;p.y=y;p.dead=false;for(let i=0;i<80&&!(B[k].done===2&&i>70);i++)g.updateKeepers(.3);};
    visit(B.pine.t[0]+.5,g.surf[B.pine.t[0]]+1,'pine');visit(B.lake[0],B.lake[2]+1,'tide');visit(B.burn.t[0][0]+.5,B.burn.t[0][1],'burn');
    out.done=[B.pine.done,B.tide.done,B.burn.done];out.left=[__n(T.FLATP),__n(T.TIDE),__n(T.BTEAR)];out.stood=__n(T.TRUNK)-tr>=flat*3;out.blooms=__n(T.CROP)>blooms;out.calm=[g.keeperCalm('snow'),g.keeperCalm('lake')];
    await g.save();const s=await g.storedSave(),sv=typeof s==='string'?JSON.parse(s):s;
    // older saves get the damage on load, unless that keeper is already beaten
    for(const k of['pine','tide','burn'])delete sv.bio[k];g.loadWorld(structuredClone(sv));out.beaten=[g.BIO.pine,g.BIO.tide,g.BIO.burn];
    for(const k of['crane','lev','folio'])delete sv.quests[k];g.loadWorld(structuredClone(sv));out.old=[__n(T.FLATP),__n(T.TIDE),__n(T.BTEAR)].map(v=>v>0);return out;});
  expect(h).toEqual({done:[2,2,2],left:[0,0,0],stood:true,blooms:true,calm:[true,true],beaten:[null,null,null],old:[true,true,true]});
});

test('the first paper trick is at home: Lumi brings the Seam Ripper and it opens the cellar under the cabin',async({page})=>{
  await boot(page);await newSmallWorld(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player,B=g.BIO,out={},[x,y]=B.cellar;
    g.clearDlg();out.sealed=g.tiles[g.idx(x,y)]===g.T.SEAM&&g.tiles[g.idx(x,y+1)]===g.T.SEAM;out.listed=B.trick.seam.some(s=>s[0]===x&&s[1]===y);
    p.x=x+.5;p.y=y+2;g.trickAt(g.T.SEAM,x,y+1);out.noTool=g.tiles[g.idx(x,y)]===g.T.SEAM;
    g.setNightsSeen(1);g.syncPartners();out.tool=g.countItem('ripper');g.trickAt(g.T.SEAM,x,y+1);await new Promise(r=>setTimeout(r,700));out.open=g.tiles[g.idx(x,y)]===g.T.AIR&&g.tiles[g.idx(x,y+1)]===g.T.AIR;
    // the floor closes again under a plank, and both rooms still count as rooms
    out.room=!!g.enclosure(x,y+3);out.chest=[...g.chests.values()].some(c=>c.some(s=>s&&s.id==='ironbar'));
    out.homes=!!g.enclosure(x,y-3);return out;});
  expect(r).toEqual({sealed:true,listed:true,noTool:true,tool:1,open:true,room:true,chest:true,homes:true});
});

test('paper tricks in the open: seams tear armor, a dash folds a gap shut and a parry stitches',async({page})=>{
  await boot(page);await newSmallWorld(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player,out={};g.clearDlg();p.hp=p.max=400;
    const e=g.spawnEnemy('king',p.x+3,p.y);e.act=null;e.stun=99;e.cd=9;g.bossSeam(e);out.needsTool=!g.seamOn();
    g.addItem('ripper',1);g.bossSeam(e);out.shows=g.seamOn()===e;p.x=e.x-30;out.far=g.seamNow();p.x=e.x-e.w/2-1;p.y=e.y;const at=p.inv.findIndex(s=>s&&s.id==='ripper'),tool=p.inv[at];p.inv[at]=null;out.stowed=g.seamNow();p.inv[at]=tool;const h=e.hp;out.rip=g.seamNow();out.hurt=e.hp<h;out.once=g.seamNow();
    const hit=(rip)=>{e.ripT=rip?5:0;e.broke=rip?g.worldClock+5:0;const a=e.hp;g.hurtEnemy(e,40,1,0);return a-e.hp;};out.softer=hit(true)>hit(false);g.enemies.splice(0).forEach(q=>g.removeEnemy(q));g.setBoss(null);
    // a parry pins the attacker only with the needle
    const z=g.spawnEnemy('zombie',p.x+1,p.y);g.stitchFoe(z);out.noNeedle=!z.sewn;g.addItem('needle',1);g.stitchFoe(z);out.sewn=z.stun>=3;
    // gaps: 3 to 11 columns fold, narrower and wider don't, and walls stop it
    const Y=g.H-30,X=g.SPAWNX,put=(x,y,t)=>{g.tiles[y*g.W+x]=t;},gap=w=>{for(let x=X-5;x<X+30;x++)for(let y=Y-6;y<Y+6;y++)put(x,y,0);for(let x=X-4;x<=X;x++)put(x,Y-1,g.T.STONE);for(let x=X+1+w;x<X+w+6;x++)put(x,Y-1,g.T.STONE);p.x=X+.5;p.y=Y;};
    out.gaps=[2,3,11,12].map(w=>{gap(w);const s=g.foldSpot(1);return s?s[0]-X:0;});gap(6);for(let y=Y-4;y<Y+4;y++)put(X+3,y,g.T.STONE);out.wall=g.foldSpot(1);
    // nor does it hop a low wall to a higher ledge
    gap(6);for(let x=X+7;x<X+12;x++){put(x,Y-1,0);put(x,Y+2,g.T.STONE);}out.up=!!g.foldSpot(1);for(let y=Y;y<Y+3;y++)put(X+4,y,g.T.STONE);out.lowWall=g.foldSpot(1);
    gap(6);p.onGround=true;p.dashCD=0;out.noFolder=g.foldStep(1);g.addItem('folder',1);out.fold=g.foldStep(1)&&Math.floor(p.x)===X+7&&p.y===Y;p.onGround=true;out.rests=g.foldStep(-1);return out;});
  expect(r).toEqual({needsTool:true,shows:true,far:false,stowed:false,rip:true,hurt:true,once:false,softer:true,noNeedle:true,sewn:true,gaps:[0,4,12,0],wall:null,up:true,lowWall:null,noFolder:false,fold:true,rests:false});
});

test('character arcs: partners fall out with you, wait, and are changed by the answer; so are the townsfolk',async({page})=>{
  await boot(page);await newSmallWorld(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player,out={};
    g.clearDlg();g.setNightsSeen(1);for(const k of['king','crane','lev','folio'])g.quests[k]=true;g.syncPartners(true);for(const k of g.PORDER)g.pals.q[k]=2;for(const l of['l1','l2','l3','l4','l5'])g.lore.f[l]=2;
    g.SET.tspd='instant';g.clearDlg();
    // play every open conversation to its end, answering c when asked
    const talk=c=>{let said=0;for(let i=0;i<60&&g.dlgBusy();i++){g.updateDlg(5);if(!g.talking())continue;said++;if(!document.getElementById('dlgAsk').hidden){out.asked=(out.asked||0)+1;g.dlgNext(true);out.stays=g.talking();g.dlgPick(c);if(g.talking()){const t=performance.now()+360;while(performance.now()<t);g.dlgPick(c);}}else g.dlgNext(true);}return said;};
    const tick=()=>{g.enemies.splice(0).forEach(q=>g.removeEnemy(q));p.onGround=true;p.dead=false;g.updateArcs(5);};
    const bed=[g.SPAWNX+.5,p.y],B=g.BIO,places={lumi:()=>{g.setWorldTime(23);p.x=bed[0];p.y=bed[1];},snip:()=>{g.setWorldTime(12);p.x=B.glue?B.glue.c:g.SPAWNX+60;p.y=g.surf[Math.floor(p.x)]+1;},smudge:()=>{p.x=B.lake[0]-B.lake[1]-3;p.y=B.lake[2]+2;},ember:()=>{p.x=g.SPAWNX;p.y=8;}};
    out.arcs={};for(const[k,c]of[['lumi',0],['snip',1],['smudge',1],['ember',0]]){const o=[];g.setPartner(k);p.x=bed[0];p.y=bed[1];g.setWorldTime(12);tick();talk(0);o.push(g.arcStage(k));
      places[k]();tick();talk(0);o.push(g.arcStage(k),g.palAway(k),p.partner!==k);g.setPartner(k);o.push(p.partner!==k,g.arcNear());
      if(k==='lumi'){await g.save();out.saved=(await g.storedSave()).pals.a.lumi;}
      g.arcNow();talk(c);o.push(g.arcStage(k),p.partner===k,g.arcPerk(k,c),g.arcPerk(k,1-c));g.pals.d[k]=-9;p.x=bed[0];p.y=bed[1];tick();talk(0);o.push(g.arcStage(k));out.arcs[k]=o.join();}
    // Ember catches you once a day
    p.hp=0;out.caught=[g.emberCatch(),p.hp>0,g.emberCatch()].join();
    // townsfolk: they ask, then the answer, then what came of it
    Object.assign(g.folk.q,{supper:2,regions:2,exhibit:2});g.BIO.seen={sky:1};out.town={};
    for(const[k,c]of[['farmer',0],['scout',0],['curator',1]]){const n=g.makeNPC(k,p.x,p.y,null),o=[];o.push(g.arcTalk(n));talk(0);o.push(g.arcStage(k));if(k==='farmer'){o.push(g.arcTalk(n));g.addItem('moonink',6);}g.arcTalk(n);talk(c);o.push(g.arcStage(k),g.arcPerk(k,c));g.pals.d[k]=-9;g.arcTalk(n);talk(0);o.push(g.arcStage(k),g.arcTalk(n));out.town[k]=o.join();}
    out.ink=g.countItem('moonink');await g.save();out.end=Object.values((await g.storedSave()).pals.a).join();return out;});
  const arc='1,2,true,true,true,true,3,true,true,false,4';
  expect(r.arcs).toEqual({lumi:arc,snip:arc,smudge:arc,ember:arc});expect(r.saved).toBe(2);expect(r.stays).toBe(true);expect(r.asked).toBe(7);expect(r.caught).toBe('true,true,false');
  expect(r.town).toEqual({farmer:'true,1,false,3,true,4,false',scout:'true,1,3,true,4,false',curator:'true,1,3,true,4,false'});expect(r.ink).toBe(0);expect(r.end).toBe('4,4,4,4,4,4,4');
});

test('Lumi joins at the first dusk',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  expect(await page.evaluate(async()=>{const g=await import('/src/game.js');const n=g.player.partners.length;g.setWorldTime(19.49);return n;})).toBe(0);
  await until(page,async()=>(await import('/src/game.js')).player.partner==='lumi');
  await expect(page.locator('#dlgName')).toHaveText('Lumi');
});

test('the held weapon and the raised shield are pieces of the player rig',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),p=g.player,R=p.rig,pi=R.d.pi,out={};
    // a sword cut: the held piece carries the sword's icon and turns with the blade
    g.setState('frozen');p.swing={t:.12,dur:.3,tool:'coppersword',hit:new Set(),dmg:1,kb:1,sword:true,heavy:false,combo:0,from:1.6};
    g.updatePlayer(1e-4);out.held=R.hs[pi.held]===g.iconTex('coppersword').image;const a0=R.abs[pi.held];p.swing.t=.24;g.updatePlayer(1e-4);out.turns=R.abs[pi.held]!==a0;
    // the piece is drawn (its quad has size) and hides when the swing ends
    const pos=R.g.attributes.position.array,q=(R.d.parts.length+pi.held*2+1)*12,size=()=>Math.abs(pos[q]-pos[q+3])+Math.abs(pos[q+1]-pos[q+7]);out.drawn=size()>0;
    p.swing=null;g.updatePlayer(1e-4);out.hidden=size()===0;
    // blocking raises the shield piece
    p.acc[0]={id:'buckler',n:1};g.mouse.r=true;g.updatePlayer(1e-4);out.shield=R.hs[pi.shield]===g.iconTex('buckler').image;g.mouse.r=false;g.updatePlayer(1e-4);out.lowered=!R.hs[pi.shield];
    g.setState('play');return out;});
  expect(r).toEqual({held:true,turns:true,drawn:true,hidden:true,shield:true,lowered:true});
});

test('save code round trip loads the same world',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  await markWorld(page);
  await pauseGame(page);
  const before=await snapshot(page),saved=await savedWorld(page);

  await page.click('#codeBtn');
  await expect(page.locator('#codeBox')).toBeVisible();
  await page.click('#codeMake');
  await expect(page.locator('#codeTxt')).toHaveValue(/^FF1:/);
  const code=await page.inputValue('#codeTxt');

  // drop the browser save, so the world can only come back from the code
  await dropSave(page);
  await page.reload();
  await boot(page);
  await expect(page.locator('#contBtn')).toBeHidden();
  expect((await snapshot(page)).tiles).not.toBe(before.tiles);

  await page.click('#code2Btn');
  await expect(page.locator('#codeBox')).toBeVisible();
  await page.fill('#codeTxt',code);
  await page.click('#codeLoad');
  await expect(page.locator('#codeBox')).toBeHidden();
  await until(page,async()=>(await import('/src/game.js')).state==='play');
  // loading a code saves the world to the browser straight away, before a frame runs, so that save
  // matches the one the code was made from (under an id of its own, so a server keeps it apart)
  const again=await savedWorld(page);expect(again.uid).not.toBe(saved.uid);again.uid=saved.uid;expect(again).toEqual(saved);
  const after=await snapshot(page);
  for(const k of['seed','seedText','size','W','H','coins','inv','spawn','npcs'])expect(after[k],k).toEqual(before[k]);
});

test('save versions: unversioned saves are upgraded, newer saves and codes are refused with a message',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  await markWorld(page);
  await pauseGame(page);
  const before=await snapshot(page),saved=await savedWorld(page);
  const cur=await page.evaluate(async()=>(await import('/src/game.js')).SAVE_VER);
  expect(saved.v).toBe(cur);

  // a save with no version is v0: every migration step runs and the world still loads
  const r=await page.evaluate(async sv=>{const g=await import('/src/game.js');const old=JSON.parse(JSON.stringify(sv));delete old.v;g.loadWorld(old);return window.__snap(g);},saved);
  for(const k of['seed','size','W','H','tiles','coins','inv'])expect(r[k],k).toEqual(before[k]);

  // a save from a newer build is kept and refused with a clear message on Continue, not loaded wrong
  await page.evaluate(async sv=>{await (await import('/src/game.js')).storeSave(JSON.stringify({...sv,v:sv.v+1}));},saved);
  await page.reload();
  await expect(page.locator('.toast',{hasText:'newer version'})).toBeVisible();
  await expect(page.locator('#contBtn')).toBeVisible();
  await page.click('#contBtn');
  await expect(page.locator('#title')).toBeVisible();
  expect((await savedWorld(page)).v).toBe(cur+1);

  // save codes carry the version too: a code from a newer build says so in the code box
  const code=await page.evaluate(async sv=>{const b=new Blob([JSON.stringify({v:sv.v+1,save:sv,meta:{}})]).stream().pipeThrough(new CompressionStream('gzip'));
    const u8=new Uint8Array(await new Response(b).arrayBuffer());let s='';for(const c of u8)s+=String.fromCharCode(c);return 'FF1:'+btoa(s);},saved);
  await page.click('#code2Btn');
  await page.fill('#codeTxt',code);
  await page.click('#codeLoad');
  await expect(page.locator('#codeMsg')).toContainText('newer version');
  await expect(page.locator('#codeBox')).toBeVisible();
});

test('a save that storage refuses is reported instead of "Game saved."',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  // full storage refuses the write; the pause menu must say so
  await page.evaluate(()=>{const o=IDBObjectStore.prototype.put;window.__put=o;IDBObjectStore.prototype.put=function(v,k){if(k==='folded-frontier-save-v1')throw new DOMException('full','QuotaExceededError');return o.call(this,v,k);};});
  await pauseGame(page);
  await expect(page.locator('.toast',{hasText:'Could not save'})).toBeVisible();
  await expect(page.locator('.toast',{hasText:'Game saved.'})).toHaveCount(0);
  await page.evaluate(()=>{IDBObjectStore.prototype.put=window.__put;});
});

test('?perf shows the performance overlay with world and save numbers',async({page})=>{
  await page.goto('/?perf');
  await until(page,async()=>{const g=await import('/src/game.js');return g.state==='title'&&g.booted;});
  await expect(page.locator('#perf')).toBeVisible();
  await newSmallWorld(page);
  await pauseGame(page);
  await expect(page.locator('#perfTxt')).toContainText(/Fold \d+ ms/);
  await expect(page.locator('#perfTxt')).toContainText(/Save 0\.\d+M chars/);
  const r=await page.evaluate(async()=>(await import('/src/game.js')).perfReport());
  expect(r).toContain('Small 420×200');
});

// Trading cards (#67): cards come from chests and packs, a binder files them, a full page pays its reward, and the
// collection is saved per world. updateCards() runs by hand, as the frame loop barely moves in software WebGL.
test('trading cards: chests and packs give them, the pack screen shows them, a binder files them, a full page pays out, and the collection is saved',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const s=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),P=g.player,out={},cardsIn=()=>P.inv.filter(x=>x&&g.ITEMS[x.id].card).reduce((a,x)=>a+x.n,0),rar=id=>g.CARDS.find(c=>c[0]===g.ITEMS[id].card)[2];
    // buried treasure always holds one; card faces are painted over the card backs at boot (and again once the boot art is in)
    await g.artReady;
    out.treasure=g.treasureLoot().some(x=>x&&g.ITEMS[x.id].card);
    // compared over the whole cell: a face and a back share the frame, and the paper grain alone moves single pixels (by about
    // 2.5 on average between two paints of the same face), while the picture moves the cell by about 14
    const cell=c=>{const[x,y]=g.cellXY(c);return g.atlas.getContext('2d').getImageData(x,y,64,64).data;},fa=cell(g.C.card_king),ba=cell(g.CARDBACK[2]);
    let dv=0;for(let i=0;i<fa.length;i++)dv+=Math.abs(fa[i]-ba[i]);out.painted=dv/fa.length>8;
    // a pack gives three cards, one Rare or better; without a binder they stay in the backpack
    g.openPack(0);const got=P.inv.filter(x=>x&&g.ITEMS[x.id].card);
    // the pack screen (#149) freezes the world: a press turns every card face up, the next closes it
    out.screen=[g.state,document.getElementById('pack').hidden,document.querySelectorAll('#pkCards .pkc').length];g.packNext();out.flipped=document.querySelectorAll('#pkCards .pkc.up').length;
    out.labels=[...document.querySelectorAll('#pkCards .pk-lab b')].every(b=>b.textContent);g.packNext();out.closed=[g.state,document.getElementById('pack').hidden];out.pack=cardsIn();out.best=Math.max(...got.map(x=>rar(x.id)));g.updateCards(1);out.kept=cardsIn();out.hint=g.cards.hint;
    // with a binder they file themselves in; a full page pays its reward once
    g.addItem('binder',1);g.updateCards(1);out.filed=Object.values(g.cards.have).reduce((a,b)=>a+b,0);out.left=cardsIn();
    const packs=g.countItem('cardpack'),coins=P.coins;for(const c of g.CARDS.filter(c=>c[4]==='field'))g.addItem('card_'+c[0],1);g.updateCards(1);g.updateCards(1);
    out.page=g.cards.pg.field;out.reward=[g.countItem('cardpack')-packs,P.coins-coins];out.html=g.binderHTML().includes('Field Guide · 8/8');
    out.tab=!!document.querySelector('#tabs [data-tab="binder"]');
    // saved per world; unknown cards are dropped on load, and older saves start with an empty binder
    await g.save();const sv=await g.storedSave();out.saved=Object.keys(sv.cards.have).length;
    sv.cards.have.bogus=2;const k0=Object.keys(sv.cards.have)[0];g.loadWorld(JSON.parse(JSON.stringify(sv)));out.loaded=Object.keys(g.cards.have).length;out.bogus='bogus' in g.cards.have;out.pgKept=g.cards.pg.field;
    // a count that isn't a whole number and a page this build doesn't know are dropped too
    const bad=JSON.parse(JSON.stringify(sv));bad.cards.have[k0]='1';bad.cards.pg.nope=1;g.loadWorld(bad);out.strCount=k0 in g.cards.have;out.badPage='nope' in g.cards.pg;
    delete sv.cards;g.loadWorld(sv);out.old=Object.keys(g.cards.have).length;return out;
  });
  expect(s.treasure).toBe(true);
  expect(s.painted).toBe(true);
  expect(s.pack).toBe(3);
  expect(s.screen).toEqual(['pack',false,3]);
  expect(s.flipped).toBe(3);
  expect(s.labels).toBe(true);
  expect(s.closed).toEqual(['play',true]);
  expect(s.best).toBeGreaterThanOrEqual(1);
  expect(s.kept).toBe(3);
  expect(s.hint).toBe(1);
  expect(s.filed).toBe(3);
  expect(s.left).toBe(0);
  expect(s.page).toBe(1);
  expect(s.reward).toEqual([2,300]);
  expect(s.html).toBe(true);
  expect(s.tab).toBe(true);
  expect(s.saved).toBeGreaterThanOrEqual(8);
  expect(s.loaded).toBe(s.saved);
  expect(s.bogus).toBe(false);
  expect(s.pgKept).toBe(1);
  expect(s.strCount).toBe(false);
  expect(s.badPage).toBe(false);
  expect(s.old).toBe(0);
});

// The backpack book (#142) and its quality of life (#145): the left page (Crafting, a tab's page, a chest or a shop) sits
// beside the backpack and neither moves when the tabs change; chest buttons, sort by kind, recipes that take any fish on one
// row, Ctrl-click to craft as many as you can, Used in on item cards, owned counts and the sell box on shop pages.
test('the backpack is one book: pages side by side, chest buttons, sort, grouped recipes, Max, shop counts and selling',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const s=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),P=g.player,out={},$=id=>document.getElementById(id),shown=id=>!$(id).hidden;
    for(let i=10;i<40;i++)P.inv[i]=null;g.setInv(true);g.refreshUI();
    const L=$('leftPage'),R=$('rightPage');out.book=[L.offsetTop===R.offsetTop,L.offsetLeft+L.offsetWidth===R.offsetLeft,L.offsetWidth===R.offsetWidth,L.offsetHeight===R.offsetHeight];
    out.craft=shown('craft')&&!shown('sideSheet');
    // tabs turn the left page only
    const x0=R.offsetLeft;g.setTab('bestiary');out.best=!shown('craft')&&shown('sideSheet')&&R.offsetLeft===x0;g.setTab('craft');out.back=shown('craft')&&!shown('sideSheet')&&R.offsetLeft===x0;
    // a chest: ten slots to a row like the backpack, and its three buttons (the hotbar stays put)
    const k=5,box=Array(20).fill(null);box[0]={id:'wood',n:10};g.chests.set(k,box);P.inv[12]={id:'wood',n:5};P.inv[13]={id:'dirt',n:7};const hot=JSON.stringify(P.inv.slice(0,10));
    g.openSide('chest',k);g.refreshUI();const cs=[...$('sideBody').querySelectorAll('.slot')];out.row=cs.filter(el=>el.offsetTop===cs[0].offsetTop).length;
    const btn=c=>{$('sideBody').querySelector(`.chestBtns [data-c="${c}"]`).click();g.refreshUI();};
    btn('stack');out.stack=[box[0].n,P.inv[12],P.inv[13]&&P.inv[13].id];
    btn('dep');out.dep=[box.filter(Boolean).map(b=>b.id+b.n).join(),P.inv.slice(10).every(x=>!x),JSON.stringify(P.inv.slice(0,10))===hot];
    const w0=g.countItem('wood'),d0=g.countItem('dirt');btn('loot');out.loot=[box.every(x=>!x),g.countItem('wood')-w0,g.countItem('dirt')-d0];
    g.setTab('craft');
    // Sort: by kind (tools, weapons, armor, gear, potions, building, other), then name
    for(let i=10;i<40;i++)P.inv[i]=null;[['ironbar',2],['dirt',5],['potion',1],['ironsword',1],['ironpick',1],['copperbar',3]].forEach(([id,n],i)=>P.inv[10+i]={id,n});
    $('sortBtn').click();out.sort=P.inv.slice(10,16).map(x=>x&&x.id);
    // Grilled Fish is one row for every fish, and Ctrl-click makes as many as the fish allow
    const px=Math.floor(P.x),py=Math.floor(P.y+.5);g.tiles[g.idx(px+1,py)]=g.T.FURNACE;
    for(let i=10;i<40;i++)P.inv[i]=null;P.inv[20]={id:'minnow',n:4};P.inv[21]={id:'koi',n:2};
    $('craftQ').value='grilled';$('craftQ').dispatchEvent(new Event('input'));g.refreshUI();
    const rows=[...$('recipes').querySelectorAll('.rec')].filter(el=>el.querySelector('.nm').textContent.startsWith('Grilled Fish'));out.rows=rows.length;out.variants=rows[0]&&rows[0].dataset.r.split(',').length;out.can=rows[0]&&rows[0].classList.contains('can');
    rows[0].dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0,ctrlKey:true}));out.max=[g.countItem('grilledfish'),g.countItem('minnow'),g.countItem('koi')];
    $('craftQ').value='';$('craftQ').dispatchEvent(new Event('input'));
    // the item card lists what an item goes into
    P.inv[22]={id:'ironbar',n:1};g.refreshUI();$('grid').children[22].dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));out.used=$('tip').innerHTML.includes('Used in');
    // a shop: headings over a long list, how many you own, and the sell box
    P.inv[23]={id:'torch',n:9};g.openSide('shop',null,g.SHOP,'Merchant');g.refreshUI();
    out.heads=$('sideBody').querySelectorAll('.shopH').length;const trow=[...$('sideBody').querySelectorAll('.shopi')].find(el=>el.textContent.includes('Torch'));out.own=[trow&&trow.querySelector('.own')&&trow.querySelector('.own').textContent,'Have '+g.countItem('torch')];
    P.coins=0;g.updateCoins();g.setCursor({id:'ironbar',n:3});g.setInvDirty(true);g.refreshUI();out.sellTxt=$('sellBox').textContent;$('sellBox').click();out.sold=[P.coins,g.cursor];
    return out;
  });
  expect(s.book).toEqual([true,true,true,true]);
  expect(s.craft).toBe(true);
  expect(s.best).toBe(true);
  expect(s.back).toBe(true);
  expect(s.row).toBe(10);
  expect(s.stack).toEqual([15,null,'dirt']);
  expect(s.dep).toEqual(['wood15,dirt7',true,true]);
  expect(s.loot).toEqual([true,15,7]);
  expect(s.sort).toEqual(['ironpick','ironsword','potion','dirt','copperbar','ironbar']);
  expect(s.rows).toBe(1);
  expect(s.variants).toBeGreaterThan(5);
  expect(s.can).toBe(true);
  expect(s.max).toEqual([4,0,0]);
  expect(s.used).toBe(true);
  expect(s.heads).toBeGreaterThan(1);
  expect(s.own[0]).toBe(s.own[1]);
  expect(s.sellTxt).toContain('6 coins');
  expect(s.sold).toEqual([6,null]);
  // on a small screen the whole book zooms down to fit instead of wrapping
  await page.setViewportSize({width:640,height:360});
  // (resize events come with the next frame, which is slow in software WebGL)
  await page.waitForFunction(()=>+document.getElementById('spread').style.zoom>0);
  const z=await page.evaluate(()=>{const sp=document.getElementById('spread'),pn=document.getElementById('panel'),k=+sp.style.zoom;
    return {k,fits:sp.offsetWidth*k<=pn.clientWidth&&sp.offsetHeight*k<=pn.clientHeight};});
  expect(z.k).toBeLessThan(1);
  expect(z.fits).toBe(true);
});

// The Hero page (#143) and the grid and detail views of the tab pages (#144): the gear slots stand beside the hero with a
// stats block, set progress and the badges; the Bestiary is a grid with one entry open, the Journal lists titles and opens a
// page in a reader (marking it read), the binder flips pocket pages, Party and Town fold what isn't found into small tiles.
test('the Hero page and the grid and detail views of the tab pages',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const shot=async n=>{if(!process.env.FF_SHOTS)return;await page.waitForTimeout(800);await page.screenshot({path:`${process.env.FF_SHOTS}/${n}.png`});};
  const s=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),P=g.player,out={},$=id=>document.getElementById(id),shown=id=>!$(id).hidden,sb=()=>$('sideBody'),down=el=>el.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}));
    for(let i=10;i<40;i++)P.inv[i]=null;g.setInv(true);
    // Hero: the slots, a set's progress, the stats and the badges
    g.setTab('hero');g.refreshUI();out.hero=[shown('hero'),!shown('craft'),!shown('sideSheet'),$('hero').querySelectorAll('.slot[data-kind="armor"]').length,$('hero').querySelectorAll('.slot[data-kind="acc"]').length];
    P.inv[12]={id:'helm_warden',n:1};g.slotClick($('grid').children[12],0,true);g.refreshUI();out.helm=P.armor[0]&&P.armor[0].id;
    out.set=$('heroStats').textContent.includes('Crease Warden 1/3');out.stats=['Life','Mana','Defense','Move speed','Weapon'].every(w=>$('heroStats').textContent.includes(w));
    P.badges=['power'];P.badgesOn=[];g.setInvDirty(true);g.refreshUI();down($('heroBadges').querySelector('.bdg'));out.badge=P.badgesOn.includes('power');
    // Party keeps partners, pets and mounts; what isn't found is a small tile
    g.setTab('party');g.refreshUI();out.party=[sb().querySelectorAll('.bdg').length,sb().querySelectorAll('.ptile').length>0];
    // Bestiary: a tile per entry, and the picked entry stays open through a re-render
    g.bestiary.slime={k:3,e:0,d:{}};g.setTab('bestiary');g.refreshUI();out.tiles=sb().querySelectorAll('.btile').length===g.BEST.length;
    down(sb().querySelector('.btile[data-best="slime"]'));g.setInvDirty(true);g.refreshUI();out.entry=sb().querySelector('.bdet').textContent.includes('Green Slime')&&g.pgSel.bestiary==='slime';
    // Journal: titles, a new page marked, the reader, back to the list
    g.findLore('l1',true);g.setTab('story');g.refreshUI();const l=sb().querySelector('.lore[data-lore="l1"]');out.newMark=l&&l.classList.contains('new');
    down(l);out.read=[!!sb().querySelector('.loreRead'),g.lore.f.l1];sb().querySelector('.loreBack').click();out.back=!sb().querySelector('.loreRead')&&!!sb().querySelector('.qlist');
    // Binder: one pocket page at a time, flipped by its buttons; missing cards are numbered pockets
    g.addItem('binder',1);g.cards.have[g.CARDS[0][0]]=2;g.setTab('binder');g.refreshUI();const pg0=g.CARDS.filter(c=>c[4]===g.CARDPAGES[0].id).length;
    out.pockets=[sb().querySelectorAll('.pockets .tcard').length===pg0,!!sb().querySelector('.tcard.miss b')?.textContent.startsWith('#')];
    sb().querySelector('[data-bpg="1"]').click();out.flip=g.pgSel.binder===1&&sb().querySelectorAll('.pockets .tcard').length===g.CARDS.filter(c=>c[4]===g.CARDPAGES[1].id).length;
    // Town: who's next on top, not the whole list
    g.setTab('town');g.refreshUI();out.town=[sb().textContent.includes('Next to move in'),sb().querySelectorAll('.npcRow:not(.tup)').length<=3];
    // gamepad: A on a Bestiary tile opens its entry and the focus stays on that tile through the re-render (handlePad, then
    // refreshUI, as in a frame); a stub pad presses A on one frame and lets go on the next
    let A=false;const btn=()=>({pressed:false,value:0});navigator.getGamepads=()=>[{connected:true,id:'stub',axes:[0,0,0,0],buttons:Array.from({length:17},(_,i)=>i===0?{pressed:A,value:A?1:0}:btn())}];
    const frame=()=>{g.handlePad();g.refreshUI();};g.setTab('bestiary');g.refreshUI();g.pad.active=true;frame();
    g.setPadFocus(sb().querySelector('.btile[data-best="zombie"]'));A=true;frame();A=false;frame();frame();
    out.pad=[g.pgSel.bestiary,g.padFocus&&g.padFocus.dataset.best];g.pad.active=false;
    g.setTab('hero');g.refreshUI();
    return out;
  });
  // the hero's picture is drawn once the rig's skin is re-baked with the new helmet
  await until(page,async()=>{const g=await import('/src/game.js');if(g.player.sheetDirty)return false;g.setInvDirty(true);g.refreshUI();
    const c=document.getElementById('heroPic'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=3;i<d.length;i+=4)if(d[i])return true;return false;});
  await shot('hero');
  expect(s.hero).toEqual([true,true,true,3,3]);
  expect(s.helm).toBe('helm_warden');
  expect(s.set).toBe(true);
  expect(s.stats).toBe(true);
  expect(s.badge).toBe(true);
  expect(s.party).toEqual([0,true]);
  expect(s.tiles).toBe(true);
  expect(s.entry).toBe(true);
  expect(s.newMark).toBe(true);
  expect(s.read).toEqual([true,2]);
  expect(s.back).toBe(true);
  expect(s.pockets).toEqual([true,true]);
  expect(s.flip).toBe(true);
  expect(s.town).toEqual([true,true]);
  expect(s.pad).toEqual(['zombie','zombie']);
  if(process.env.FF_SHOTS)for(const t of['bestiary','story','read','binder','town','party']){await page.evaluate(async t=>{const g=await import('/src/game.js');g.SET.motion='reduce';g.applyUI&&g.applyUI();for(const k of['l2','m1','king','lumi'])g.findLore(k,true);if(t==='read'){g.pickPage('story','l1');return;}g.setTab(t);g.refreshUI();if(t==='story')document.querySelector('#sideBody .sideTip').scrollIntoView();},t);await shot(t);}
});

// Atlas cells are allocated in order around the two bands of 256px tree canopies; none may land in a band or past the atlas.
test('atlas cells stay clear of the canopy regions',async({page})=>{
  await boot(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),bad=[],regions=[...g.C.canopy,...g.C.canopyFall,g.C.canopyWinter,g.C.canopySpring];
    for(const k in g.C){if(k.startsWith('canopy'))continue;const v=g.C[k];const cs=Array.isArray(v)?v.map((c,i)=>[k+'.'+i,c]):[[k,v]];
      for(const[n,c]of cs){if(typeof c!=='number')continue;const[x,y]=g.cellXY(c);
        if(y+64>g.ATH||regions.some(([rx,ry])=>x<rx+256&&x+64>rx&&y<ry+256&&y+64>ry))bad.push(n);}}
    return {bad,cards:g.cellXY(g.C.card_unfolded)[1]};
  });
  expect(r.bad).toEqual([]);
  expect(r.cards).toBeGreaterThanOrEqual(2048);
});

// The dev server globs the art from tests/fixtures/art/ (FF_ART_DIR in playwright.config.js), so this covers
// finding the files, reading their paths and the loadArt() call at boot.
test('art files are found and painted in at boot',async({page})=>{
  const warns=[];page.on('console',m=>{if(m.type()==='warning'&&m.text().startsWith('art:'))warns.push(m.text());});
  await boot(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),n=await g.artReady;
    const px=(cv,x,y)=>[...cv.getContext('2d').getImageData(x,y,1,1).data];
    const cell=k=>{const[x,y]=g.cellXY(k);return px(g.atlas,x+32,y+32);},f=g.SHEETS.stag;
    // a rig part: baked into the skin the green slime wears, not the blue one's (the same rig), and into its still picture
    const body=S=>{const c=S.cells[g.RIGS.slime.pi.body][''];return px(S.img,c.ax+c.w/2|0,c.ay+c.h/2|0);},yellow=p=>p[0]>200&&p[1]>200&&p[2]<90;
    const sl=g.SHEETS.slime,sp=[...sl.getContext('2d').getImageData(0,0,sl.width,sl.height).data].reduce((n,v,i,a)=>n+(i%4===0&&yellow(a.slice(i,i+3))),0);
    return {n,swFe:cell(g.C.swFe),crack:cell(g.C.crack[1]),crack0:cell(g.C.crack[0]),heart:cell(g.C.heart),stag:px(f,f.width/2,f.height/2),
      loaded:Object.keys(g.artImg.atlas).sort(),sheets:Object.keys(g.artImg.sheets),rigs:Object.keys(g.artImg.rigs),
      green:yellow(body(g.rigSkin('slime',g.FOERIG.slime[1],'slime'))),blue:yellow(body(g.rigSkin('slime',g.FOERIG.bslime[1],'bslime'))),still:sp>50};
  });
  expect(r.n,'pictures applied from tests/fixtures/art/').toBe(5);
  expect(r.loaded).toEqual(['crack.1','heart','swFe']);
  expect(r.sheets).toEqual(['stag']);
  expect(r.swFe).toEqual([255,0,255,255]);
  expect(r.crack).toEqual([0,255,0,255]);
  expect(r.crack0).not.toEqual([0,255,0,255]);
  // heart.png is 32×32: scaled into the cell, with a warning
  expect(r.heart).toEqual([0,0,255,255]);
  expect(r.stag).toEqual([0,255,255,255]);
  expect(r.rigs).toEqual(['slime@slime.body']);
  expect([r.green,r.blue,r.still]).toEqual([true,false,true]);
  // a name with no cell or part and a folder that isn't atlas/, sheets/ or rigs/ are skipped with warnings, not errors
  expect(warns.some(w=>w.includes('no atlas cell "noSuchCell"'))).toBe(true);
  expect(warns.some(w=>w.includes('atlas/heart is 32×32'))).toBe(true);
  expect(warns.some(w=>w.includes('ignoring')&&w.includes('misc/stray.png'))).toBe(true);
  expect(warns.some(w=>w.includes('no rig part "slime.nope"'))).toBe(true);
  expect(warns).toHaveLength(4);
});

test('hand-made art replaces the atlas cells and sprite sheets it names',async({page})=>{
  await boot(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js');await g.artReady;
    const solid=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#ff0000';x.fillRect(0,0,w,h);return c;};
    const px=(cv,x,y)=>[...cv.getContext('2d').getImageData(x,y,1,1).data];
    const list=g.artList(),[cx,cy]=g.cellXY(g.C.swFe),fv=g.SHEETS.stagT.version,f=g.SHEETS.stag;
    const cell=g.applyArt('atlas','swFe',solid(64,64)),sheet=g.applyArt('sheets','stag',solid(f.width,f.height));
    // ores keep their drawn cells in a color-vision mode
    g.SET.cb='deut';const ore=g.applyArt('atlas','copper',solid(64,64));g.SET.cb='off';
    // the export stays the drawn art, and names that aren't a whole cell name are rejected
    const origCell=await new Promise(res=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=64;c.height=64;c.getContext('2d').drawImage(i,0,0);res(px(c,32,32));};
      const a=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){};i.src=g.artExport('atlas','swFe');HTMLAnchorElement.prototype.click=a;});
    const bad=['swFe.0','crack.x','crack.-1','crack.99','crack'].map(k=>g.applyArt('atlas',k,solid(64,64)));
    // rig parts: listed at their drawn size, exported as drawn, and applied to every skin of the rig
    const a=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){};const rigExp=!!g.artExport('rigs','king.crown');HTMLAnchorElement.prototype.click=a;
    const rig=[g.applyArt('rigs','king.crown',solid(20,20)),g.applyArt('rigs','king.nope',solid(8,8)),g.applyArt('rigs','king.eyes.wink',solid(8,8)),g.applyArt('rigs','king.eyes.blink',solid(8,8))];
    const kS=g.rigSkin('king',g.FOERIG.king[1],'king'),kc=kS.cells[g.RIGS.king.pi.crown][''],crownPx=px(kS.img,kc.ax+kc.w/2|0,kc.ay+kc.h/2|0);
    return {origCell,bad,stag:list.sheets.stag,swFe:list.atlas.swFe,crack:list.atlas['crack.2'],cell,sheet,ore,missing:g.applyArt('sheets','nope',solid(8,8)),
      cellPx:px(g.atlas,cx+32,cy+32),sheetPx:px(f,f.width/2,f.height/2),bumped:g.SHEETS.stagT.version>fv,
      slimeBody:list.rigs['slime.body'],kingBlink:list.rigs['king.eyes.blink'],rigExp,rig,crownPx};
  });
  expect(r.stag).toBe('480×112');
  expect(r.swFe).toBe('64×64');
  expect(r.crack).toBe('64×64');
  expect([r.cell,r.sheet,r.ore,r.missing]).toEqual([true,true,false,false]);
  expect(r.cellPx).toEqual([255,0,0,255]);
  expect(r.sheetPx).toEqual([255,0,0,255]);
  expect(r.bumped).toBe(true);
  expect(r.origCell).not.toEqual([255,0,0,255]);
  expect(r.bad).toEqual([false,false,false,false,false]);
  expect(r.slimeBody).toBe('80×53');
  expect(r.kingBlink).toMatch(/^\d+×\d+$/);
  expect(r.rigExp).toBe(true);
  expect(r.rig).toEqual([true,false,false,true]);
  expect(r.crownPx[0]).toBeGreaterThan(200);expect(r.crownPx[1]).toBeLessThan(60);
});

// The painted hero (issue #128): once H.head/H.torso/H.arm/H.leg are in, the player swaps from the drawn human rig to the
// hero rig, whose limbs bend over two bones, whose pieces take the look's colours through their masks, and which keeps
// the human rig's part and clip names so gameplay runs on it unchanged.
test('the painted hero rig takes over the player once its pictures load',async({page})=>{
  await boot(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js');await g.artReady;
    const solid=(w,h,c)=>{const v=document.createElement('canvas');v.width=w;v.height=h;const x=v.getContext('2d');x.fillStyle=c;x.fillRect(0,0,w,h);return v;};
    const before=g.player.rig.k,bad=g.applyArt('rigs','H.nope',solid(8,8,'#fff'));
    // a mid-grey tunic whose mask marks it all as tunic, so the look's shirt colour comes through
    g.applyArt('rigs','H.torso.mask',solid(40,40,'#ff0000'));g.applyArt('rigs','H.torso',solid(40,40,'#808080'));
    for(const n of['head','arm','leg'])g.applyArt('rigs','H.'+n,solid(40,60,'#c08060'));
    // hair, a hat, the cape and the gripping fist are pieces too; the fist only shows while the hand holds something
    const extra=['H.hair.short','H.hat.cap','H.cape.b','H.arm.grip','H.fist','H.helm.fe','H.mail.fe','H.brace.fe','H.greave.fe'].map(n=>g.applyArt('rigs',n,solid(20,20,'#a0a0a0')));
    const R=g.player.rig,look=g.playerLook({tunic:1},[]),sk=g.rigSkin('hero',look,null),tc=sk.cells[R.d.pi.torso][''];
    const px=[...sk.img.getContext('2d').getImageData(tc.ax+tc.w/2|0,tc.ay+tc.h/2|0,1,1).data];
    // a knee bent in the walk moves the foot off the thigh's straight line
    g.rigPlay(R,'walk',{t:0});g.rigUpdate(R,1);const hip=g.rigJoint(R,'legA'),knee=g.rigJoint(R,'shinA'),foot=g.rigPt(R,'shinA',0,28);
    const straight=Math.abs((knee[0]-hip[0])*(foot[1]-hip[1])-(knee[1]-hip[1])*(foot[0]-hip[0]))<1e-4;
    const clips=['idle','walk','jump','fall','land','dash','hurt','death','sw0','sw3','hold','climb','cheer','reel','mine0','bow','cast','block','parry'].filter(c=>!R.d.clips[c]);
    const pic=g.rigPic('hero',look,'walk',.25,undefined,undefined,2),a=pic.getContext('2d').getImageData(0,0,pic.width,pic.height).data;let n=0;for(let i=3;i<a.length;i+=4)if(a[i]>0)n++;
    const fi=R.d.pi.fist,held=()=>{g.rigUpdate(R,0);return R.vis[fi];};g.rigHold(R,'held',null);const noFist=!held();g.rigHold(R,'held',solid(16,16,'#fff'));const fist=!!held();g.rigHold(R,'held',null);
    const aL=g.playerLook({},[{id:'helmfe'},{id:'mailfe'},{id:'legs_warden'}]),armK=[aL.helmK,aL.mailK,aL.greavesK];
    return {armK,extra,noFist,fist,before,bad,kind:R.k,mesh:g.player.mesh===R.mesh,parts:['armA','held','shield','head','hair','hat','cape','accF','fist','helm','mail','braceA','greaveA'].every(k=>R.d.pi[k]!=null),px,straight,clips,filled:n,edge:R.mat.uniforms.uEdge.value.y>0};
  });
  expect(r.before).toBe('human');
  expect(r.bad).toBe(false);
  expect(r.kind).toBe('hero');
  expect(r.extra).toEqual(Array(9).fill(true));
  expect(r.armK).toEqual(['fe','fe','warden']);
  expect([r.noFist,r.fist]).toEqual([true,true]);
  expect(r.mesh).toBe(true);
  expect(r.parts).toBe(true);
  expect(r.clips).toEqual([]);
  expect(r.straight).toBe(false);
  expect(r.filled).toBeGreaterThan(1000);
  expect(r.edge).toBe(true);
  // #d4483b is the second shirt colour: the grey tunic comes out red
  expect(r.px[0]).toBeGreaterThan(r.px[1]+60);expect(r.px[0]).toBeGreaterThan(r.px[2]+60);
});

// Weapon moves (#78) and armor sets (#37) run through the real update code with the frame loop paused,
// stepping updatePlayer()/updateProjs() by hand, since software WebGL barely moves game time.
test('attack cancel windows: dash and block out of the wind-up, jump and dash out of the recovery, buffered through the hit',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),p=g.player,m=g.mouse,dt=1/30;g.setState('pause');
    const hold=id=>{p.inv[p.sel]={id,n:1};},step=(k=1)=>{for(let i=0;i<k;i++){g.updatePlayer(dt);m.lp=false;}},press=()=>{m.l=true;m.lp=true;step();m.l=false;};
    const dash=()=>{p.dashCD=0;p.dashT=0;g.setState('play');g.dashPress();g.setState('pause');},at=k=>{p.swing.t=p.swing.dur*k;};
    const settle=()=>{m.l=false;p.swing=null;p.dashT=0;p.dashBuf=0;p.combo=0;p.swEnd=null;p.vx=p.vy=0;step(15);};
    const out={};m.wx=p.x+4;m.wy=p.y+1;hold('embersword');step(10);
    // wind-up: a dash drops the swing with no hit and resets the combo
    press();at(.03);dash();out.windup=[p.swing,p.dashT>0,p.combo,p.lastEarly];m.l=true;step();out.heldDash=[p.swing,p.dashT>0];m.l=false;settle();
    // active frames: the dash waits, then fires on the first cancellable frame (dashPress only works in play)
    press();at(.3);dash();out.held=[!!p.swing,p.dashT>0,p.dashBuf>0];g.setState('play');step(3);g.setState('pause');out.buffered=[p.swing,p.dashT>0];settle();
    // recovery: a jump cuts it short on the ground and keeps the combo going
    press();out.c0=p.swing.combo;at(.6);g.jumpPress();step();out.jump=[p.swing,p.vy>0];press();out.c1=p.swing&&p.swing.combo;settle();
    // a jump in the active frames is held back until the recovery
    press();at(.3);g.jumpPress();step();out.jumpHeld=[!!p.swing,p.vy>0];step(3);out.jumpLate=p.vy>0;settle();
    // block: out of the wind-up and the recovery, not the active frames
    const acc0=p.acc[0];p.acc[0]={id:'buckler',n:1};
    press();at(.03);m.r=true;step();out.blockWind=p.swing;m.r=false;step(8);settle();
    press();at(.3);m.r=true;step();out.blockActive=!!p.swing;at(.5);step();out.blockRec=p.swing;m.r=false;step(8);p.acc[0]=acc0;settle();
    // no cancel: the swing runs to the end and the NICE window still chains
    press();let n=0;while(p.swing&&!g.inNiceWin(p.swing)&&n++<30)step();out.nice=g.inNiceWin(p.swing);const s0=p.swing;m.lp=true;step();n=0;while(p.swing===s0&&n++<30)step();out.niceNext=!!(p.swing&&p.swing.nice);settle();
    // hammer: a dash out of the charge drops it (no shockwave)
    hold('hamem');const sw0=g.META.stats.shockwaves||0;m.l=true;m.lp=true;step(30);out.charging=!!(p.swing&&p.swing.ch>0);dash();out.hamDash=[p.swing,p.dashT>0];m.l=false;step(20);out.shock=(g.META.stats.shockwaves||0)-sw0;settle();
    // bow: a dash lets go of the draw without using the arrow, and the draw waits for the button to be let go
    hold('goldbow');p.inv[20]={id:'arrow',n:50};m.l=true;step(5);out.drew=!!p.draw;dash();step(3);out.bowDash=[!!p.draw,p.inv[20].n];m.l=false;step();
    g.setState('play');return out;
  });
  expect(r.windup).toEqual([null,true,0,true]);
  expect(r.heldDash).toEqual([null,true]);
  expect(r.held).toEqual([true,false,true]);
  expect(r.buffered).toEqual([null,true]);
  expect(r.c0).toBe(0);
  expect(r.jump).toEqual([null,true]);
  expect(r.c1).toBe(1);
  expect(r.jumpHeld).toEqual([true,false]);
  expect(r.jumpLate).toBe(true);
  expect(r.blockWind).toBe(null);
  expect(r.blockActive).toBe(true);
  expect(r.blockRec).toBe(null);
  expect(r.nice).toBe(true);
  expect(r.niceNext).toBe(true);
  expect(r.charging).toBe(true);
  expect(r.hamDash).toEqual([null,true]);
  expect(r.shock).toBe(0);
  expect(r.drew).toBe(true);
  expect(r.bowDash).toEqual([false,50]);
});

test('weapon moves and armor sets',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),p=g.player,m=g.mouse,st=k=>g.META.stats[k]||0,dt=1/30;g.setState('pause');
    const hold=(id,n=1)=>{p.inv[p.sel]={id,n};},step=(k=1)=>{for(let i=0;i<k;i++){g.updatePlayer(dt);m.lp=false;}},press=()=>{m.l=true;m.lp=true;step();},let_go=()=>{m.l=false;step();};
    const out={};m.wx=p.x+4;m.wy=p.y+1;
    // every recipe names real items, and every new item has an atlas cell
    out.badRecipe=g.RECIPES.filter(r=>!g.ITEMS[r[0]]||r[2].some(([i])=>!g.ITEMS[i])).map(r=>r[0]);
    out.noCell=['helm_warden','mail_sky','legs_weave','inkarrow','piercearrow','bouncearrow'].filter(id=>!(g.ITEMS[id].cell>=0));
    // warhammer: holding at the top of the swing charges it; letting go slams with a shockwave
    hold('hamem');const sw0=st('shockwaves');press();step(40);out.charged=!!(p.swing&&p.swing.charged);let_go();step(20);out.shock=st('shockwaves')-sw0;
    // sword: a swing inside the counter window after a parry is a counter-slash
    step(10);hold('embersword');p.counterT=.5;press();out.counter=!!(p.swing&&p.swing.counter);let_go();step(20);
    // bow: letting go right as the draw fills is a Perfect shot
    hold('goldbow');p.inv[20]={id:'arrow',n:50};const pf0=st('perfects');m.l=true;step();let k=0;while(!(p.draw&&p.draw.full)&&k++<60)step();let_go();out.perfect=st('perfects')-pf0;step(10);
    // magic: casting again as the rune ring closes is a Rune cast at half the mana
    hold('inktome');p.maxMana=200;p.mana=200;const rn0=st('runes');press();out.rune=!!p.rune;let_go();g.setWorldClock(p.rune.at);p.placeT=0;const mana=p.mana;press();out.runes=st('runes')-rn0;out.runeCost=mana-p.mana;let_go();
    // ricochet arrows glance off one foe toward another the shot never pointed at
    const x=Math.floor(p.x),y=g.surf[x]+18;for(const e of g.enemies.slice())g.removeEnemy(e);
    const a=g.spawnEnemy('slime',x+4,y),b=g.spawnEnemy('slime',x+4,y+5),ha=a.hp,hb=b.hp;
    g.fireProj('rarrow',x+1,y+a.h/2,25,0,20,{src:'ranged'});for(let i=0;i<90;i++)g.updateProjs(1/60);out.ric=[a.hp<ha,b.hp<hb];
    // a cracked foe loses its armor
    const s=g.spawnEnemy('slime',x+8,y),t=g.spawnEnemy('slime',x+10,y);g.makeElite(s,'armored');g.makeElite(t,'armored');t.broke=g.worldClock+6;
    const hs=s.hp,ht=t.hp;g.hurtEnemy(s,40,1,0);g.hurtEnemy(t,40,1,0);out.crack=[hs-s.hp,ht-t.hp];
    // a full set turns its bonus on, and the tooltip says so
    p.armor=[{id:'helm_weave',n:1},{id:'mail_weave',n:1},null];out.part=[g.fullSet(),g.setMul('magic')];p.armor[2]={id:'legs_weave',n:1};out.full=[g.fullSet(),g.setMul('magic'),g.setMul('melee')];
    const el=document.querySelector('.slot[data-kind="armor"][data-i="0"]');el.dispatchEvent(new MouseEvent('mouseover',{bubbles:true,clientX:20,clientY:20}));out.tip=document.getElementById('tip').textContent;
    g.setState('play');return out;
  });
  expect(r.badRecipe).toEqual([]);
  expect(r.noCell).toEqual([]);
  expect(r.charged).toBe(true);
  expect(r.shock).toBe(1);
  expect(r.counter).toBe(true);
  expect(r.perfect).toBe(1);
  expect(r.rune).toBe(true);
  expect(r.runes).toBe(1);
  expect(r.runeCost).toBe(3);
  expect(r.ric).toEqual([true,true]);
  expect(r.crack[1]).toBeGreaterThan(r.crack[0]*1.5);
  expect(r.part).toEqual([null,1]);
  expect(r.full).toEqual(['weave',1.2,1]);
  expect(r.tip).toContain('Inkweaver set');
  expect(r.tip).toContain('3/3 worn');
});

// Jump shape (#134), stepped by hand in a cleared box underground: a held jump reaches the old height (about 4.2 tiles) within a
// few percent, a tap is a short hop, the fall is quicker than the rise, a head that clips a ceiling corner slides past it, a foot that
// clips a ledge's corner is lifted onto it, and a staircase eases the drawn body up instead of popping.
test('jump shape',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),p=g.player,t=g.touch,dt=1/60;g.setState('pause');
    const x0=30,y0=Math.floor(g.H*.3),set=(x,y,v)=>{g.tiles[g.idx(x,y)]=v;};
    const room=()=>{for(let x=x0;x<x0+40;x++)for(let y=y0;y<y0+14;y++)set(x,y,y===y0||y===y0+13?g.T.STONE:g.T.AIR);};
    const place=x=>{p.x=x;p.y=y0+1;p.vx=p.vy=0;p.jbuf=0;p.stepOff=0;for(let i=0;i<5;i++)g.updatePlayer(dt);};
    // jump, holding it for hold seconds (Infinity: the whole way); returns the peak and the frames up and down
    const jump=(hold,dx=0)=>{t.held.jump=true;if(dx)t.held.right=true;g.jumpPress();let top=0,up=0,down=0,f=0;
      for(let i=0;i<300;i++){f+=dt;if(f>hold)t.held.jump=false;g.updatePlayer(dt);top=Math.max(top,p.y-y0-1);if(p.vy>0)up++;else if(!p.onGround)down++;if(p.onGround&&i>2)break;}
      t.held.jump=t.held.right=false;return{top,up,down};};
    const out={};room();
    place(x0+10);out.full=jump(Infinity);
    place(x0+10);out.tap=jump(.08);
    // a 1-tile overhang whose edge the head clips by 0.2 tiles
    room();set(x0+10,y0+3,g.T.STONE);place(x0+11+p.w/2-.2);const cx=p.x;out.corner=jump(Infinity);out.nudge=p.x-cx;
    // a foot 0.2 tiles under a ledge's top while moving into it and rising
    room();for(let y=y0+1;y<=y0+2;y++)set(x0+12,y,g.T.STONE);p.x=x0+12-p.w/2-.05;p.y=y0+2.8;p.vx=6;p.vy=2;p.onGround=false;t.held.right=true;
    for(let i=0;i<3;i++)g.updatePlayer(dt);t.held.right=false;out.ledge=p.y-y0;
    // walking up a staircase: the drawn feet (y + stepOff) never jump more than a fraction of a tile in a frame
    room();for(let s=0;s<5;s++)for(let y=y0+1;y<=y0+1+s;y++)set(x0+14+s,y,g.T.STONE);place(x0+10);t.held.right=true;
    let prev=p.y+(p.stepOff||0),maxJ=0,stepped=0;for(let i=0;i<90;i++){g.updatePlayer(dt);const v=p.y+(p.stepOff||0);maxJ=Math.max(maxJ,Math.abs(v-prev));prev=v;if(p.stepOff<-.5)stepped++;}
    t.held.right=false;out.climbed=p.y-y0-1;out.maxJ=maxJ;out.stepped=stepped;return out;
  });
  expect(r.full.top).toBeGreaterThan(4.05);expect(r.full.top).toBeLessThan(4.45);
  expect(r.tap.top).toBeGreaterThan(1.1);expect(r.tap.top).toBeLessThan(2.8);
  expect(r.full.down).toBeLessThan(r.full.up);
  expect(r.corner.top).toBeGreaterThan(3.5);expect(Math.abs(r.nudge)).toBeGreaterThan(.1);expect(Math.abs(r.nudge)).toBeLessThanOrEqual(.31);
  expect(r.ledge).toBeGreaterThanOrEqual(3);
  expect(r.climbed).toBeGreaterThanOrEqual(4);expect(r.stepped).toBeGreaterThan(0);expect(r.maxJ).toBeLessThan(.5);
});

test('camera and animation feel',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),p=g.player,t=g.touch,dt=1/60;g.setState('pause');g.SET.motion='full';g.SET.shake=true;
    const x0=30,y0=Math.floor(g.H*.3),set=(x,y,v)=>{g.tiles[g.idx(x,y)]=v;};
    const room=()=>{for(let x=x0;x<x0+60;x++)for(let y=y0;y<y0+20;y++)set(x,y,y===y0||y===y0+19?g.T.STONE:g.T.AIR);};
    const step=(n=1)=>{for(let i=0;i<n;i++){g.updatePlayer(dt);g.updateCamera(dt);}};
    const place=x=>{p.x=x;p.y=y0+1;p.vx=p.vy=0;p.jbuf=0;p.stepOff=0;p.face=1;p.swing=null;step(120);};
    const out={};room();
    // a full jump on flat ground leaves the camera where it was
    place(x0+20);const cy=g.camT.y;t.held.jump=true;g.jumpPress();let dev=0,top=0;for(let i=0;i<120;i++){step();dev=Math.max(dev,Math.abs(g.camT.y-cy));top=Math.max(top,p.y-y0-1);}t.held.jump=false;
    out.jumpDev=dev;out.jumpTop=top;
    // running right: the camera leads, and the rig runs with the cape trailing
    place(x0+10);t.held.right=true;let clips=new Set(),cape=0;for(let i=0;i<120;i++){step();clips.add(p.rig.c);if(p.rig.sa)cape=Math.max(cape,p.rig.sa[p.rig.d.pi.cape]);}
    out.lead=g.camT.x-p.x;out.ran=clips.has('run');out.cape=cape;
    // reversing at speed skids before the flip
    t.held.right=false;t.held.left=true;step();out.skid=p.rig.c;out.skidFace=p.face;step(20);out.after=p.face;t.held.left=false;step(60);
    // a long drop: a hard landing, and the cape lifts on the way down
    room();p.x=x0+20;p.y=y0+17;p.vx=p.vy=0;p.onGround=false;let lift=0,land=null;for(let i=0;i<120&&!land;i++){step();if(p.rig.sa)lift=Math.max(lift,p.rig.sa[p.rig.d.pi.cape]);if(p.onGround)land=p.rig.c;}
    out.land=land;out.lift=lift;step(60);
    // the head follows an aim up and ahead (updateCamera would put the cursor back where the mouse is, so only the player steps)
    p.face=1;p.swing={t:0,dur:9,tool:null,aim:0};g.mouse.wx=p.x+3;g.mouse.wy=p.y+1.55+3;for(let i=0;i<20;i++)g.updatePlayer(dt);out.head=p.headR;p.swing=null;
    // behind the player it doesn't turn
    p.swing={t:0,dur:9,tool:null,aim:0};g.mouse.wx=p.x-3;for(let i=0;i<20;i++)g.updatePlayer(dt);out.headBack=p.headR;p.swing=null;
    // trauma: a light hit shakes a hair, a big one shakes hard; a kick shoves the camera and springs back
    g.setTrauma(0);g.shake(.1);const light=g.trauma**2;g.setTrauma(0);g.shake(.8);const big=g.trauma**2;g.setTrauma(0);
    g.kick(1,0,.3);let kmax=0;for(let i=0;i<6;i++){step();kmax=Math.max(kmax,g.camKick.x);}step(30);
    out.light=light;out.big=big;out.kick=kmax;out.kickBack=Math.abs(g.camKick.x);
    // reduced motion turns shake and kicks off
    g.SET.motion='reduce';g.shake(.5);g.kick(1,0,.3);out.rmTrauma=g.trauma;out.rmKick=g.camKick.vx;g.SET.motion='full';
    // and turning motion off mid-shake stops what is already running
    g.shake(.8);g.kick(1,0,.3);g.punch();g.SET.motion='reduce';step();out.rmLive=[g.trauma,g.camKick.x,g.camKick.vx,g.camPunch];g.SET.motion='full';
    return out;
  });
  expect(r.jumpTop).toBeGreaterThan(4);expect(r.jumpDev).toBeLessThan(.05);
  expect(r.lead).toBeGreaterThan(1.5);expect(r.ran).toBe(true);expect(r.cape).toBeGreaterThan(.15);
  expect(r.skid).toBe('skid');expect(r.skidFace).toBe(1);expect(r.after).toBe(-1);
  expect(r.land).toBe('landh');expect(r.lift).toBeGreaterThan(.2);
  expect(r.head).toBeLessThan(-.3);expect(Math.abs(r.headBack)).toBeLessThan(.02);
  expect(r.light*1.1).toBeLessThan(.03);expect(r.big*1.1).toBeGreaterThan(.5);
  expect(r.kick).toBeGreaterThan(.2);expect(r.kick).toBeLessThan(.4);expect(r.kickBack).toBeLessThan(.02);
  expect(r.rmTrauma).toBe(0);expect(r.rmKick).toBe(0);expect(r.rmLive).toEqual([0,0,0,0]);
});

test('footsteps, landings and polish touches',async({page})=>{
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{
    const g=await import('/src/game.js'),p=g.player,t=g.touch,dt=1/60;g.setState('pause');g.SET.motion='full';g.SET.hitstop=true;
    const x0=30,y0=Math.floor(g.H*.3),set=(x,y,v)=>{g.tiles[g.idx(x,y)]=v;};
    const room=fl=>{for(let x=x0;x<x0+60;x++)for(let y=y0;y<y0+22;y++)set(x,y,y===y0?fl:y===y0+21?g.T.STONE:g.T.AIR);};
    const step=(n=1)=>{for(let i=0;i<n;i++)g.updatePlayer(dt);};
    const place=x=>{p.x=x;p.y=y0+1;p.vx=p.vy=0;p.jbuf=0;p.stepOff=0;p.face=1;p.swing=null;step(60);};
    // record the movement sounds instead of playing them
    const heard=[],spy=k=>{const f=g.SFX[k];g.SFX[k]=(...a)=>{heard.push([k,...a]);return f(...a);};};for(const k of['step','land','skid','cloth','heart'])spy(k);
    const run=fl=>{room(fl);place(x0+5);heard.length=0;t.held.right=true;let cyc=0,g0=p.gait;for(let i=0;i<150;i++){step();if(p.gait<g0)cyc++;g0=p.gait;}t.held.right=false;step(40);
      const st=heard.filter(h=>h[0]==='step');return{mats:[...new Set(st.map(h=>h[1]))],n:st.length,cyc};};
    const out={};
    const n0=g.printCount();out.sand=run(g.T.SAND);out.sandPrints=g.printCount()-n0;
    out.stone=run(g.T.STONE);out.wood=run(g.T.PLANK);out.snow=run(g.T.SNOW);out.cloud=run(g.T.CLOUD);
    // a hop lands softly, a long fall lands hard
    room(g.T.STONE);place(x0+20);heard.length=0;t.held.jump=true;g.jumpPress();step(4);t.held.jump=false;step(80);
    out.cloth=heard.some(h=>h[0]==='cloth');const hop=heard.find(h=>h[0]==='land');
    p.y=y0+19;p.vy=0;p.onGround=false;heard.length=0;step(120);const fall=heard.find(h=>h[0]==='land');
    out.hop=hop&&[hop[2],hop[3]];out.fall=fall&&[fall[2],fall[3]];
    // speed lines while dashing
    p.dashT=.2;p.dashDir=1;step(5);out.lines=g.speedLineCount();p.dashT=0;step(30);
    // slow motion eases game time down and back; reduced motion turns it off
    g.slowMo(.3);let lo=1;for(let i=0;i<6;i++)lo=Math.min(lo,g.slowScale(dt));let s=lo;for(let i=0;i<60;i++)s=g.slowScale(dt);out.slow=[lo,s];
    g.SET.motion='reduce';g.slowMo(.3);out.slowRm=g.slowScale(dt);g.SET.motion='full';
    // a connecting hit flashes the weapon
    g.hitConfirm(p.x+1,p.y+1,1);out.flash=p.hitFlash;
    // low health: a heartbeat and the red edge
    heard.length=0;p.hp=p.max*.1;step(120);out.beats=heard.filter(h=>h[0]==='heart').length;out.low=g.lowF;p.hp=p.max;step(120);out.lowAfter=g.lowF;
    return out;
  });
  expect(r.sand.mats).toEqual(['sand']);expect(r.stone.mats).toEqual(['stone']);expect(r.wood.mats).toEqual(['wood']);
  expect(r.snow.mats).toEqual(['snow']);expect(r.cloud.mats).toEqual(['cloud']);
  // two steps per stride
  expect(Math.abs(r.sand.n-2*r.sand.cyc)).toBeLessThanOrEqual(2);expect(r.sand.cyc).toBeGreaterThan(2);
  expect(r.sandPrints).toBeGreaterThan(3);
  expect(r.cloth).toBe(true);expect(r.hop).toBeTruthy();expect(r.fall).toBeTruthy();
  expect(r.fall[0]).toBeGreaterThan(r.hop[0]);expect(r.fall[1]).toBe(true);expect(r.hop[1]).toBe(false);
  expect(r.lines).toBeGreaterThan(0);
  expect(r.slow[0]).toBeLessThan(.5);expect(r.slow[1]).toBe(1);expect(r.slowRm).toBe(1);
  expect(r.flash).toBeGreaterThan(0);
  expect(r.beats).toBeGreaterThan(0);expect(r.low).toBeGreaterThan(.5);expect(r.lowAfter).toBeLessThan(.05);
});

// A gamepad is faked through navigator.getGamepads(): window.__gp holds its buttons, and each step calls
// handlePad() directly in the same task, so the frame loop can't take a press in between.
test('gamepad: menus, interact, quick heal and block',async({page})=>{
  await page.addInitScript(()=>{
    const gp={id:'Test pad',connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
    window.__gp=gp;navigator.getGamepads=()=>[gp];
  });
  await boot(page);
  // each step presses its buttons (down), polls, reads ev, then releases them (up, or down unless hold) and polls again
  const pad=(steps)=>page.evaluate(async steps=>{const g=await import('/src/game.js'),b=window.__gp.buttons,out=[];
    for(const s of steps){if(s.axes)window.__gp.axes=s.axes;for(const i of s.down||[])b[i].pressed=true;g.handlePad();if(s.ev)out.push(await (0,eval)(s.ev));
      for(const i of s.up||s.down||[])if(!s.hold)b[i].pressed=false;g.handlePad();}
    const f=document.querySelector('.over .padfocus');return {out,focus:f&&f.id,state:g.state};},steps);
  // the title menu: the first plain button is focused, A presses it, B backs out
  let r=await pad([{down:[1]}]);
  expect(r.focus).toBe('newBtn');
  r=await pad([{down:[0]}]);
  await expect(page.locator('#newWorld')).toBeVisible();
  expect(r.focus).toBe('createBtn');
  await pad([{down:[1]}]);
  await expect(page.locator('#newWorld')).toBeHidden();
  // the menu wraps into rows: down to Achievements, left to Settings, A opens it; a slider moves with right, B closes it
  r=await pad([{down:[13]},{down:[14]}]);
  expect(r.focus).toBe('setBtn');
  r=await pad([{down:[0]}]);
  await expect(page.locator('#settings')).toBeVisible();
  expect(r.focus).toBe('sndC');
  r=await pad([{down:[13]},{down:[15],ev:'document.getElementById("volMaster").value'}]);
  expect(r.focus).toBe('volMaster');
  expect(+r.out[0]).toBe(85);
  await pad([{down:[1]}]);
  await expect(page.locator('#settings')).toBeHidden();

  await newSmallWorld(page);
  // B reaches a peel wall beside the player; it peels, and pressing it doesn't raise a shield
  const px=await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player;g.player.acc[0]={id:'quilt',n:1};
    const x=Math.floor(p.x)+2,y=Math.floor(p.y);for(const k of[0,1])g.setTile(x,y+k,g.T.PEEL);return x;});
  r=await pad([{down:[1],hold:1,ev:'import("/src/game.js").then(g=>[g.pad.blk,g.pad.noBlk])'}]);
  expect(r.out[0]).toEqual([false,true]);
  await until(page,async x=>{const g=await import('/src/game.js'),p=g.player;return g.tileAt(x,Math.floor(p.y))!==g.T.PEEL;},px);
  // B held with nothing in reach blocks: out on open ground away from the cabin (the button is still held from above: release it first)
  await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player,x=Math.floor(g.W*.85);let y=g.H-2;while(y>1&&!(g.tileAt(x,y-1)&&!g.tileAt(x,y)&&!g.tileAt(x,y+1)))y--;
    for(let dy=-1;dy<=3;dy++)for(let dx=-3;dx<=3;dx++)if(g.tileAt(x+dx,y+dy)===g.T.DOOR||g.tileAt(x+dx,y+dy)===g.T.CHEST)g.setTile(x+dx,y+dy,0);p.x=x+.5;p.y=y;p.vx=p.vy=0;g.pad.aimT=0;});
  // a townsperson aimed at beyond talking range (6 tiles, as with the Reach accessory's longer aim) isn't reached
  const far=await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player,n={x:p.x+7,y:p.y,type:'guide'};g.npcs.push(n);
    g.pad.aimT=1;g.mouse.wx=n.x;g.mouse.wy=n.y+1;const r=g.padInteract();g.mouse.rp=false;g.npcs.splice(g.npcs.indexOf(n),1);g.pad.aimT=0;return r;});
  expect(far).toBe(false);
  // Block on its own button (here R3) raises the shield through held('block'), without Interact
  const own=await page.evaluate(async()=>{const g=await import('/src/game.js'),b=window.__gp.buttons;g.SET.pad.block=11;b[11].pressed=true;g.handlePad();g.updatePlayer(1/60);const r=[g.player.blocking,g.pad.blk];
    b[11].pressed=false;g.handlePad();g.updatePlayer(1/60);r.push(g.player.blocking);g.SET.pad.block=-1;return r;});
  expect(own).toEqual([true,false,false]);
  r=await pad([{up:[1]},{down:[1],hold:1,ev:'import("/src/game.js").then(g=>g.pad.blk)'}]);
  expect(r.out[0]).toBe(true);
  // the pad dropping out while B is held lowers the shield
  const lowered=await page.evaluate(async()=>{const g=await import('/src/game.js');g.updatePlayer(1/60);const up=g.player.blocking;const gp=navigator.getGamepads;navigator.getGamepads=()=>[];g.handlePad();g.updatePlayer(1/60);const r=[up,g.player.blocking];navigator.getGamepads=gp;return r;});
  expect(lowered).toEqual([true,false]);
  await pad([{up:[1]}]);
  // D-pad up drinks a potion and no longer counts as up
  const hp=await page.evaluate(async()=>{const g=await import('/src/game.js');g.addItem('potion',1);g.player.hp=10;g.player.potT=0;window.__gp.buttons[12].pressed=true;g.handlePad();const r=[g.player.hp,g.pad.held.up,g.pad.held.heal];window.__gp.buttons[12].pressed=false;g.handlePad();return r;});
  expect(hp[0]).toBeGreaterThan(10);
  expect(hp[1]).toBe(false);
  expect(hp[2]).toBe(true);
});

test('gamepad: right stick aim reaches further with tilt, and down flattens at once',async({page})=>{
  await page.addInitScript(()=>{
    const gp={id:'Test pad',connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
    window.__gp=gp;navigator.getGamepads=()=>[gp];
  });
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player,gp=window.__gp,out={};
    // open ground away from the cabin, settled on it
    const x=Math.floor(g.W*.85);let y=g.H-2;while(y>1&&!(g.tileAt(x,y-1)&&!g.tileAt(x,y)&&!g.tileAt(x,y+1)&&!g.tileAt(x+1,y)&&!g.tileAt(x-1,y)))y--;
    for(let dx=-1;dx<=1;dx++)g.setTile(x+dx,y-1,g.T.DIRT);p.x=x+.5;p.y=y;p.vx=p.vy=0;
    const step=(n=1)=>{for(let i=0;i<n;i++){g.handlePad();g.updatePlayer(1/60);g.updateCamera(1/60);}};
    g.pad.active=true;step(40);out.ground=p.onGround;
    // aim: a light tilt stays beside the player, a full one goes out to (but inside) reach
    const pick=p.inv.findIndex(s=>s&&g.ITEMS[s.id].pick);p.sel=pick;out.pick=pick;
    gp.axes=[0,0,.4,0];step(40);out.near=g.mouse.wx-p.x;
    gp.axes=[0,0,1,0];step(40);out.far=g.mouse.wx-p.x;out.snapped=g.mouse.wx%1;out.reach=g.reachOK(Math.floor(g.mouse.wx),Math.floor(g.mouse.wy));
    const cell=[g.mouse.wx,g.mouse.wy];gp.axes=[0,0,.97,.04];step(10);out.held=g.mouse.wx===cell[0]&&g.mouse.wy===cell[1];
    // a sudden full tilt (no easing in from a partial one) snaps to a tile in reach, in every direction
    out.fresh=[];for(const [ax,ay] of [[1,0],[-1,0],[0,-1],[.71,.71]]){gp.axes=[0,0,0,0];g.pad.aimT=0;step();gp.axes=[0,0,ax,ay];step();out.fresh.push(g.reachOK(Math.floor(g.mouse.wx),Math.floor(g.mouse.wy)));}
    gp.axes=[0,0,0,0];
    // navigating the backpack with the stick doesn't flatten the player behind it
    gp.buttons[3].pressed=true;g.handlePad();gp.buttons[3].pressed=false;g.handlePad();gp.axes=[0,.9,0,0];step(2);out.inv=[g.invOpen,!!p.flat];gp.axes=[0,0,0,0];step();g.setInv(false);step(3);
    // down on the stick flattens on the first frame; pushed more sideways than down it doesn't
    gp.axes=[0,.9,0,0];step();out.flat=p.flat;gp.axes=[0,0,0,0];step(3);out.up=!p.flat;
    gp.axes=[.9,.7,0,0];step();out.diag=p.flat;gp.axes=[0,0,0,0];step(3);p.x=x+.5;p.vx=0;step(5);
    // on a platform down drops through instead
    for(let dx=-1;dx<=1;dx++)g.setTile(x+dx,y-1,g.T.PLATFORM);step(5);out.platGround=p.onGround;
    gp.axes=[0,.9,0,0];step();out.platFlat=p.flat;gp.axes=[0,0,0,0];for(let dx=-1;dx<=1;dx++)g.setTile(x+dx,y-1,g.T.DIRT);p.x=x+.5;p.y=y;p.vx=p.vy=0;step(20);
    // D-pad down is the Flatten button: it flattens and no longer counts as down
    gp.buttons[13].pressed=true;step();out.dpad=[p.flat,g.pad.held.down];gp.buttons[13].pressed=false;step(3);
    return out;});
  expect(r.ground).toBe(true);
  expect(r.pick).toBeGreaterThanOrEqual(0);
  expect(r.near).toBeGreaterThan(.5);expect(r.near).toBeLessThan(2.6);
  expect(r.far).toBeGreaterThan(4.4);
  expect(r.snapped).toBeCloseTo(.5,5);
  expect(r.reach).toBe(true);
  expect(r.held).toBe(true);
  expect(r.fresh).toEqual([true,true,true,true]);
  expect(r.inv).toEqual([true,false]);
  expect(r.flat).toBe(true);expect(r.up).toBe(true);
  expect(r.diag).toBe(false);
  expect(r.platGround).toBe(true);expect(r.platFlat).toBe(false);
  expect(r.dpad).toEqual([true,false]);
});

test('gamepad: button names follow the controller, and rumble (combining, Low, Off)',async({page})=>{
  await page.addInitScript(()=>{
    const gp={id:'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',connected:true,mapping:'standard',axes:[0,0,0,0],
      buttons:Array.from({length:17},()=>({pressed:false,value:0})),vibrationActuator:{playEffect:(t,o)=>{window.__rum.push([t,+o.weakMagnitude.toFixed(3),+o.strongMagnitude.toFixed(3),o.duration]);return Promise.resolve('complete');},reset:()=>{window.__rumReset++;return Promise.resolve('complete');}}};
    window.__rum=[];window.__rumReset=0;window.__gp=gp;navigator.getGamepads=()=>[gp];
  });
  await boot(page);
  await newSmallWorld(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js'),gp=window.__gp,b=gp.buttons,out={};
    // button names in the page are pictures (Input Prompts), named for screen readers
    const L=q=>{const e=document.querySelector(q),i=e.querySelector('.btnpic');return i?'pic:'+i.getAttribute('aria-label'):e.textContent;};
    b[3].pressed=true;g.handlePad();b[3].pressed=false;g.handlePad();g.setInv(false);
    out.ps=[g.padStyle(),g.PADNAME(0),g.PADNAME(9),L('#padHint [data-pb="0"]'),L('#howto [data-pa="use"]')];
    // taking a hit rumbles both motors (a small screen shake adds none of its own)
    window.__rum.length=0;const p=g.player;p.inv_t=0;p.hp=p.max;g.hurtPlayer(10);out.hurt=window.__rum.slice();
    // a weaker effect doesn't cut off a stronger one still playing; a stronger one combines with it, keeping each motor's max
    window.__rum.length=0;g.rumble(.2,.9,400);g.rumble(.1,.1,40);g.rumble(.95,.2,50);out.mix=window.__rum.slice();
    // Low halves every effect, Off stops them
    g.SET.rumble='low';g.rumble(1,1,500);out.low=window.__rum.at(-1);
    // and turning it Off stops the effect still playing (the Low one above), once
    g.SET.rumble='off';const n=window.__rum.length;g.rumble(1,1,900);g.shake(.9);out.off=window.__rum.length-n;out.reset=window.__rumReset;g.SET.rumble='full';
    // Settings > Button names overrides the match, and an Xbox pad isn't taken for a PlayStation one
    g.SET.padNames='nin';out.nin=g.PADNAME(0);g.SET.padNames='auto';
    gp.id='Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';g.handlePad();out.xbox=[g.padStyle(),L('#padHint [data-pb="0"]')];
    // a button with no picture (PlayStation's PS button) stays a name
    out.nopic=g.padPic(16);g.SET.padNames='ps';out.nopic=[out.nopic.includes('btnpic'),g.padPic(16)];g.SET.padNames='auto';
    return out;});
  expect(r.ps).toEqual(['ps','✕','Options','pic:✕','pic:R2']);
  expect(r.hurt.length).toBe(1);expect(r.hurt[0][0]).toBe('dual-rumble');expect(r.hurt[0][1]).toBeGreaterThan(.15);expect(r.hurt[0][2]).toBeGreaterThan(r.hurt[0][1]);
  expect(r.mix.length).toBe(2);expect(r.mix[1].slice(1,3)).toEqual([.95,.9]);expect(r.mix[1][3]).toBeGreaterThan(300);
  expect(r.low.slice(1,3)).toEqual([.5,.5]);
  expect(r.off).toBe(0);expect(r.reset).toBe(1);
  expect(r.nin).toBe('B');
  expect(r.xbox).toEqual(['xbox','pic:A']);expect(r.nopic).toEqual([true,'PS']);
});

test('gamepad: partners on the d-pad and Mount on L3, and older saved layouts move over once',async({page})=>{
  // runs after the settings the beforeEach writes, so a layout saved by an older build can stand in for them on a reload
  await page.addInitScript(()=>{const pad=sessionStorage.getItem('__pad');if(pad)localStorage.setItem('folded-frontier-settings',JSON.stringify({snd:false,intro:false,hints:false,pad:JSON.parse(pad)}));});
  await boot(page);
  let r=await page.evaluate(async()=>{const g=await import('/src/game.js');g.SET.padNames='xbox';g.padLabels();const L=q=>{const e=document.querySelector(q),i=e.querySelector('.btnpic');return i?'pic:'+i.getAttribute('aria-label'):e.textContent;};return [g.SET.pad.partner,g.SET.pad.ability,g.SET.pad.mount,g.PADNAME(g.SET.pad.partner),g.PADNAME(g.SET.pad.ability),L('#howto [data-pa="mount"]')];});
  expect(r).toEqual([14,15,10,'D-pad ←','D-pad →','pic:LS']);
  // settings saved by an older build: the old default layout moves over; one with the partner move rebound is left alone
  for(const [pad,want,more] of [[{jump:0,interact:1,dash:2,inv:3,pl:4,pr:5,hook:6,use:7,map:8,ability:10,partner:11,mount:-1},[15,14,10]],
    [{jump:0,interact:1,dash:2,inv:3,pl:4,pr:5,hook:6,use:7,map:8,ability:3,partner:11,mount:-1},[3,11,-1]],
    // jump rebound to d-pad up: Quick heal isn't added onto it
    [{jump:12,interact:1,dash:2,inv:3,pl:4,pr:5,hook:6,use:7,map:8,ability:10,partner:11,mount:-1},[15,14,10],{jump:12,heal:-1,flat:13}]]){
    await page.evaluate(pad=>sessionStorage.setItem('__pad',JSON.stringify(pad)),pad);
    await page.reload();
    await until(page,async()=>(await import('/src/game.js')).state==='title');
    r=await page.evaluate(async()=>{const g=await import('/src/game.js');return [g.SET.pad.ability,g.SET.pad.partner,g.SET.pad.mount,g.SET.padV,g.SET.pad];});
    expect(r.slice(0,4)).toEqual([...want,2]);
    if(more)for(const k in more)expect(r[4][k]).toBe(more[k]);
  }
});

// The dev animation viewer (#99, dev/anim.html): it boots the game's modules without a world, poses a rig on its stage,
// sets keys where a part is dragged, and its clip text reads back into the clip
test('animation viewer: loads rigs and clips, edits keys, and reads clip text back',async({page})=>{
  await page.goto('/dev/anim.html');
  await page.waitForFunction(()=>window.__anim&&window.__anim.R,null,{timeout:90_000});
  const r=await page.evaluate(async()=>{const a=window.__anim,out={};
    out.subj=document.querySelectorAll('#subj option').length;out.kind=a.R.k;
    // a foe's rig and its clip
    const i=[...document.querySelectorAll('#subj option')].findIndex(o=>o.textContent==='slime');a.pick(i);out.slime=a.R.k;out.clip=a.clip;
    // a key at the playhead, as a drag on a part sets one
    a.seek(0);const sel=document.getElementById('part');sel.value=String(a.R.d.pi.body??0);sel.dispatchEvent(new Event('change'));
    a.setKey(a.R.d.parts[+sel.value].n,'r',0,.5);const K=a.R.d.clips[a.clip].tr[a.R.d.parts[+sel.value].n].r;out.key=K.find(k=>k[0]===0)[1];
    // a looping clip's closing key follows the first
    out.close=a.R.d.clips[a.clip].loop?K[K.length-1][1]:.5;
    // the clip text applies back
    const ta=document.getElementById('out');ta.value=a.clip+':{len:1,loop:1,tr:{'+a.R.d.parts[+sel.value].n+':{r:[[0,.25,"io"],[1,.25]]}}}';document.getElementById('apply').click();
    out.applied=a.R.d.clips[a.clip].tr[a.R.d.parts[+sel.value].n].r[0][1];
    document.getElementById('revert').click();out.reverted=a.R.d.clips[a.clip].tr[a.R.d.parts[+sel.value].n]?.r?.[0]?.[1]!==.25;
    return out;});
  expect(r.subj).toBeGreaterThan(30);
  expect(['human','hero']).toContain(r.kind);
  expect(r.slime).toBe('slime');
  expect(r.key).toBe(.5);
  expect(r.close).toBe(.5);
  expect(r.applied).toBe(.25);
  expect(r.reverted).toBe(true);
});

test('difficulty: picked with the world, changed from the pause menu, kept in the save, and felt',async({page})=>{
  await boot(page);await page.click('#newBtn');await page.fill('#seedIn',SEED);await page.click('#sizeSeg button[data-s="s"]');
  await page.click('#diffSeg button[data-d="hard"]');await expect(page.locator('#diffNote')).toContainText('harder');
  await page.click('#createBtn');await until(page,async()=>(await import('/src/game.js')).state==='play');
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js'),p=g.player,o={start:g.diff};
    p.armor=[null,null,null];p.acc=[null,null,null];p.badgesOn=[];
    for(const k of['easy','normal','hard']){g.setDiff(k);p.hp=p.max=1000;p.inv_t=0;p.dashI=0;p.dead=false;g.hurtPlayer(50,p.x+1);const hit=1000-p.hp;const e=g.spawnEnemy('zombie',p.x+30,p.y+5),hp=e.max;g.removeEnemy(e);g.setEnemies(g.enemies.filter(x=>x!==e));
      p.hp=1;p.coins=100;p.inv_t=0;g.hurtPlayer(500,p.x+1);const coins=p.coins;p.dead=false;p.hp=p.max;o[k]=[hit,hp,coins];}
    o.base=g.EN.zombie.hp;g.setDiff('hard');document.getElementById('dead').hidden=true;g.setState('play');g.pause(true);return o;});
  expect(r.start).toBe('hard');expect(r.normal).toEqual([50,r.base,75]);expect(r.easy).toEqual([30,Math.round(r.base*.75),100]);expect(r.hard).toEqual([70,Math.round(r.base*1.3),50]);
  await expect(page.locator('#diff2Seg button.on')).toHaveText('Hard');
  await page.click('#diff2Seg button[data-d="easy"]');expect((await savedWorld(page)).diff).toBe('easy');
  // an older save has none, and loads as normal
  expect(await page.evaluate(async()=>{const g=await import('/src/game.js'),d=await g.storedSave();g.loadWorld(d);const a=g.diff;delete d.diff;g.loadWorld(await(async()=>{const e=await g.storedSave();delete e.diff;return e;})());return [a,g.diff];})).toEqual(['easy','normal']);
});

test('the candles call the Ink Moon once the four keepers have fallen',async({page})=>{
  await boot(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js'),o={};g.newWorld(5,'s');const[sx,sy]=g.BIO.shrine,p=g.player;p.x=sx;p.y=sy+2;g.setInkMoon(false);g.setWorldTime(12);
    let n=0;for(let x=sx-9;x<=sx+9;x++)if(g.tileAt(x,sy)===g.T.PEDESTAL){g.setTile(x,sy+1,g.T.CANDLE);n++;}o.lit=[n,g.candlesLit()];
    g.checkRitual();o.early=!!g.BIO.call;g.setQuests({king:1,crane:1,lev:1,folio:1});
    g.checkRitual();o.day=[g.BIO.call,g.inkMoon,!!g.boss];
    let cx=0;for(let x=sx-9;x<=sx+9&&!cx;x++)if(g.tileAt(x,sy+1)===g.T.CANDLE)cx=x;g.setTile(cx,sy+1,g.T.AIR);const five=g.candlesLit();p.x=sx+60;g.checkRitual();p.x=sx;o.out=[five<5,g.BIO.call];g.setTile(cx,sy+1,g.T.CANDLE);
    g.setWorldTime(22);g.checkRitual();o.night=[g.BIO.call,g.inkMoon,!!g.boss];g.checkRitual();o.boss=g.boss&&g.boss.type;
    // called by day: the moon rises at the next dusk by itself (too early in the world for a natural one)
    for(const e of g.enemies)g.removeEnemy(e);g.setEnemies([]);g.setBoss(null);g.setInkMoon(false);g.setNightsSeen(0);g.BIO.call=0;g.setWorldTime(19.49);g.checkRitual();o.eve=[g.BIO.call,g.inkMoon];p.hp=p.max=1e6;g.startPlay();return o;});
  expect(r.lit[1]).toBeGreaterThanOrEqual(5);expect(r.early).toBe(false);expect(r.day).toEqual([1,false,false]);
  expect(r.night).toEqual([1,true,false]);expect(r.boss).toBe('unfolded');if(r.out[0])expect(r.out[1]).toBe(0);
  expect(r.eve).toEqual([1,false]);await until(page,async()=>(await import('/src/game.js')).inkMoon);
});

test('music: a track per boss, dungeon and layer; and each dungeon boss has its Journal page',async({page})=>{
  await boot(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js'),o={bad:[]};g.newWorld(5,'l');g.setState('play');
    for(const k in g.MUS){const M=g.MUS[k];if(M.mel.length!==64||!/^[0-9a-f.-]+$/.test(M.mel)||M.ch.length!==8||M.bp.length!==8||M.dr.length!==8)o.bad.push(k);}
    o.noBoss=Object.keys(g.EN).filter(k=>g.EN[k].boss&&!g.MUS['b_'+k]);o.noLay=Object.values(g.DUNGEONS).map(d=>d.lay).concat('sky','deep').filter(l=>!g.MUS[l]);
    o.same=new Set(Object.values(g.MUS).map(M=>M.mel+M.sc)).size===Object.keys(g.MUS).length;
    // the music follows the layer after a moment, and a boss over everything
    const p=g.player,at=(x,y,t)=>{p.x=x;p.y=y;g.setWorldClock(g.worldClock+t);return g.pickMusic();};const b=g.BIO.dun.clock;o.seq=[at(p.x,p.y,0),at(p.x,p.y,2)];const hx=p.x,hy=p.y;
    o.tower=[at(b.x+11,b.y+12,0),at(b.x+11,b.y+12,2)];o.home=[at(hx,hy,0),at(hx,hy,2)];
    const e=g.spawnEnemy('mainspring',hx,hy+4);o.boss=g.pickMusic();g.removeEnemy(e);g.setEnemies([]);g.setBoss(null);
    g.setQuests({scrap:1,clock:1,arch:1,obs:1,temple:1});g.syncLore();o.pages=Object.keys(g.lore.f).filter(k=>k.startsWith('d_')).length;o.html=g.loreHTML().includes('The dungeons · 5 / 5');g.setState('title');return o;});
  expect(r).toMatchObject({bad:[],noBoss:[],noLay:[],same:true,tower:[r.seq[1],'tower'],boss:'b_mainspring',pages:5,html:true});expect(r.home[1]).toBe(r.seq[1]);
});

test('the gap fold leaves a sketched bridge to be popped',async({page})=>{
  await boot(page);
  const r=await page.evaluate(async()=>{const g=await import('/src/game.js');g.newWorld(5,'l');const p=g.player,X=60,Y=g.H-20;
    for(let x=X-4;x<X+16;x++)for(let y=Y-6;y<Y+5;y++){g.setTile(x,y,y<Y&&(x<X||x>X+7)?g.T.STONE:g.T.AIR);}
    p.x=X-.5;p.y=Y;const open=g.foldSpot(1);for(let x=X;x<=X+7;x++)g.setTile(x,Y-1,g.T.SKETCH);const sketch=g.foldSpot(1);
    // building both banks up doesn't get round it, but one under solid ground is no bridge
    for(let x=X-4;x<X+16;x++)if(x<X||x>X+7)g.setTile(x,Y,g.T.STONE);p.y=Y+1;const raised=g.foldSpot(1);
    for(let x=X;x<=X+7;x++){g.setTile(x,Y-2,g.T.SKETCH);g.setTile(x,Y-1,g.T.STONE);}for(let x=X-4;x<X+16;x++)if(x<X||x>X+7)for(let y=Y+1;y<Y+4;y++)g.setTile(x,y,g.T.STONE);p.y=Y+4;return {open,sketch,raised,under:g.foldSpot(1)};});
  expect(r.open).toEqual([68,expect.any(Number)]);expect([r.sketch,r.raised]).toEqual([null,null]);expect(r.under).toEqual([68,expect.any(Number)]);
});

test.describe('server saves',()=>{
  // pages drawing in software WebGL: keep them small
  test.use({viewport:{width:640,height:420}});
  let srv,data,port,down;
  test.beforeEach(async()=>{down=false;data=await mkdtemp(path.join(os.tmpdir(),'ff-srv-'));srv=makeServer({data,password:'pw'});await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));port=srv.address().port;});
  test.afterEach(async()=>{await new Promise(ok=>{srv.close(ok);srv.closeAllConnections();});await rm(data,{recursive:true,force:true});});
  // the page's api/ calls go to the save server, as nginx passes them on; `down` plays a server that is away, `drop` loses one answer
  // `wait` holds calls back until it resolves, `cut` drops the nth upload from now before it arrives, `mute` loses the health checks
  let drop=false,wait=null,cut=0,mute=false;
  const wire=async page=>{await page.route('**/api/**',async route=>{await wait;const q=route.request();if(down||mute&&/health/.test(q.url())||q.method()==='PUT'&&cut&&!--cut)return route.abort();const u=new URL(q.url());
      const r=await fetch(`http://127.0.0.1:${port}${u.pathname}`,{method:q.method(),headers:Object.fromEntries(Object.entries(q.headers()).filter(([k])=>/^(authorization|x-ff-pin|if-|content-type)/.test(k))),body:q.postDataBuffer()||undefined});
      if(drop&&q.method()==='PUT'){drop=false;return route.abort();}await route.fulfill({status:r.status,headers:{'content-type':'application/json',...(r.headers.get('etag')?{etag:'W/'+r.headers.get('etag')}:{})},body:Buffer.from(await r.arrayBuffer())});});};
  // refused and lost calls are the browser's own console errors here, not the game's
  const quiet=page=>{page.errors=page.errors.filter(e=>!/Failed to load resource/.test(e));};
  const connect=async(page,pin='')=>{await page.fill('#srvName','ann');await page.fill('#srvPass','pw');await page.fill('#srvPin',pin);await page.click('#srvGo');await expect(page.locator('#srvIn')).toBeVisible();await expect(page.locator('#srvMsg')).not.toHaveText('One moment…');};
  const st=page=>until(page,async()=>{const g=await import('/src/game.js');await g.srvSend();return g.srvS.st==='ok';});
  const files=async()=>(await (await fetch(`http://127.0.0.1:${port}/api/saves/ann`,{headers:{Authorization:'Bearer pw'}})).json());
  // two games drawing at once starve each other in software WebGL (a page load took over two minutes on CI), so only the one in use draws
  const holdable=page=>page.addInitScript(()=>{const raf=window.requestAnimationFrame.bind(window);window.__hold=false;
    window.requestAnimationFrame=f=>{const go=()=>window.__hold?setTimeout(go,50):raf(f);return go();};});
  const only=async(on,off)=>{await off.evaluate(()=>{window.__hold=true;});await on.evaluate(()=>{window.__hold=false;});};
  const setCoins=(page,n)=>page.evaluate(async n=>{const g=await import('/src/game.js');g.player.coins=n;await g.save();await g.srvSend();return g.srvS.st;},n);

  test('without a server nothing shows',async({page})=>{await boot(page);await page.evaluate(async()=>(await import('/src/game.js')).srvBoot());await expect(page.locator('#srvBtn')).toBeHidden();});

  test('a world goes to the server, comes back on another device, and a clash keeps both',async({page,browser})=>{test.setTimeout(240_000);
    await wire(page);await holdable(page);await boot(page);await newSmallWorld(page);await page.evaluate(async()=>(await import('/src/game.js')).pause(true));
    await page.click('#srv2Btn');await page.fill('#srvName','ann');await page.fill('#srvPass','nope');await page.click('#srvGo');await expect(page.locator('#srvMsg')).toContainText('password');quiet(page);
    await connect(page);await st(page);let l=await files();expect(l.length).toBe(1);expect(l[0].world).toMatch(/^smoke-test-s-[a-z0-9]{6}$/);
    expect(JSON.parse(await readFile(path.join(data,'saves','ann',l[0].world+'.json'),'utf8')).code).toMatch(/^FF1:/);
    await expect(page.locator('.srvRow')).toContainText('in this browser');await page.click('#srvClose');
    expect(await setCoins(page,111)).toBe('ok');
    // an answer lost on the way back is recognised as our own upload, not a clash
    drop=true;expect(await setCoins(page,112)).toBe('offline');expect(await setCoins(page,113)).toBe('ok');quiet(page);
    // another device: sign in, load it, play on
    const ctx=await browser.newContext({viewport:{width:640,height:420}}),b=await ctx.newPage();b.errors=[];b.on('pageerror',e=>b.errors.push(String(e)));b.on('console',m=>{const u=m.location().url||'';if(m.type()==='error'&&!/^https?:\/\/fonts\./.test(u)&&!/favicon\.ico$/.test(u))b.errors.push(m.text());});await b.addInitScript(()=>localStorage.setItem('folded-frontier-settings',JSON.stringify({snd:false,intro:false,hints:false})));
    await wire(b);await holdable(b);await only(b,page);await b.goto(page.url());await expect(b.locator('#srvBtn')).toBeVisible();await until(b,async()=>(await import('/src/game.js')).booted);await b.click('#srvBtn');await connect(b);
    await b.click('.srvRow button');await until(b,async()=>(await import('/src/game.js')).state==='play');
    expect(await b.evaluate(async()=>{const g=await import('/src/game.js');return [g.player.coins,g.seedText];})).toEqual([113,SEED]);expect(await setCoins(b,200)).toBe('ok');
    // the first one, reopened, continues from the newer copy
    await only(page,b);await page.reload();await until(page,async()=>{const g=await import('/src/game.js');if(!g.booted)return false;await g.srvBoot();return true;});
    await page.click('#contBtn');await until(page,async()=>{const g=await import('/src/game.js');return g.state==='play'&&g.player.coins===200;});await st(page);
    // both play on: the second write is caught, and nothing is lost
    await only(b,page);expect(await setCoins(b,300)).toBe('clash');await b.evaluate(async()=>(await import('/src/game.js')).pause(true));await expect(b.locator('#srvLine')).toContainText('somewhere else');
    await b.click('#srv2Btn');await expect(b.locator('#srvConf')).toBeVisible();await b.click('#srvMine');await expect(b.locator('#srvMsg')).toContainText('Kept');await expect(b.locator('#srvConf')).toBeHidden();
    l=await files();expect(l.length).toBe(2);await expect(b.locator('.srvRow')).toHaveCount(2);
    // removing takes a second press
    const rm=b.locator('.srvRow button',{hasText:'Remove'});await rm.click();expect((await files()).length).toBe(2);await b.locator('.srvRow button',{hasText:'Sure?'}).click();await expect(b.locator('.srvRow')).toHaveCount(1);
    // the first device now takes the server's
    await only(page,b);expect(await setCoins(page,250)).toBe('clash');await page.evaluate(async()=>(await import('/src/game.js')).pause(true));await page.click('#srv2Btn');await page.click('#srvTheirs');
    await until(page,async()=>{const g=await import('/src/game.js');return g.state==='play'&&g.player.coins===300;});expect((await files()).length).toBe(2);
    quiet(page);quiet(b);expect(b.errors).toEqual([]);await ctx.close();
  });

  test('the server away: play goes on, and the next save catches up; an older save and a PIN',async({page})=>{test.setTimeout(240_000);
    await wire(page);await boot(page);await newSmallWorld(page);
    // a save from before worlds had ids
    await page.evaluate(async()=>{const g=await import('/src/game.js');await g.save();const d=await g.storedSave();delete d.uid;await g.storeSave(JSON.stringify(d));});const was=await savedWorld(page);
    await page.reload();await expect(page.locator('#srvBtn')).toBeVisible();await until(page,async()=>(await import('/src/game.js')).booted);await page.click('#srvBtn');await connect(page,'4321');await st(page);
    // giving it an id changes nothing else, though the title screen has moved the live world on
    const now=await savedWorld(page);expect(now.uid).toMatch(/^smoke-test-s-/);expect([now.p.x,now.p.y,now.time]).toEqual([was.p.x,was.p.y,was.time]);
    let l=await files();expect(l.error).toBe('wrong PIN');
    await page.click('#srvClose');await page.click('#contBtn');await until(page,async()=>(await import('/src/game.js')).state==='play');
    down=true;expect(await setCoins(page,77)).toBe('offline');expect((await savedWorld(page)).p.coins).toBe(77);
    // a different world can't push this one out of the browser while it isn't on the server
    mute=true;await page.reload();await until(page,async()=>{const g=await import('/src/game.js');if(!g.booted)return false;await g.srvBoot();return true;});
    await page.click('#contBtn');await until(page,async()=>{const g=await import('/src/game.js');return g.state==='play'&&g.player.coins===77;});
    down=false;expect(await setCoins(page,78)).toBe('ok');
    // signed out, a save is remembered as not sent; a failed sign-in under another name forgets nothing; signing in again sends it
    const rec=()=>page.evaluate(async()=>{const g=await import('/src/game.js');return JSON.parse(localStorage.getItem('folded-frontier-server')).w[g.last.uid];});
    await page.evaluate(async()=>(await import('/src/game.js')).pause(true));await page.click('#srv2Btn');await page.click('#srvOff');await setCoins(page,79);const r=await rec();expect([r.dirty,!!r.rev]).toEqual([1,true]);

    // (the server was away when the page opened, so it never said it has a password: the form asks anyway)
    await page.fill('#srvName','bob');await page.fill('#srvPass','nope');mute=false;await page.click('#srvGo');await expect(page.locator('#srvMsg')).toContainText('password');await setCoins(page,80);expect((await rec()).rev).toBe(r.rev);
    await connect(page,'4321');await st(page);const r2=await rec();expect([r2.dirty,r2.rev!==r.rev,!!r2.clash]).toEqual([0,true,false]);
    // a save made while a sign-in that fails is still waiting is marked too
    await page.click('#srvOff');let go;wait=new Promise(ok=>{go=ok;});await page.fill('#srvName','bob');await page.fill('#srvPass','nope');await page.click('#srvGo');await setCoins(page,81);go();wait=null;
    await expect(page.locator('#srvMsg')).toContainText('password');expect((await rec()).dirty).toBe(1);await connect(page,'4321');await st(page);
    // keeping this browser's world when its upload gets lost says so, and the next save sends it
    const H={Authorization:'Bearer pw','X-FF-Pin':'4321'},url=`http://127.0.0.1:${port}/api/saves/ann`,w=(await (await fetch(url,{headers:H})).json())[0],d=await (await fetch(url+'/'+w.world,{headers:H})).json();
    expect((await fetch(url+'/'+w.world,{method:'PUT',headers:{...H,'Content-Type':'application/json','If-Match':`"${w.rev}"`},body:JSON.stringify({...d,n:'other'})})).ok).toBe(true);
    expect(await setCoins(page,82)).toBe('clash');cut=2;await page.click('#srvMine');await expect(page.locator('#srvMsg')).toContainText('could not be sent yet');const r3=await rec();expect([r3.dirty,!!r3.clash]).toEqual([1,false]);
    expect(await setCoins(page,83)).toBe('ok');expect((await rec()).dirty).toBe(0);quiet(page);
  });
});
