'use strict';
const { parentPort } = require('worker_threads');
const { loadGame, runEpisode, epsVector } = require('./env');
const env = loadGame();
parentPort.on('message', (msg) => {
  try {
    const { center, seed, sign, sigma, configs, id } = msg;
    let w;
    if (seed === null) w = Float32Array.from(center);
    else {
      const eps = epsVector(seed, center.length);
      w = new Float32Array(center.length);
      for (let i = 0; i < center.length; i++) w[i] = center[i] + sign * sigma * eps[i];
    }
    env.G.setWeights(Array.from(w));
    let fitness = 0; const stats = [];
    for (const cfg of configs) {
      const r = runEpisode(env, cfg);
      fitness += r.fitness; stats.push(r);
    }
    parentPort.postMessage({ id, fitness, stats });
  } catch (e) {
    parentPort.postMessage({ id: msg.id, error: String(e && e.stack || e) });
  }
});
