'use strict';
/* Headless environment: runs the REAL game script from index.html in a VM
   with DOM/canvas/audio stubs. Only purely-visual systems are stubbed out
   (particles via explode/terrainSpark, sound, rendering); all mechanics --
   spawns, formations, bullet patterns, boss kits, terrain, capsules,
   shield/lives rules, collisions -- are the shipped code.
   Math.random is seeded BEFORE the game code loads so even the starfield
   init is deterministic (it wraps and consumes RNG during play). */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const INDEX = process.env.GAME_HTML ||
  [path.join(__dirname, '..', 'index.html'),
   path.join(process.env.HOME || '', 'workspace/ts-spaces/sha-luo-man-she-shi-zhan-ji-you-xi/index.html')]
    .find(p => fs.existsSync(p));

function loadGame() {
  const html = fs.readFileSync(INDEX, 'utf8');
  const m = html.match(/<script>([\s\S]*)<\/script>/);
  if (!m) throw new Error('script not found');
  let code = m[1];

  const els = new Map();
  class El {
    constructor(tag) {
      this.tagName = tag || 'div'; this.children = []; this.dataset = {};
      this.style = { setProperty() {} }; this.hidden = false; this.value = '55';
      this.textContent = ''; this.innerHTML = ''; this.className = ''; this.id = '';
      const cls = new Set();
      this.classList = {
        add: (...c) => c.forEach(x => cls.add(x)),
        remove: (...c) => c.forEach(x => cls.delete(x)),
        toggle: (c, f) => { if (f === undefined) f = !cls.has(c); f ? cls.add(c) : cls.delete(c); return f; },
        contains: c => cls.has(c),
      };
    }
    appendChild(c) { this.children.push(c); return c; }
    addEventListener() {}
    removeEventListener() {}
    querySelector() { return new El(); }
    querySelectorAll() { return []; }
    getBoundingClientRect() { return { width: 1280, height: 720, left: 0, top: 0 }; }
    getContext() { return ctxStub; }
    setPointerCapture() {}
    blur() {} focus() {} click() {}
    closest() { return null; }
    setAttribute() {}
  }
  const ctxStub = new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return null;
      if (k === 'measureText') return () => ({ width: 10 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient')
        return () => ({ addColorStop() {} });
      if (typeof k === 'string') return t[k] !== undefined ? t[k] : (() => {});
      return undefined;
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  const documentStub = {
    getElementById(id) { if (!els.has(id)) { const e = new El(); e.id = id; els.set(id, e); } return els.get(id); },
    createElement(tag) { return new El(tag); },
    addEventListener() {},
    body: new El('body'),
    activeElement: null,
    fullscreenElement: null,
    documentElement: new El('html'),
    querySelectorAll() { return []; },
    hidden: false,
  };
  class ImageStub {
    constructor() { this.naturalWidth = 960; this.naturalHeight = 540; this.complete = true; this.width = 960; this.height = 540; }
    set src(v) { this._src = v; if (this.onload) this.onload(); }
    get src() { return this._src; }
  }
  let simTime = 0; const timers = [];
  const sandbox = {
    console, document: documentStub, Image: ImageStub,
    location: { search: '' },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: () => 0,
    addEventListener() {},
    setTimeout(fn, ms) { const t = { at: simTime + (ms || 0) / 1000, fn, dead: false }; timers.push(t); return t; },
    clearTimeout(t) { if (t) t.dead = true; },
    setInterval: () => 0, clearInterval() {},
    performance: { now: () => simTime * 1000 },
    URLSearchParams,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.devicePixelRatio = 1;
  vm.createContext(sandbox);
  let rngState = 1;
  sandbox.__rand = () => {
    rngState = (rngState + 0x6D2B79F5) >>> 0;
    let t = rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  sandbox.__setSeed = (seed) => { rngState = seed >>> 0 || 1; };
  vm.runInContext(`Math.random=function(){return globalThis.__rand();}`, sandbox);

  const hook = `
;globalThis.__G={
  get state(){return state},get phase(){return phase},get stageIdx(){return stageIdx},
  get score(){return score},get lives(){return lives},get bombs(){return bombs},
  get ai(){return ai},get player(){return player},get boss(){return boss},
  get enemies(){return enemies},get ebullets(){return ebullets},get capsules(){return capsules},
  get obstacles(){return obstacles},get meteors(){return meteors},get hazards(){return hazards},
  get powerIdx(){return powerIdx},get weapon(){return weapon},get powerLv(){return powerLv},
  get aiKills(){return aiKills},get aiDmg(){return aiDmg},get aiCaps(){return aiCaps},
  get aiSteals(){return aiSteals},get aiHits(){return aiHits},get aiDeaths(){return aiDeaths},
  get aiBombsUsed(){return aiBombsUsed},get aiActs(){return aiActs},
  get stageT(){return stageT},get vert(){return stage().vert},get time(){return time},get hitLog(){return globalThis.__hitLog||[]},
  setWeights(w){AI_WEIGHTS=w},getWeights(){return AI_WEIGHTS},
  setAiPolicy(fn){globalThis.__aiPolicy=fn},
  setTeam(b){teamMode=b},setMode(m){mode=m},setDiff(d){diff=d},
  setStage(i){stageIdx=i},
  setStageT(t){stageT=t;bgScroll=t*78;phase='waves';phaseT=0;},
  setBossPhase(){phase='boss';phaseT=0;terrScale=.2;enemies=[];obstacles=[];formAlive.clear();},
  startGame,startStage,spawnBoss,update,useBomb,activatePower,stageLen,channelAt,
  bossCore:()=>boss?bossCore():null,
  setPointerFire(v){pointerFire=v},
  setMouse(x,y){mouseTarget={x,y};mouseActive=true;lastMouse={x,y};},
  setWeapon(w){weapon=w},setLives(n){lives=n},getPowerSlot(){return powerIdx>=0?POWER[powerIdx].k:null},
  stubVisuals(){globalThis.__hitLog=[];globalThis.__aiPolicy=null;
    const _fwd=aiForward;
    aiForward=()=>{if(globalThis.__aiPolicy){
      const a=globalThis.__aiPolicy(aiObsBuf);
      if(a){aiActBuf.set(a);return aiActBuf;}}
      return _fwd();};const _ph=playerHit,_ah=aiHit;
    playerHit=(c)=>{const before=lives,sh=powerLv.shield;_ph(c);
      if(lives<before||powerLv.shield<sh)globalThis.__hitLog.push({who:'player',contact:c||'bullet/enemy',stage:stageIdx+1,phase,shieldBefore:sh,died:lives<before,x:Math.round(player.x),y:Math.round(player.y)});};
    aiHit=(c)=>{const before=ai?ai.lives:0,sh=ai?ai.lv.shield:0;_ah(c);
      if(ai&&(ai.lives<before||ai.lv.shield<sh))globalThis.__hitLog.push({who:'ai',contact:c||'bullet/enemy',stage:stageIdx+1,phase,shieldBefore:sh,died:ai.lives<before,x:Math.round(ai.x),y:Math.round(ai.y)});};
    explode=()=>{};terrainSpark=()=>{};refreshHUD=()=>{};refreshPowerBar=()=>{};banner=()=>{};
    const _th=terrainH,_ca=channelAt;
    let cScroll=-1,cScale=-1,cStage=-1,cVer=0;
    const cVal=new Array(8192),cStamp=new Int32Array(8192);
    const cCheck=()=>{if(Math.abs(bgScroll-cScroll)>.01||terrScale!==cScale||stageIdx!==cStage){
      cScroll=bgScroll;cScale=terrScale;cStage=stageIdx;cVer++;}};
    terrainH=(pos,side)=>{cCheck();
      const key=((Math.round(pos/8)+512)<<2)+(side<0?1:2);
      if(cStamp[key]===cVer)return cVal[key];
      const v=_th(pos,side);cStamp[key]=cVer;cVal[key]=v;return v;};
    channelAt=(pos)=>{cCheck();
      const key=(Math.round(pos/8)+512)<<2;
      if(cStamp[key]===cVer)return cVal[key];
      const v=_ca(pos);cStamp[key]=cVer;cVal[key]=v;return v;};
    for(const k in SFX)SFX[k]=()=>{};particles=[];},
  clearParticles(){particles=[];floaters=[];},
};`;
  vm.runInContext(code + hook, sandbox, { filename: 'game.js' });
  const G = sandbox.__G;
  G.stubVisuals();
  return {
    G,
    setSeed(seed) { sandbox.__setSeed(seed); },
    advanceTimers(dt) {
      simTime += dt;
      for (let i = timers.length - 1; i >= 0; i--) {
        if (timers[i].dead) { timers.splice(i, 1); continue; }
        if (timers[i].at <= simTime) { const fn = timers[i].fn; timers.splice(i, 1); fn(); }
      }
    },
    resetTimers() { timers.length = 0; },
  };
}

function grantLoadouts(G, stage, realistic) {
  const lv = Math.min(3, 1 + Math.floor(stage / 3));
  G.powerLv.spread = realistic ? 3 : lv; G.powerLv.laser = realistic ? 3 : Math.max(1, lv - 1);
  G.powerLv.missile = realistic ? 2 : lv;
  G.powerLv.option = realistic ? Math.min(14, 2 + stage * 2) : Math.min(8, 2 + stage);
  G.powerLv.shield = realistic ? 1 : 3; G.powerLv.speed = 1; G.powerLv.charge = realistic ? 2 : lv;
  G.setWeapon(stage % 2 ? 'laser' : 'spread');
  if (G.ai) {
    G.ai.lv.spread = Math.max(2, lv); G.ai.lv.laser = lv;
    G.ai.lv.missile = Math.max(2, lv); G.ai.lv.option = Math.min(6, 3 + Math.floor(stage / 2));
    G.ai.lv.shield = realistic ? 2 : 3; G.ai.lv.charge = lv; G.ai.weapon = 'spread';
  }
}

/* simulated human partner (training environment only, not shipped):
   skill 0 = idle (holds position, fires), 1 = mediocre, 2 = good */
function partnerControl(G, skill, t, rng) {
  const p = G.player;
  if (!p || p.dead) { G.setPointerFire(false); return; }
  G.setPointerFire(true);
  if (skill === 0) { G.setMouse(240, 360 + Math.sin(t * .3) * 40); return; }
  const ch = G.channelAt(p.x);
  let tx = skill === 2 ? 300 : 255;
  let ty = 360 + ch.c;
  let target = null;
  if (G.boss && G.boss.mode !== 'dying' && G.boss.mode !== 'enter') target = G.bossCore();
  else {
    let bd = 1e12;
    for (const e of G.enemies) {
      if (!e.active || e.dead || e.x < p.x + 40) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < bd) { bd = d; target = e; }
    }
  }
  if (target) ty = ty * (skill === 2 ? .3 : .45) + target.y * (skill === 2 ? .7 : .55);
  if (G.capsules.length && G.powerIdx < 8) {
    let bc = null, bd = 1e12;
    for (const c of G.capsules) { const d = Math.hypot(c.x - p.x, c.y - p.y); if (d < bd) { bd = d; bc = c; } }
    if (bc && bd < 520) { tx = tx * .4 + bc.x * .6; ty = ty * .4 + bc.y * .6; }
  }
  // bullet repulsion
  const R = skill === 2 ? 250 : 215, str = skill === 2 ? 1.2 : .95;
  for (const b of G.ebullets) {
    const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy);
    if (d < R && d > 1) {
      const ahead = (b.vx * -dx + b.vy * -dy) / (Math.hypot(b.vx, b.vy) * d + 1);
      if (ahead > .3) { const w = (1 - d / R) * 280 * str; tx += dx / d * w; ty += dy / d * w; }
    }
  }
  // enemy body avoidance
  for (const e of G.enemies) {
    if (!e.active || e.dead) continue;
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy);
    const rr = e.r + 130;
    if (d < rr && d > 1) { const w = (1 - d / rr) * 240; tx += dx / d * w; ty += dy / d * w; }
  }
  // hazard avoidance (medium player reads telegraphs imperfectly)
  for (const h of G.hazards || []) {
    if (h.kind === 'ring') {
      const dx = p.x - h.x, dy = p.y - h.y, d = Math.hypot(dx, dy) || 1;
      // head for the gap direction
      const gx = h.x + Math.cos(h.gapA) * h.r, gy = h.y + Math.sin(h.gapA) * h.r;
      const gd = Math.hypot(gx - p.x, gy - p.y);
      if (h.t > h.tele - .4 && gd > 30) { tx += (gx - p.x) / gd * 200; ty += (gy - p.y) / gd * 200; }
      else if (Math.abs(d - h.r) < 90) { const sgn = d < h.r ? -1 : 1; tx += dx / d * 160 * sgn; ty += dy / d * 160 * sgn; }
    } else if (h.kind === 'pool' || h.kind === 'starFall' || h.kind === 'blackHole') {
      const dx = p.x - h.x, dy = p.y - h.y, d = Math.hypot(dx, dy) || 1;
      const rr = (h.r || 90) + 130;
      if (d < rr) { const w = (1 - d / rr) * 300; tx += dx / d * w; ty += dy / d * w; }
    } else if (h.kind === 'pillar') {
      if (Math.abs(p.x - h.u) < (h.w || 60) / 2 + 110) tx += (p.x < h.u ? -190 : 190);
    } else if (h.kind === 'aurora') {
      // bands are horizontal stripes; move away from nearest band centre if known
      if (h.bands) for (const b of h.bands) if (Math.abs(p.y - b) < 80) ty += p.y < b ? -170 : 170;
    }
  }
  // boss signature telegraphs: breath cone / tentacle / slam target
  const boss = G.boss;
  if (boss && (boss.mode === 'sig' || boss.mode === 'sigTele')) {
    const type = boss.sigType;
    if (type && type.includes('Breath')) {
      const c = G.bossCore();
      const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy) || 1;
      let da = Math.atan2(dy, dx) - boss.sigAim;
      while (da > Math.PI) da -= 6.283; while (da < -Math.PI) da += 6.283;
      if (Math.abs(da) < .45 && d < 620) ty += (da > 0 ? 230 : -230);
    } else if (type === 'slam' || type === 'iceSpikes' || type === 'starRain') {
      const dx = p.x - boss.sigTX, dy = p.y - boss.sigTY, d = Math.hypot(dx, dy) || 1;
      if (d < 240) { tx += dx / d * 220; ty += dy / d * 220; }
    } else if (type && type.includes('Tentacle')) {
      ty += p.y < boss.sigTY ? -200 : 200;
    }
  }
  ty += Math.sin(t * (skill === 2 ? 2.2 : 1.7)) * (skill === 2 ? 55 : 45);
  const noise = skill === 2 ? 8 : 22;
  tx += (rng() - .5) * noise; ty += (rng() - .5) * noise;
  tx = Math.max(70, Math.min(620, tx));
  ty = Math.max(60, Math.min(660, ty));
  // stay inside terrain channel (at ship and ahead)
  for (const ax of [p.x, p.x + 200]) {
    const c2 = G.channelAt(ax);
    const lo = 360 + c2.c - c2.h + 64, hi = 360 + c2.c + c2.h - 64;
    if (hi > lo) ty = Math.max(lo, Math.min(hi, ty));
  }
  G.setMouse(tx, ty);
}

