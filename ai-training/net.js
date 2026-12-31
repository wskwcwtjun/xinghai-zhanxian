'use strict';
/* Small MLP (tanh hidden, linear out) with manual backprop.
   Flat weight layout matches the game: for each layer, W [out][in] then b. */
class MLP {
  constructor(dims, weights) {
    this.dims = dims;
    this.offsets = [];
    let p = 0;
    for (let l = 0; l < dims.length - 1; l++) {
      this.offsets.push(p);
      p += dims[l + 1] * dims[l] + dims[l + 1];
    }
    this.n = p;
    this.w = weights ? Float32Array.from(weights) : new Float32Array(p);
    this.acts = dims.map(d => new Float32Array(d));
  }
  forward(x) {
    const { dims, w, acts } = this;
    acts[0].set(x);
    for (let l = 0; l < dims.length - 1; l++) {
      const nin = dims[l], nout = dims[l + 1];
      let p = this.offsets[l];
      const inp = acts[l], out = acts[l + 1];
      for (let j = 0; j < nout; j++) {
        let sum = 0;
        const base = p + j * nin;
        for (let i = 0; i < nin; i++) sum += inp[i] * w[base + i];
        out[j] = sum;
      }
      p += nout * nin;
      const last = l === dims.length - 2;
      for (let j = 0; j < nout; j++) out[j] = last ? out[j] + w[p + j] : Math.tanh(out[j] + w[p + j]);
    }
    return acts[dims.length - 1];
  }
  /* accumulate gradient into grad (same layout); dOut = dL/d(output) */
  backward(dOut, grad) {
    const { dims, w, acts } = this;
    let delta = Float32Array.from(dOut);
    for (let l = dims.length - 2; l >= 0; l--) {
      const nin = dims[l], nout = dims[l + 1];
      const p = this.offsets[l];
      const inp = acts[l];
      // grad W and b
      for (let j = 0; j < nout; j++) {
        const dj = delta[j];
        if (dj === 0) continue;
        const base = p + j * nin;
        for (let i = 0; i < nin; i++) grad[base + i] += dj * inp[i];
        grad[p + nout * nin + j] += dj;
      }
      if (l > 0) {
        const nd = new Float32Array(nin);
        for (let j = 0; j < nout; j++) {
          const dj = delta[j];
          if (dj === 0) continue;
          const base = p + j * nin;
          for (let i = 0; i < nin; i++) nd[i] += dj * w[base + i];
        }
        for (let i = 0; i < nin; i++) nd[i] *= 1 - inp[i] * inp[i]; // tanh'
        delta = nd;
      }
    }
  }
}
function initWeights(dims, rng) {
  const gauss = () => {
    const u = Math.max(1e-9, rng()), v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  let n = 0;
  for (let l = 0; l < dims.length - 1; l++) n += dims[l + 1] * dims[l] + dims[l + 1];
  const w = new Float32Array(n);
  let p = 0;
  for (let l = 0; l < dims.length - 1; l++) {
    const nin = dims[l], nout = dims[l + 1];
    const sc = Math.sqrt(2 / (nin + nout)) * (l === dims.length - 2 ? 0.5 : 1);
    for (let j = 0; j < nout * nin; j++) w[p++] = gauss() * sc;
    p += nout; // biases zero
  }
  return w;
}
module.exports = { MLP, initWeights };
