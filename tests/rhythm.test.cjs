const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const code=html.match(/<script id="analysis">([\s\S]*?)<\/script>/)[1];
const app=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const runtime=vm.createContext({});
vm.runInContext(code,runtime);
const {rhythm,buildCourse,pathPosition,analyze}=runtime;

function check(times,expected,tolerance=.03){
 assert.equal(times.length,expected.length,JSON.stringify(times));
 times.forEach((v,i)=>assert.ok(Math.abs(v-expected[i])<=tolerance,`${v} ≠ ${expected[i]}`));
}

function synth(rate=48000){
 const data=new Float32Array(4*rate);
 let seed=5;
 function note(time,freq,length=.16){
   for(let j=0;j<length*rate;j++){
     const x=j/rate;
     seed=seed*16807%2147483647;
     const sample=freq?Math.sin(2*Math.PI*freq*x):seed/1073741824-1;
     data[Math.round(time*rate)+j]+=.4*sample*Math.exp(-4*x/length)*Math.min(1,x*500);
   }
 }
 return {data,note};
}

test('synkoper och tystnad ger inga extra träffar',()=>{
 const times=[.12,.47,.69,1.22,2.95,3.55];
 for(const rate of [24000,44100,48000]){
   const {data,note}=synth(rate);
   times.forEach(t=>note(t,440));
   check(rhythm(data,rate).rhythm.beats,times);
 }
});
test('bas, melodi och ljusa slag i samma mix',()=>{
 const {data,note}=synth();
 const bass=[.2,1.1,2.22,3.25],melody=[.2,.72,1.6,2.95],drums=[.42,1.1,1.84,3.52];
 bass.forEach(t=>note(t,85,.25));
 melody.forEach((t,i)=>note(t,330+i*210,.28));
 drums.forEach(t=>note(t,0,.065));
 const parts=rhythm(data,48000);
 check(parts.bass.beats,bass);check(parts.melody.beats,melody);check(parts.drums.beats,drums);
 for(let i=1;i<melody.length;i++)assert.ok(parts.melody.heights[i]>parts.melody.heights[i-1]);
});
test('tyst signal saknar anslag',()=>{
 for(const part of Object.values(rhythm(new Float32Array(48000),48000)))assert.equal(part.beats.length,0);
});
const beats=[1,1.14,1.42,1.98,2.18,3.9,10];
const course=buildCourse(beats,[.25,1,0,.7,.5],'rhythm');

test('konstant horisontell fart genom synkoper, pauser och låtens kanter',()=>{
 const x=t=>pathPosition(course,t).x;
 const speed=x(1)-x(0);
 assert.ok(speed>0);
 for(let i=-1;i<1100;i++){
   const t=i/100;
   assert.ok(Math.abs((x(t+.01)-x(t))/.01-speed)<1e-10);
 }
 for(let i=1;i<course.length;i++){
   const dx=course[i].x-course[i-1].x;
   assert.ok(Math.abs(dx-speed*(beats[i]-beats[i-1]))<1e-10);
   assert.ok(dx>=.4*(course[i].width+course[i-1].width));
 }
});

test('exakt träff vid varje anslag även efter spolning och mellan olika höjder',()=>{
 for(const key of [...course].reverse()){
   const p=pathPosition(course,key.time);
   assert.equal(p.x,key.x);
   assert.equal(p.y,key.y);
   assert.equal(p.index,key.index);
 }
 const single=buildCourse([.25],[.6],'bass');
 assert.equal(pathPosition(single,1).index,0);
 assert.ok(Number.isFinite(pathPosition(single,-.5).y));
});

test('varje hopp har konstant acceleration nedåt och begränsad höjd',()=>{
 for(let i=1;i<course.length;i++){
   const a=course[i-1],b=course[i],dt=b.time-a.time;
   const y=f=>pathPosition(course,a.time+dt*f).y;
   const accel=f=>(y(f-.1)-2*y(f)+y(f+.1))/(dt*.1)**2;
   assert.ok(accel(.25)>0);
   assert.ok(Math.abs(accel(.25)-accel(.75))<1e-9);
   if(dt<.6)assert.ok(Math.abs(accel(.5)-17.6)<1e-9);
   assert.ok(y(.01)<a.y && y(.99)<b.y);
   assert.ok((a.y+b.y)/2-y(.5)<.84);
 }
});

test('byte av tempo eller melodi ändrar inte farten',()=>{
 const fast=buildCourse([0,.25,.5],[.5],'pulse');
 const slow=buildCourse([0,.75,1.5],[.5],'pulse');
 const melody=buildCourse([0,.5,1],[.5,1,0],'melody');
 assert.ok(Math.abs(slow[1].x-3*fast[1].x)<1e-10);
 assert.ok(melody[1].y<melody[0].y && melody[2].y>melody[1].y);
 for(const t of [.1,.45,.87,1.1]){
   const x=pathPosition(fast,t).x;
   assert.equal(pathPosition(slow,t).x,x);
   assert.equal(pathPosition(melody,t).x,x);
 }
});
test('grundpuls fungerar fortfarande',()=>{
 const {data,note}=synth();
 const times=Array.from({length:8},(_,i)=>.2+i*.5);
 times.forEach(t=>note(t,70));
 const pulse=analyze(data,48000);
 assert.ok(Math.abs(pulse.bpm-120)<.1);
 check(pulse.beats,times);
});

test('ny ton utan paus ger en träff även vid konstant volym',()=>{
 const data=new Float32Array(2*24000);
 for(let i=0;i<data.length;i++){
   const freq=i<24000?440:660;
   data[i]=.3*Math.sin(2*Math.PI*freq*i/24000);
 }
 check(rhythm(data,24000).melody.beats,[0,1]);
});

test('isolerad analys fungerar för både huvudlåt och separat spår',()=>{
 const {data,note}=synth(24000);
 note(.2,100);note(.85,550);note(1.11,800);
 const calls=[];
 const scope=vm.createContext({postMessage:result=>calls.push(result)});
 const handler=app.match(/const code=.*?\\n(onmessage=.*?);';/)[1];
 vm.runInContext(code+'\n'+handler,scope);
 for(const guide of [false,true])scope.onmessage({data:{samples:data,rate:24000,guide}});
 check(calls[0].parts.rhythm.beats,[.2,.85,1.11]);
 check(calls[1].beats,[.2,.85,1.11]);
});