function partnerActions(G, skill, rng) {
  if (skill <= 0) return;
  const slot = G.getPowerSlot();
  if (slot) {
    const lv = G.powerLv;
    let want = false;
    if (slot === 'shield') want = true;
    else if (slot === 'option') want = lv.option < 6 || rng() < .45;
    else if (slot === 'spread' || slot === 'laser') want = lv[slot] < 3 && rng() < .55;
    else if (slot === 'missile') want = lv.missile < 2 && rng() < .7;
    else if (slot === 'charge') want = lv.charge < 2 && rng() < .4;
    if (want && rng() < (skill === 2 ? .95 : .85)) G.activatePower();
  }
  if (G.bombs > 0 && !G.player.dead) {
    let near = 0;
    for (const b of G.ebullets) if (Math.hypot(b.x - G.player.x, b.y - G.player.y) < 180) near++;
    if (near > (skill === 2 ? 10 : 14)) G.useBomb(false);
  }
}

function createEpisode(env, cfg) {
  const { G } = env;
  env.setSeed(cfg.seed);
  env.resetTimers();
  const rng = mulberry(cfg.seed ^ 0x9e3779b9);
  G.setTeam(true); G.setMode('story'); G.setDiff(1);
  G.startGame();
  G.setStage(cfg.stage);
  G.startStage();
  grantLoadouts(G, cfg.stage, cfg.realistic);
  if (cfg.pLives !== undefined) G.setLives(cfg.pLives);
  if (cfg.kind === 'boss') {
    G.setStageT(G.stageLen());
    env.G.update(0.001);
    G.setBossPhase();
    G.spawnBoss();
  } else {
    G.setStageT((cfg.frac || .25) * G.stageLen());
  }
  const dt = cfg.dt || 1 / 20, dur = cfg.dur;
  let fitness = 0, t = 0, cleared = false, bossKilled = false, done = false;
  const startStage = G.stageIdx; let bossCounted = false;
  let prev = snap(G);
  let actTimer = 0;
  let hitIdx = G.hitLog.length;
  let capMissed = 0, capTimer = 2, bombEff = 0;
  const capTrack = new Map();
  function step() {
    if (done) return { reward: 0, done: true, truncated: false };
    partnerControl(G, cfg.skill, t, rng);
    actTimer -= dt;
    if (actTimer <= 0) { actTimer = .5; partnerActions(G, cfg.skill, rng); }
    const near = countNear(G);
    for (const c of G.capsules) capTrack.set(c, { x: c.x, y: c.y });
    if (cfg.capsuleBoost) { capTimer -= dt;
      if (capTimer <= 0) { capTimer = 3.5;
        const v = G.stageIdx !== undefined && G.player && Math.abs(G.player.x) >= 0 && G.capsules !== undefined;
        const vert = G.boss === null && false;
        const ch = G.channelAt(900);
        G.capsules.push({ x: 900 + rng() * 260, y: 360 + ch.c + (rng() * 2 - 1) * Math.max(40, ch.h - 60), t: 0 }); } }
    env.advanceTimers(dt);
    G.update(dt);
    G.clearParticles();
    t += dt;
    const cur = snap(G);
    let reward = rewardStep(G, prev, cur, dt, near);
    for (; hitIdx < G.hitLog.length; hitIdx++) {
      const h = G.hitLog[hitIdx];
      if (h.who === 'ai' && String(h.contact).startsWith('terrain')) reward -= 70;
    }
    { const alive = new Set(G.capsules);
      for (const [c, pos] of capTrack) {
        if (alive.has(c)) continue;
        capTrack.delete(c);
        const nearShip = Math.hypot(pos.x - G.player.x, pos.y - G.player.y) < 100 ||
          (G.ai && Math.hypot(pos.x - G.ai.x, pos.y - G.ai.y) < 100);
        const atEdge = pos.x < 80 || pos.x > 1200 || pos.y < 80 || pos.y > 640;
        if (!nearShip && atEdge) { capMissed++; reward -= 3.5; }
      } }
    if (cur.aiBombs > prev.aiBombs && (near.p + near.a >= 8 || (G.boss && near.p >= 5))) bombEff++;
    prev = cur;
    let truncated = false;
    if (G.state === 'clear' || G.state === 'ending' || G.stageIdx > startStage) {
      cleared = true; reward += 220; done = true;
    } else if (G.boss && G.boss.mode === 'dying' && !bossCounted) {
      bossCounted = true; bossKilled = true; reward += 130;
      if (cfg.kind === 'boss') done = true;
    }
    if (!done && G.state === 'over') { reward -= 220; done = true; }
    if (!done && G.ai && G.ai.dead && G.ai.lives < 0) { reward -= 30; done = true; }
    if (!done && t >= dur) { done = true; truncated = true; }
    fitness += reward;
    return { reward, done, truncated };
  }
  function stats() {
    return {
      fitness, t, cleared: cleared ? 1 : 0, bossKilled: bossKilled ? 1 : 0,
      aiKills: G.aiKills, aiDmg: Math.round(G.aiDmg), aiHits: G.aiHits,
      aiDeaths: G.aiDeaths, aiSteals: G.aiSteals, aiCaps: G.aiCaps, aiBombsUsed: G.aiBombsUsed,
      aiActs: G.aiActs, capMissed, bombEff,
      terrainHits: G.hitLog.filter(h => h.who === 'ai' && String(h.contact).startsWith('terrain')).length,
      playerLivesLeft: G.lives + 1, aiLivesLeft: G.ai ? G.ai.lives + 1 : 0,
      bossHpFrac: G.boss ? Math.max(0, G.boss.hp / G.boss.maxhp) : 0,
      score: G.score,
    };
  }
  return { step, stats, get done() { return done; }, get t() { return t; } };
}

