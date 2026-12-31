'use strict';
/* Full-run evaluation: story mode from stage 1 with simulated partner.
   Usage: node eval.js [skill] [seeds] [weightsFile] [seedBase] */
const fs = require('fs');
const { loadGame, partnerControl, partnerActions, mulberry } = require('./env');
const skill = parseInt(process.argv[2] || '1');
const nSeeds = parseInt(process.argv[3] || '5');
const wFile = process.argv[4] || 'checkpoint2.json';
const seedBase = parseInt(process.argv[5] || '424200');
const ck = JSON.parse(fs.readFileSync(wFile, 'utf8'));
const weights = ck.weights || ck;
const env = loadGame(); const G = env.G;
G.setWeights(weights);
function fullRun(seed) {
  env.setSeed(seed); env.resetTimers();
  const rng = mulberry(seed ^ 0x51ab);
  G.setTeam(true); G.setMode('story'); G.setDiff(1);
  G.startGame();
  const dt = 1 / 24; let t = 0, actTimer = 0;
  const maxT = 60 * 45;
  let minAiX=1e9,maxAiX=-1e9,minAiY=1e9,maxAiY=-1e9;
  let capMissed=0,bombEff=0,prevBombs=0;const capTrack=new Map();let aiXSum=0,aiSamples=0,rearSamples=0;
  const metrics=()=>({avgAiXFrac:aiSamples?+(aiXSum/aiSamples/1280).toFixed(3):null,
    rearTimeFrac:aiSamples?+(rearSamples/aiSamples).toFixed(3):null,terrainHits:G.hitLog.filter(h=>h.who==='ai'&&String(h.contact).startsWith('terrain')).length,
    capMissed,bombEff,bombEffRate:G.aiBombsUsed?+(bombEff/G.aiBombsUsed).toFixed(2):null});
  while (t < maxT) {
    for(const c of G.capsules)capTrack.set(c,{x:c.x,y:c.y});
    let nearP=0,nearA=0;
    for(const b of G.ebullets){
      if(!G.player.dead&&Math.hypot(b.x-G.player.x,b.y-G.player.y)<210)nearP++;
      if(G.ai&&!G.ai.dead&&Math.hypot(b.x-G.ai.x,b.y-G.ai.y)<210)nearA++;}
    partnerControl(G, skill, t, rng);
    actTimer -= dt;
    if (actTimer <= 0) { actTimer = .5; partnerActions(G, skill, rng); }
    env.advanceTimers(dt);
    G.update(dt);
    G.clearParticles();
    t += dt;
    if(G.aiBombsUsed>prevBombs){if(nearP+nearA>=8||(G.boss&&nearP>=5))bombEff++;prevBombs=G.aiBombsUsed;}
    {const alive=new Set(G.capsules);
     for(const [c,pos] of capTrack){if(alive.has(c))continue;capTrack.delete(c);
       const nearShip=Math.hypot(pos.x-G.player.x,pos.y-G.player.y)<100||(G.ai&&Math.hypot(pos.x-G.ai.x,pos.y-G.ai.y)<100);
       if(!nearShip&&(pos.x<80||pos.x>1200||pos.y<80||pos.y>640))capMissed++;}}
    if (G.ai && !G.ai.dead) {
      aiXSum+=G.ai.x;aiSamples++;if(G.vert?G.ai.y>576:G.ai.x<256)rearSamples++;
      minAiX=Math.min(minAiX,G.ai.x);maxAiX=Math.max(maxAiX,G.ai.x);
      minAiY=Math.min(minAiY,G.ai.y);maxAiY=Math.max(maxAiY,G.ai.y);
    }
    if (G.state === 'ending' || (G.state === 'clear' && G.stageIdx >= 9)) {
      return { seed, result: 'CLEAR', stage: 10, t: Math.round(t), aiKills: G.aiKills,
        aiDmg: Math.round(G.aiDmg), aiDeaths: G.aiDeaths, aiHits: G.aiHits,
        aiSteals: G.aiSteals, aiCaps: G.aiCaps, aiActs: G.aiActs, aiBombs: G.aiBombsUsed,
        aiWeapon: G.ai ? G.ai.weapon : null, playerLives: G.lives + 1,
        aiLives: G.ai ? G.ai.lives + 1 : 0, score: G.score,
        aiBounds:[Math.round(minAiX),Math.round(maxAiX),Math.round(minAiY),Math.round(maxAiY)],...metrics() };
    }
    if (G.state === 'over') {
      return { seed, result: 'GAMEOVER', stage: G.stageIdx + 1, t: Math.round(t),
        aiKills: G.aiKills, aiDmg: Math.round(G.aiDmg), aiDeaths: G.aiDeaths,
        aiHits: G.aiHits, aiSteals: G.aiSteals, aiCaps: G.aiCaps, aiActs: G.aiActs, aiBombs: G.aiBombsUsed,
        aiWeapon: G.ai ? G.ai.weapon : null,
        playerLives: G.lives + 1, aiLives: G.ai ? G.ai.lives + 1 : 0, score: G.score,
        bossHpFrac: G.boss ? +(G.boss.hp / G.boss.maxhp).toFixed(3) : null, phase: G.phase,
        aiBounds:[Math.round(minAiX),Math.round(maxAiX),Math.round(minAiY),Math.round(maxAiY)],...metrics() };
    }
  }
  return { seed, result: 'TIMEOUT', stage: G.stageIdx + 1, t: Math.round(t) };
}
const results=[];
for (let i = 0; i < nSeeds; i++) {
  const t0 = Date.now();
  const r = fullRun(seedBase + i * 131);
  results.push(r);
  console.log(JSON.stringify(r), 'wallMs', Date.now() - t0);
}
const clears=results.filter(r=>r.result==='CLEAR').length;
const avgStage=results.reduce((a,r)=>a+r.stage,0)/results.length;
console.log(`SUMMARY skill=${skill} runs=${nSeeds} clears=${clears} clearRate=${(clears/nSeeds*100).toFixed(0)}% avgStage=${avgStage.toFixed(2)} avgAiKills=${(results.reduce((a,r)=>a+(r.aiKills||0),0)/nSeeds).toFixed(0)} avgAiDmg=${(results.reduce((a,r)=>a+(r.aiDmg||0),0)/nSeeds).toFixed(0)}`);
