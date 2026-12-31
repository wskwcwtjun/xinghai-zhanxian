const fs=require('fs');const {loadGame,partnerControl,partnerActions,mulberry}=require('./env');
const ck=JSON.parse(fs.readFileSync(process.argv[3]||'warmstart.json','utf8'));
const env=loadGame(),G=env.G;G.setWeights(ck.weights);
const skill=parseInt(process.argv[2]||'1');
const agg={};
for(let s=0;s<3;s++){
 const seed=424200+s*131;env.setSeed(seed);env.resetTimers();const rng=mulberry(seed^0x51ab);
 G.setTeam(true);G.setMode('story');G.setDiff(1);G.startGame();
 G.hitLog.length=0;
 const dt=1/24;let t=0,act=0;
 while(t<2700){
  partnerControl(G,skill,t,rng);act-=dt;
  if(act<=0){act=.5;partnerActions(G,skill,rng);}
  env.advanceTimers(dt);G.update(dt);G.clearParticles();t+=dt;
  if(G.state==='over'||G.state==='ending')break;
 }
 console.log('seed',seed,'stage',G.stageIdx+1,G.state,'t',Math.round(t));
 for(const h of G.hitLog){
   const key=h.who+' '+(h.died?'DEATH':'shield')+' '+String(h.contact).replace(/[0-9_]+$/,'')+' st'+h.stage+' '+h.phase;
   agg[key]=(agg[key]||0)+1;
   if(h.died)console.log(' ',JSON.stringify(h));
 }
}
console.log('AGG');Object.entries(agg).sort((a,b)=>b[1]-a[1]).forEach(([k,v])=>console.log(v,k));
