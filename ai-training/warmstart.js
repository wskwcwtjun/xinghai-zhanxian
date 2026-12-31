'use strict';
/* Extract gen-67 weights (110->56->40->6) from index.html and embed into
   expanded net (152->72->48->6). */
const fs=require('fs'),path=require('path');
const {mulberry}=require('./env');
const html=fs.readFileSync(path.join(process.env.HOME,'workspace/ts-spaces/sha-luo-man-she-shi-zhan-ji-you-xi/index.html'),'utf8');
const m=html.match(/AI_WEIGHTS=\[([^\]]*)\]/);
const w=m[1].split(',').map(Number);
console.log('old weights',w.length);
const O={obs:110,h1:56,h2:40,act:6},N={obs:152,h1:72,h2:48,act:6};
const rng=mulberry(777001);
const gauss=()=>{const u=Math.max(1e-9,rng()),v=rng();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
let p=0;const W1=[],b1=[],W2=[],b2=[],W3=[],b3=[];
for(let j=0;j<O.h1;j++){W1.push(w.slice(p,p+O.obs));p+=O.obs;}
for(let j=0;j<O.h1;j++)b1.push(w[p++]);
for(let j=0;j<O.h2;j++){W2.push(w.slice(p,p+O.h1));p+=O.h1;}
for(let j=0;j<O.h2;j++)b2.push(w[p++]);
for(let j=0;j<O.act;j++){W3.push(w.slice(p,p+O.h2));p+=O.h2;}
for(let j=0;j<O.act;j++)b3.push(w[p++]);
const out=[];
for(let j=0;j<N.h1;j++)for(let i=0;i<N.obs;i++){
  if(j<O.h1&&i<O.obs)out.push(W1[j][i]);
  else if(j<O.h1)out.push(gauss()*0.03);
  else out.push(gauss()*Math.sqrt(2/(N.obs+N.h1))*0.7);
}
for(let j=0;j<N.h1;j++)out.push(j<O.h1?b1[j]:0);
for(let j=0;j<N.h2;j++)for(let i=0;i<N.h1;i++){
  if(j<O.h2&&i<O.h1)out.push(W2[j][i]);else out.push(gauss()*0.03);
}
for(let j=0;j<N.h2;j++)out.push(j<O.h2?b2[j]:0);
for(let j=0;j<N.act;j++)for(let i=0;i<N.h2;i++){
  if(i<O.h2)out.push(W3[j][i]);else out.push(gauss()*0.02);
}
for(let j=0;j<N.act;j++)out.push(b3[j]);
console.log('new params',out.length);
fs.writeFileSync(path.join(__dirname,'warmstart.json'),JSON.stringify({gen:67,weights:out}));
fs.writeFileSync(path.join(__dirname,'checkpoint-gen67.json'),JSON.stringify({gen:67,weights:w}));