function runEpisode(env, cfg) {
  const ep = createEpisode(env, cfg);
  let r;
  do { r = ep.step(); } while (!r.done);
  return ep.stats();
}

function snap(G) {
  return {
    score: G.score, aiKills: G.aiKills, aiDmg: G.aiDmg, aiHits: G.aiHits,
    aiDeaths: G.aiDeaths, aiSteals: G.aiSteals, aiCaps: G.aiCaps, aiBombsUsed: G.aiBombsUsed,
    aiActs: G.aiActs, aiBombs: G.aiBombsUsed,
    pShield: G.powerLv.shield, pLives: G.lives,
    aShield: G.ai ? G.ai.lv.shield : 0, aLives: G.ai ? G.ai.lives : -1,
    pPower: G.powerLv.spread * 2 + G.powerLv.laser * 3 + G.powerLv.missile * 2 + G.powerLv.wave +
      G.powerLv.pierce + G.powerLv.charge * 2 + G.powerLv.option * 2,
    aPower: G.ai ? G.ai.lv.spread * 2 + G.ai.lv.laser * 3 + G.ai.lv.missile * 2 + G.ai.lv.wave +
      G.ai.lv.pierce + G.ai.lv.charge * 2 + G.ai.lv.option * 3 + G.ai.lv.shield * 3 : 0,
    bossHp: G.boss ? G.boss.hp : 0,
  };
}
function countNear(G) {
  let p = 0, a = 0;
  for (const b of G.ebullets) {
    if (!G.player.dead && Math.hypot(b.x - G.player.x, b.y - G.player.y) < 210) p++;
    if (G.ai && !G.ai.dead && Math.hypot(b.x - G.ai.x, b.y - G.ai.y) < 210) a++;
  }
  return { p, a };
}
function rewardStep(G, prev, cur, dt, near) {
  let r = 0;
  const ai = G.ai, p = G.player;
  if (ai && !ai.dead) r += dt * 0.7;
  if (p && !p.dead) r += dt * 1.0;
  const bombStep = cur.aiBombs > prev.aiBombs;
  if (!bombStep) {
    r += (cur.score - prev.score) / 7000;
    r += (cur.aiKills - prev.aiKills) * 1.3;
    r += (cur.aiDmg - prev.aiDmg) / 900;
    if (prev.bossHp > 0 && cur.bossHp > 0) r += Math.max(0, prev.bossHp - cur.bossHp) / 1400;
  }
  r -= (cur.aiHits - prev.aiHits) * 12;
  r -= (cur.aiDeaths - prev.aiDeaths) * 85;
  const pShieldHit = Math.max(0, prev.pShield - cur.pShield);
  r -= pShieldHit * 15;
  r += Math.max(0, cur.pShield - prev.pShield) * 5;
  const pDeaths = Math.max(0, prev.pLives - cur.pLives);
  r -= pDeaths * 95;
  const rescues = Math.max(0, (prev.aLives - cur.aLives) - (cur.aiDeaths - prev.aiDeaths));
  r -= rescues * 75;
  /* no steal penalty: wingman may take capsules freely */
  r += (cur.aiCaps - prev.aiCaps) * 10;
  r += (cur.aiActs - prev.aiActs) * 12;
  r += Math.max(0, cur.pPower - prev.pPower) * 7;
  r += Math.max(0, cur.aPower - prev.aPower) * 10;
  if (cur.aiBombs > prev.aiBombs) {
    if (near.p > 12) r += 30; else if (near.p > 8) r += 16;
    else if (near.p > 5) r += 4 + (G.boss ? 6 : 0);
    else if (near.a > 12) r += 10; else if (near.a > 8) r += 0;
    else r -= 45;
  }
  /* capsule approach shaping: head for the nearest capsule when the
     partner is not closer to it (or cannot take it) */
  if (ai && !ai.dead && G.capsules.length) {
    let bd = 1e12, bc = null;
    for (const c of G.capsules) { const d = Math.hypot(c.x - ai.x, c.y - ai.y); if (d < bd) { bd = d; bc = c; } }
    if (bc) {
      const dPl = p && !p.dead ? Math.hypot(bc.x - p.x, bc.y - p.y) : 1e9;
      r += dt * 1.8 * Math.max(0, 1 - bd / 750);
    }
  }
  /* terrain proximity: keep clearance from the channel walls */
  if (ai && !ai.dead) {
    const ch = G.channelAt(ai.x);
    const clear = Math.min(ai.y - (360 + ch.c - ch.h), (360 + ch.c + ch.h) - ai.y);
    if (clear < 85) r -= dt * 7 * (1 - Math.max(0, clear) / 85);
  }
  if (ai && !ai.dead && p && !p.dead) {
    const d = Math.hypot(ai.x - p.x, ai.y - p.y);
    if (d < 95) r -= dt * 9; else if (d < 150) r -= dt * 2;
    if (d > 430) r -= dt * Math.min(2.2, (d - 430) / 200);
  }
  if (ai && !ai.dead) {
    let target = null;
    if (G.boss && G.boss.mode !== 'dying' && G.boss.mode !== 'enter') target = G.bossCore();
    else {
      let bd = 1e12;
      for (const e of G.enemies) {
        if (!e.active || e.dead || e.x < ai.x + 30) continue;
        const d = Math.hypot(e.x - ai.x, e.y - ai.y);
        if (d < bd) { bd = d; target = e; }
      }
    }
    if (target) {
      const dy = Math.abs(ai.y - target.y);
      r -= dt * (dy / 360) * 0.7;
      if (dy < 62) r += dt * 0.5;
    }
  }
  return r;
}

function mulberry(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function epsVector(seed, n) {
  const rng = mulberry(seed);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 2) {
    const u = Math.max(1e-9, rng()), v = rng();
    const r = Math.sqrt(-2 * Math.log(u)), th = 2 * Math.PI * v;
    out[i] = r * Math.cos(th);
    if (i + 1 < n) out[i + 1] = r * Math.sin(th);
  }
  return out;
}

module.exports = { loadGame, runEpisode, createEpisode, grantLoadouts, partnerControl, partnerActions, mulberry, epsVector };
