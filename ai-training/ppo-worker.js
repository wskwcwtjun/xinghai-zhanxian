'use strict';
const { parentPort } = require('worker_threads');
const { loadGame, createEpisode, mulberry } = require('./env');
const { MLP } = require('./net');
const env = loadGame();
const OBS = 168, ACT = 6, REPEAT = 2;

function genConfig(rng, i) {
  const TERRAIN_STAGES = [1, 4, 5, 6, 8]; // stages 2/5/6/7/9: narrow terrain
  const pickStage = max => {
    if (rng() < .45) { const s = TERRAIN_STAGES[(rng() * TERRAIN_STAGES.length) | 0]; return Math.min(max, s); }
    return Math.min(max, Math.floor(Math.pow(rng(), .65) * (max + 1)));
  };
  const pickSkill = () => { const r = rng(); return r < .8 ? 1 : r < .88 ? 0 : 2; };
  const kind = ['tail', 'boss', 'wave', 'boss'][i % 4];
  if (kind === 'tail') return { kind, stage: pickStage(8), seed: (rng() * 1e9) | 0, dur: 105,
    skill: pickSkill(), frac: .42 + rng() * .16, pLives: 3, realistic: true, dt: 1 / 20,
    capsuleBoost: rng() < .35 };
  if (kind === 'boss') return { kind, stage: rng() < .35 ? 6 + ((rng() * 2) | 0) : pickStage(9), seed: (rng() * 1e9) | 0, dur: 40,
    skill: pickSkill(), pLives: 2, realistic: rng() < .65, dt: 1 / 20 };
  return { kind, stage: pickStage(9), seed: (rng() * 1e9) | 0, dur: rng() < .4 ? 30 : 12,
    skill: pickSkill(), frac: .15 + rng() * .65, pLives: 2, realistic: rng() < .65, dt: 1 / 20,
    capsuleBoost: rng() < .55 };
}

parentPort.on('message', (msg) => {
  try {
    const { id, policyWeights, logStd, stepsTarget, seed } = msg;
    const policy = new MLP([OBS, 72, 48, ACT], policyWeights);
    const std = logStd.map(Math.exp);
    const rng = mulberry(seed);
    const gauss = () => {
      const u = Math.max(1e-9, rng()), v = rng();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    const obsArr = [], actArr = [], logpArr = [], rewArr = [], doneArr = [];
    const epStats = [];
    let gameSteps = 0, epIdx = 0;
    while (gameSteps < stepsTarget) {
      const cfg = genConfig(rng, epIdx++);
      const ep = createEpisode(env, cfg);
      let pending = null; // {obs, act, logp, rew}
      let curAction = null, repeatLeft = 0;
      const flush = (doneFlag) => {
        if (!pending) return;
        obsArr.push(pending.obs); actArr.push(pending.act);
        logpArr.push(pending.logp); rewArr.push(pending.rew / 20);
        doneArr.push(doneFlag);
        pending = null;
      };
      env.G.setAiPolicy((obsBuf) => {
        if (repeatLeft > 0 && curAction) { repeatLeft--; return curAction; }
        // flush previous transition (not done)
        flush(0);
        const obs = Float32Array.from(obsBuf);
        const out = policy.forward(obs);
        const act = new Float32Array(ACT);
        let logp = 0;
        for (let j = 0; j < ACT; j++) {
          const mean = Math.tanh(out[j]);
          const a = mean + std[j] * gauss();
          act[j] = a;
          const z = (a - mean) / std[j];
          logp += -0.5 * z * z - logStd[j] - 0.9189385332046727;
        }
        pending = { obs, act, logp, rew: 0 };
        curAction = act; repeatLeft = REPEAT - 1;
        return act;
      });
      let r, carry = 0;
      do {
        r = ep.step(); gameSteps++;
        if (pending) pending.rew += r.reward;
        else if (r.reward !== 0) {
          // reward before first sample of episode: attach to a dummy-less
          // pending created on next sample via carry
          pending = null;
          carry += r.reward;
        }
        if (pending && carry !== 0) { pending.rew += carry; carry = 0; }
      } while (!r.done);
      flush(r.truncated ? 2 : 1);
      epStats.push(ep.stats());
    }
    env.G.setAiPolicy(null);
    const n = logpArr.length;
    const obs = new Float32Array(n * OBS), act = new Float32Array(n * ACT);
    for (let i = 0; i < n; i++) { obs.set(obsArr[i], i * OBS); act.set(actArr[i], i * ACT); }
    parentPort.postMessage({
      id, n, obs, act,
      logp: Float32Array.from(logpArr), rew: Float32Array.from(rewArr),
      done: Uint8Array.from(doneArr), epStats, gameSteps,
    }, [obs.buffer, act.buffer]);
  } catch (e) {
    parentPort.postMessage({ id: msg.id, error: String(e && e.stack || e) });
  }
});
