'use strict';
/* Generic warm-start remap between MLP dims.
   Usage: node remap.js in.json out.json obs,h1,h2,act -> obs,h1,h2,act (args) */
const fs=require('fs');const {mulberry}=require('./env');
const [inF,outF,oDims,nDims]=process.argv.slice(2);
const ck=JSON.parse(fs.readFileSync(inF,'utf8'));const w=ck.weights;
const [oObs,oH1,oH2,oAct]=oDims.split(',').map(Number);
const [nObs,nH1,nH2,nAct]=nDims.split(',').map(Number);
const rng=mulberry(424242);
const gauss=()=>{const u=Math.max(1e-9,rng()),v=rng();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
let p=0;const W1=[],b1=[],W2=[],b2=[],W3=[],b3=[];
for(let j=0;j<oH1;j++){W1.push(w.slice(p,p+oObs));p+=oObs;}
for(let j=0;j<oH1;j++)b1.push(w[p++]);
for(let j=0;j<oH2;j++){W2.push(w.slice(p,p+oH1));p+=oH1;}
for(let j=0;j<oH2;j++)b2.push(w[p++]);
for(let j=0;j<oAct;j++){W3.push(w.slice(p,p+oH2));p+=oH2;}
for(let j=0;j<oAct;j++)b3.push(w[p++]);
if(p!==w.length)throw new Error('param mismatch '+p+' vs '+w.length);
const out=[];
for(let j=0;j<nH1;j++)for(let i=0;i<nObs;i++){
  if(j<oH1&&i<oObs)out.push(W1[j][i]);
  else if(j<oH1)out.push(gauss()*0.03);
  else out.push(gauss()*Math.sqrt(2/(nObs+nH1))*0.7);
}
for(let j=0;j<nH1;j++)out.push(j<oH1?b1[j]:0);
for(let j=0;j<nH2;j++)for(let i=0;i<nH1;i++){
  if(j<oH2&&i<oH1)out.push(W2[j][i]);else out.push(gauss()*0.03);
}
for(let j=0;j<nH2;j++)out.push(j<oH2?b2[j]:0);
for(let j=0;j<nAct;j++)for(let i=0;i<nH2;i++){
  if(i<oH2)out.push(W3[j][i]);else out.push(gauss()*0.02);
}
for(let j=0;j<nAct;j++)out.push(b3[j]);
fs.writeFileSync(outF,JSON.stringify({gen:ck.gen,weights:out}));
console.log('remapped',w.length,'->',out.length,'gen',ck.gen);
