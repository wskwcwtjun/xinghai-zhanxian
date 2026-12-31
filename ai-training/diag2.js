const fs=require('fs');const {loadGame,partnerControl,partnerActions,mulberry}=require('./env');
const ck=JSON.parse(fs.readFileSync('ppo-best.json','utf8'));
function run(team,skill,seed){
 const env=loadGame(),G=env.G;G.setWeights(ck.weights);
 env.setSeed(seed);env.resetTimers();const rng=mulberry(seed^0x51ab);
 G.setTeam(team);G.setMode('story');G.setDiff(1);G.startGame();
 const dt=1/24;let t=0,act=0,lastStage=0;
 const stageLog=[];
 while(t<2700){
  if(G.stageIdx!==lastStage){stageLog.push(`enter st${G.stageIdx+1} t${Math.round(t)} lives${G.lives+1} shield${G.powerLv.shield} weapon${G.weapon} lv${JSON.stringify(G.powerLv)} aiLives${G.ai?G.ai.lives+1:'-'} aiShield${G.ai?G.ai.lv.shield:'-'} aiWeapon${G.ai?G.ai.weapon:'-'}`);lastStage=G.stageIdx;}
  partnerControl(G,skill,t,rng);act-=dt;
  if(act<=0){act=.5;partnerActions(G,skill,rng);}
  env.advanceTimers(dt);G.update(dt);G.clearParticles();t+=dt;
  if(G.state==='over'||G.state==='ending')break;
 }
 console.log(team?'TEAM':'SOLO','skill',skill,'seed',seed,'stage',G.stageIdx+1,G.state,'t',Math.round(t),'score',G.score);
 stageLog.forEach(s=>console.log(' ',s));
}
run(false,1,424200);
run(true,1,424200);
run(true,2,424200);
run(false,2,424200);
