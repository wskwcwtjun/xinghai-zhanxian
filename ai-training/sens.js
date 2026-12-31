const fs=require('fs');const {loadGame,runEpisode,epsVector}=require('./env');
const ck=JSON.parse(fs.readFileSync('checkpoint3.json','utf8'));
const center=Float32Array.from(ck.weights);
const env=loadGame();
const configs=[
 {kind:'wave',stage:6,seed:777001,dur:12,skill:1,frac:.45,pLives:2,realistic:true,dt:1/20},
 {kind:'boss',stage:4,seed:777002,dur:40,skill:1,pLives:2,realistic:true,dt:1/20},
 {kind:'tail',stage:3,seed:777004,dur:105,skill:1,frac:.5,pLives:3,realistic:true,dt:1/20},
];
function evalW(w){env.G.setWeights(Array.from(w));let f=0;for(const c of configs)f+=runEpisode(env,c).fitness;return f;}
console.log('center',evalW(center).toFixed(0));
for(const sigma of [0.006,0.012,0.02,0.03]){
  const fits=[];
  for(let i=0;i<4;i++){
    const eps=epsVector(1000+i*77,center.length);
    const w=new Float32Array(center.length);
    for(let j=0;j<w.length;j++)w[j]=center[j]+sigma*eps[j];
    fits.push(evalW(w));
  }
  console.log('sigma',sigma,'fits',fits.map(f=>f.toFixed(0)).join(' '));
}
