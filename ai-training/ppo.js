'use strict';
/* PPO fine-tuning of the AI wingman policy in the real headless game.
   Policy MLP 160->72->48->6 (tanh mean, Gaussian exploration), separate
   value MLP. Rollouts from 4 workers; manual backprop update.
   Usage: node ppo.js [iters] [resume] */
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const { loadGame, runEpisode, mulberry } = require('./env');
const { MLP, initWeights } = require('./net');

const OBS = 168, ACT = 6;
const ITERS = parseInt(process.argv[2] || '60');
const resume = process.argv[3] === 'resume';
const CK = path.join(__dirname, 'ppo-checkpoint.json');
const BEST = path.join(__dirname, 'ppo-best.json');
const GAMMA = 0.997, LAMBDA = 0.95, CLIP = 0.2, EPOCHS = 4, MB = 1024;
const LR = parseFloat(process.env.LR || '0.0003');
const ENT = 0.002, VF = 0.5;
const STEPS_PER_WORKER = parseInt(process.env.STEPS || '4096');

let policy, value, logStd, startIter = 0, totalSteps = 0, bestEval = -1e18;
if (resume && fs.existsSync(CK)) {
  const ck = JSON.parse(fs.readFileSync(CK, 'utf8'));
  policy = new MLP([OBS, 72, 48, ACT], ck.policy);
  value = new MLP([OBS, 64, 48, 1], ck.value);
  logStd = Float32Array.from(ck.logStd);
  startIter = ck.iter; totalSteps = ck.totalSteps || 0; bestEval = ck.bestEval ?? -1e18;
  console.log('resumed PPO iter', startIter, 'totalSteps', totalSteps);
} else {
  const initFile = process.env.INIT || 'warmstart3.json';
  const ck = JSON.parse(fs.readFileSync(path.join(__dirname, initFile), 'utf8'));
  policy = new MLP([OBS, 72, 48, ACT], ck.weights);
  value = new MLP([OBS, 64, 48, 1], initWeights([OBS, 64, 48, 1], mulberry(999)));
  logStd = Float32Array.from([.28, .28, .35, .4, .35, .4].map(Math.log));
  console.log('PPO init policy from', initFile, 'gen', ck.gen);
}
const workers = [];
for (let i = 0; i < 4; i++) workers.push(new Worker(path.join(__dirname, 'ppo-worker.js')));
let msgId = 0; const pending = new Map();
workers.forEach(w => w.on('message', m => {
  const p = pending.get(m.id); if (!p) return; pending.delete(m.id);
  if (m.error) p.reject(new Error(m.error)); else p.resolve(m);
}));
function rollout(seed) {
  const id = ++msgId;
  const w = workers[(id - 1) % 4];
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, policyWeights: Array.from(policy.w), logStd: Array.from(logStd),
      stepsTarget: STEPS_PER_WORKER, seed });
  });
}
const evalEnv = loadGame();
const EVAL_CONFIGS = [
  { kind: 'wave', stage: 6, seed: 777001, dur: 12, skill: 1, frac: .45, pLives: 2, realistic: true, dt: 1/20 },
  { kind: 'boss', stage: 4, seed: 777002, dur: 40, skill: 1, pLives: 2, realistic: true, dt: 1/20 },
  { kind: 'boss', stage: 9, seed: 777003, dur: 40, skill: 1, pLives: 2, realistic: true, dt: 1/20 },
  { kind: 'tail', stage: 5, seed: 777004, dur: 105, skill: 1, frac: .5, pLives: 3, realistic: true, dt: 1/20 },
  { kind: 'tail', stage: 2, seed: 777005, dur: 105, skill: 1, frac: .5, pLives: 3, realistic: true, dt: 1/20 },
  { kind: 'wave', stage: 6, seed: 777006, dur: 30, skill: 1, frac: .3, pLives: 2, realistic: true, dt: 1/20, capsuleBoost: true },
  { kind: 'wave', stage: 4, seed: 777007, dur: 30, skill: 1, frac: .35, pLives: 2, realistic: true, dt: 1/20, capsuleBoost: true },
];
function evalPolicy() {
  evalEnv.G.setAiPolicy(null);
  evalEnv.G.setWeights(Array.from(policy.w));
  let f = 0; const stats = [];
  for (const c of EVAL_CONFIGS) { const r = runEpisode(evalEnv, c); f += r.fitness; stats.push(r); }
  return { f, stats };
}
// Adam state
function adamState(n) { return { m: new Float32Array(n), v: new Float32Array(n), t: 0 }; }
const adamP = adamState(policy.n), adamV = adamState(value.n), adamS = adamState(ACT);
function adamStep(param, grad, st, lr) {
  st.t++;
  const b1 = .9, b2 = .999;
  for (let i = 0; i < param.length; i++) {
    st.m[i] = b1 * st.m[i] + (1 - b1) * grad[i];
    st.v[i] = b2 * st.v[i] + (1 - b2) * grad[i] * grad[i];
    const mh = st.m[i] / (1 - Math.pow(b1, st.t));
    const vh = st.v[i] / (1 - Math.pow(b2, st.t));
    param[i] -= lr * mh / (Math.sqrt(vh) + 1e-8);
  }
}
function clipGrad(grad, maxNorm) {
  let norm = 0;
  for (let i = 0; i < grad.length; i++) norm += grad[i] * grad[i];
  norm = Math.sqrt(norm);
  if (norm > maxNorm) { const s = maxNorm / norm; for (let i = 0; i < grad.length; i++) grad[i] *= s; }
  return norm;
}

