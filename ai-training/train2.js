'use strict';
/* Phase 2 ES training from warmstart. Alternating curriculum generations:
   even phase gens: stage-tail -> boss -> clear (long horizon)
   odd  phase gens: wave segment + boss segment
   Usage: node train2.js [gens] [resume] */
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const { mulberry, epsVector } = require('./env');

const PAIRS = parseInt(process.env.PAIRS || '12'), GENS = parseInt(process.argv[2] || '30');
const WORKERS = 4;
const resume = process.argv[3] === 'resume';
const CK = path.join(__dirname, process.env.CK || 'checkpoint3.json');

let center, startGen = 67, history = [];
if (resume && fs.existsSync(CK)) {
  const ck = JSON.parse(fs.readFileSync(CK, 'utf8'));
  center = Float32Array.from(ck.weights); startGen = ck.gen; history = ck.history || [];
  console.log('resumed phase2 at gen', startGen, 'params', center.length);
} else {
  const ck = JSON.parse(fs.readFileSync(path.join(__dirname, process.env.WARM || 'warmstart3.json'), 'utf8'));
  center = Float32Array.from(ck.weights);
  console.log('warmstart from gen67, params', center.length);
}
const N = center.length;
const workers = [];
for (let i = 0; i < WORKERS; i++) workers.push(new Worker(path.join(__dirname, 'worker.js')));
let msgId = 0; const pending = new Map();
workers.forEach(w => w.on('message', m => {
  const p = pending.get(m.id); if (!p) return; pending.delete(m.id);
  if (m.error) p.reject(new Error(m.error)); else p.resolve(m);
}));
let rr = 0;
function evaluate(seed, sign, sigma, configs) {
  const id = ++msgId; const w = workers[rr++ % WORKERS];
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, center: Array.from(center), seed, sign, sigma, configs });
  });
}
function genConfigs(gen, rng) {
  const phase = gen - 67;
  const pickStage = max => Math.min(max, Math.floor(Math.pow(rng(), .78) * (max + 1)));
  const pickSkill = () => { const r = rng(); return r < .8 ? 1 : r < .88 ? 0 : 2; };
  const pickDt = () => [1/16, 1/20, 1/20, 1/24][Math.floor(rng() * 4)];
  if (phase % 2 === 0) {
    return [{ kind: 'tail', stage: pickStage(8), seed: (rng() * 1e9) | 0, dur: 105,
      skill: pickSkill(), frac: .42 + rng() * .16, pLives: 3,
      realistic: true, dt: pickDt() }];
  }
  return [
    { kind: 'wave', stage: pickStage(9), seed: (rng() * 1e9) | 0, dur: 12,
      skill: pickSkill(), frac: .15 + rng() * .65, pLives: 2,
      realistic: rng() < .65, dt: pickDt() },
    { kind: 'boss', stage: pickStage(9), seed: (rng() * 1e9) | 0, dur: 40,
      skill: pickSkill(), pLives: 2, realistic: rng() < .65, dt: pickDt() },
  ];
}
const EVAL_CONFIGS = [
  { kind: 'wave', stage: 6, seed: 777001, dur: 14, skill: 1, frac: .45, pLives: 2, realistic: true, dt: 1/20 },
  { kind: 'boss', stage: 4, seed: 777002, dur: 40, skill: 1, pLives: 2, realistic: true, dt: 1/20 },
  { kind: 'boss', stage: 9, seed: 777003, dur: 40, skill: 1, pLives: 2, realistic: true, dt: 1/20 },
  { kind: 'tail', stage: 5, seed: 777004, dur: 105, skill: 1, frac: .55, pLives: 3, realistic: true, dt: 1/20 },
];
(async () => {
  const mAdam = new Float32Array(N), vAdam = new Float32Array(N);
  let adamT = 0;
  const rng = mulberry(135792468 + startGen * 104729);
  for (let gen = startGen; gen < startGen + GENS; gen++) {
    const t0 = Date.now();
    const phase = gen - 67;
    const sigma = parseFloat(process.env.SIGMA || .018);
    const lr = parseFloat(process.env.LR || .014);
    const configs = genConfigs(gen, rng);
    const seeds = [], jobs = [];
    for (let i = 0; i < PAIRS; i++) {
      const seed = (rng() * 1e9) | 0; seeds.push(seed);
      jobs.push(evaluate(seed, +1, sigma, configs));
      jobs.push(evaluate(seed, -1, sigma, configs));
    }
    const results = await Promise.all(jobs);
    const fits = results.map(r => r.fitness);
    const order = fits.map((f, i) => [f, i]).sort((a, b) => a[0] - b[0]);
    const shaped = new Float32Array(fits.length);
    order.forEach(([, idx], rank) => { shaped[idx] = rank / (fits.length - 1) - .5; });
    const grad = new Float32Array(N);
    for (let i = 0; i < PAIRS; i++) {
      const eps = epsVector(seeds[i], N);
      const coeff = (shaped[2 * i] - shaped[2 * i + 1]) / (2 * PAIRS * sigma);
      if (coeff !== 0) for (let j = 0; j < N; j++) grad[j] += coeff * eps[j];
    }
    adamT++;
    const b1 = .9, b2 = .999;
    for (let j = 0; j < N; j++) {
      mAdam[j] = b1 * mAdam[j] + (1 - b1) * grad[j];
      vAdam[j] = b2 * vAdam[j] + (1 - b2) * grad[j] * grad[j];
      const mh = mAdam[j] / (1 - Math.pow(b1, adamT));
      const vh = vAdam[j] / (1 - Math.pow(b2, adamT));
      center[j] += lr * mh / (Math.sqrt(vh) + 1e-8);
    }
    const mean = fits.reduce((a, b) => a + b, 0) / fits.length;
    const best = Math.max(...fits);
    const agg = k => results.reduce((a, r) => a + r.stats.reduce((x, s) => x + (s[k] || 0), 0), 0) / results.length;
    let evalFit = null;
    if (phase % 10 === 9 || gen === startGen + GENS - 1) {
      const ev = await evaluate(null, 0, 0, EVAL_CONFIGS);
      evalFit = ev.fitness;
      console.log(`  eval center fitness=${evalFit.toFixed(1)} ` +
        ev.stats.map(s => `[k${s.aiKills} dmg${s.aiDmg} hit${s.aiHits} d${s.aiDeaths} pLives${s.playerLivesLeft} bossHp${s.bossHpFrac.toFixed(2)}${s.cleared ? ' CLEAR' : ''} bombs${s.aiBombsUsed} caps${s.aiCaps}]`).join(' '));
    }
    history.push({ gen, mean, best, evalFit, sigma, lr,
      aiKills: agg('aiKills'), aiDmg: agg('aiDmg'), aiHits: agg('aiHits'),
      aiDeaths: agg('aiDeaths'), aiSteals: agg('aiSteals'),
      cleared: agg('cleared'), pLives: agg('playerLivesLeft') });
    console.log(`gen ${gen} mean=${mean.toFixed(1)} best=${best.toFixed(1)} ` +
      `kills=${agg('aiKills').toFixed(1)} dmg=${agg('aiDmg').toFixed(0)} hits=${agg('aiHits').toFixed(1)} ` +
      `deaths=${agg('aiDeaths').toFixed(2)} steals=${agg('aiSteals').toFixed(2)} bombs=${agg('aiBombsUsed').toFixed(2)} ` +
      `caps=${agg('aiCaps').toFixed(2)} clears=${agg('cleared').toFixed(2)} pLives=${agg('playerLivesLeft').toFixed(2)} ` +
      `cfg=[${configs.map(c => c.kind + c.stage + '/s' + c.skill).join(',')}] ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    fs.writeFileSync(CK, JSON.stringify({ gen: gen + 1, weights: Array.from(center), history }));
  }
  console.log('PHASE2 DONE gens=', startGen + GENS);
  workers.forEach(w => w.terminate());
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