(async () => {
  const rng = mulberry(20261231 + startIter * 7919);
  for (let iter = startIter; iter < startIter + ITERS; iter++) {
    const t0 = Date.now();
    const seeds = [0, 1, 2, 3].map(i => (rng() * 1e9) | 0);
    const rolls = await Promise.all(seeds.map(rollout));
    // merge
    let n = 0; for (const r of rolls) n += r.n;
    const obs = new Float32Array(n * OBS), act = new Float32Array(n * ACT);
    const logpOld = new Float32Array(n), rew = new Float32Array(n);
    const done = new Uint8Array(n);
    let off = 0; const epStats = [];
    for (const r of rolls) {
      obs.set(r.obs, off * OBS); act.set(r.act, off * ACT);
      logpOld.set(r.logp, off); rew.set(r.rew, off); done.set(r.done, off);
      epStats.push(...r.epStats);
      totalSteps += r.gameSteps;
      off += r.n;
    }
    // values + GAE (per merged stream; done flags mark episode ends.
    // Worker boundaries also end episodes, done flags cover them.)
    const vals = new Float32Array(n);
    const tmpObs = new Float32Array(OBS);
    for (let i = 0; i < n; i++) {
      tmpObs.set(obs.subarray(i * OBS, (i + 1) * OBS));
      vals[i] = value.forward(tmpObs)[0];
    }
    const adv = new Float32Array(n), ret = new Float32Array(n);
    let gae = 0;
    for (let i = n - 1; i >= 0; i--) {
      const nextVal = i + 1 < n ? vals[i + 1] : 0;
      const notDone = done[i] === 0 ? 1 : 0;
      const boot = done[i] === 2 ? vals[i] : 0; // truncated: bootstrap approx
      const delta = rew[i] + GAMMA * (notDone ? nextVal : boot) - vals[i];
      gae = delta + GAMMA * LAMBDA * notDone * gae;
      adv[i] = gae;
      ret[i] = adv[i] + vals[i];
    }
    let advMean = 0; for (let i = 0; i < n; i++) advMean += adv[i];
    advMean /= n;
    let advVar = 0; for (let i = 0; i < n; i++) advVar += (adv[i] - advMean) ** 2;
    const advStd = Math.sqrt(advVar / n) + 1e-8;
    for (let i = 0; i < n; i++) adv[i] = (adv[i] - advMean) / advStd;

    const idx = new Int32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    let polLossSum = 0, valLossSum = 0, entSum = 0, klSum = 0, clipCount = 0, mbCount = 0;
    for (let epoch = 0; epoch < EPOCHS; epoch++) {
      // shuffle
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const t = idx[i]; idx[i] = idx[j]; idx[j] = t;
      }
      for (let mb0 = 0; mb0 < n; mb0 += MB) {
        const mbN = Math.min(MB, n - mb0);
        const gP = new Float32Array(policy.n);
        const gV = new Float32Array(value.n);
        const gS = new Float32Array(ACT);
        const std = Array.from(logStd).map(Math.exp);
        for (let k = 0; k < mbN; k++) {
          const i = idx[mb0 + k];
          tmpObs.set(obs.subarray(i * OBS, (i + 1) * OBS));
          const out = policy.forward(tmpObs);
          let logp = 0;
          const means = new Float32Array(ACT);
          for (let j = 0; j < ACT; j++) {
            means[j] = Math.tanh(out[j]);
            const z = (act[i * ACT + j] - means[j]) / std[j];
            logp += -0.5 * z * z - logStd[j] - 0.9189385332046727;
          }
          const ratio = Math.exp(logp - logpOld[i]);
          const a = adv[i];
          const clipped = Math.max(1 - CLIP, Math.min(1 + CLIP, ratio));
          const useClip = (a > 0 && ratio > 1 + CLIP) || (a < 0 && ratio < 1 - CLIP);
          polLossSum += -Math.min(ratio * a, clipped * a);
          klSum += logpOld[i] - logp;
          if (useClip) clipCount++;
          // dL/dlogp
          const dLogp = useClip ? 0 : -ratio * a / mbN;
          const dOut = new Float32Array(ACT);
          for (let j = 0; j < ACT; j++) {
            const z = (act[i * ACT + j] - means[j]) / std[j];
            const dMean = dLogp * z / std[j];
            dOut[j] = dMean * (1 - means[j] * means[j]);
            // dL/dlogStd: from logp term + entropy bonus
            gS[j] += dLogp * (z * z - 1) - ENT / mbN;
            entSum += logStd[j] + 1.4189385332046727;
          }
          policy.backward(dOut, gP);
          // value
          const v = value.forward(tmpObs)[0];
          const dv = VF * 2 * (v - ret[i]) / mbN;
          valLossSum += (v - ret[i]) ** 2;
          value.backward(Float32Array.from([dv]), gV);
        }
        clipGrad(gP, 1.0); clipGrad(gV, 1.0);
        adamStep(policy.w, gP, adamP, LR);
        adamStep(value.w, gV, adamV, LR);
        adamStep(logStd, gS, adamS, LR * 0.5);
        for (let j = 0; j < ACT; j++) logStd[j] = Math.max(-2.2, Math.min(-0.35, logStd[j]));
        mbCount++;
      }
    }
    const samples = mbCount * MB;
    const epRet = epStats.reduce((a, s) => a + s.fitness, 0) / Math.max(1, epStats.length);
    const agg = k => epStats.reduce((a, s) => a + (s[k] || 0), 0) / Math.max(1, epStats.length);
    console.log(`iter ${iter} steps=${totalSteps} eps=${epStats.length} epRet=${epRet.toFixed(0)} ` +
      `kills=${agg('aiKills').toFixed(0)} dmg=${agg('aiDmg').toFixed(0)} deaths=${agg('aiDeaths').toFixed(2)} ` +
      `bombs=${agg('aiBombsUsed').toFixed(2)} caps=${agg('aiCaps').toFixed(2)} clears=${agg('cleared').toFixed(2)} ` +
      `pLives=${agg('playerLivesLeft').toFixed(2)} polL=${(polLossSum / samples).toFixed(3)} ` +
      `valL=${(valLossSum / samples).toFixed(2)} ent=${(entSum / samples).toFixed(2)} ` +
      `kl=${(klSum / samples).toFixed(4)} clip=${(clipCount / samples * 100).toFixed(1)}% ` +
      `std=${Array.from(logStd).map(x => Math.exp(x).toFixed(2)).join(',')} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    if (iter % 10 === 9 || iter === startIter + ITERS - 1) {
      const ev = evalPolicy();
      console.log(`  eval fitness=${ev.f.toFixed(0)} ` +
        ev.stats.map(s => `[k${s.aiKills} dmg${s.aiDmg} d${s.aiDeaths} pLives${s.playerLivesLeft} bossHp${s.bossHpFrac.toFixed(2)}${s.cleared ? ' CLEAR' : ''} bombs${s.aiBombsUsed} caps${s.aiCaps}]`).join(' '));
      if (ev.f > bestEval) {
        bestEval = ev.f;
        fs.writeFileSync(BEST, JSON.stringify({ iter: iter + 1, weights: Array.from(policy.w), evalFit: ev.f, totalSteps }));
        console.log('  new best eval, saved ppo-best.json');
      }
    }
    fs.writeFileSync(CK, JSON.stringify({
      iter: iter + 1, policy: Array.from(policy.w), value: Array.from(value.w),
      logStd: Array.from(logStd), totalSteps, bestEval,
    }));
  }
  console.log('PPO DONE iters=', startIter + ITERS, 'totalSteps=', totalSteps);
  workers.forEach(w => w.terminate());
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
