const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const analysis=html.match(/<script id="analysis">([\s\S]*?)<\/script>/i)[1];
const app=html.match(/<script>([\s\S]*?)<\/script>/i)[1];
const section=(from,to)=>app.slice(app.indexOf(from),app.indexOf(to));
const {checkSync}=require('./sync.cjs');
const controls={};
const element={setAttribute(){},querySelector(){return this}};
let rendered,frameCallback;
const player=vm.runInNewContext([
 analysis,
 section('function rand(', 'const palettes='),
 section('function demoSong(', 'function initAudio('),
 section('const modes=', "$('follow').onchange"),
 section('function initAudio(', 'let messageTimer'),
 section("$('play').onclick=toggle", 'let savedVol'),
 '({connect(context){audio=context},demo,setTrack,follow,pathPosition,analyzeTrack,track:()=>track,position,audibleTime,',
 ' play(context,offset,repeat){audio=context;started=context.currentTime-offset;paused=offset;loop=repeat;playing=true}})'
].join('\n'),{
 Math,performance:{now:()=>2000},$:id=>controls[id]??=Object.create(element),
 updateControls(){},wake(){},W:1,ww:0,wh:0,wc:{clearRect(){},fillRect(){}},
 render(time){rendered=time},
 requestAnimationFrame(fn){frameCallback=fn},cancelAnimationFrame(){frameCallback=null}
});

test('Stjärnfall landar på varje klockton, inklusive mellantoner men utan eko och trumslag',()=>{
 const {demo,setTrack,track,pathPosition}=player;
 setTrack(demo);
 assert.equal(track().mode,'melody');
 const expected=[];
 demo.beats.forEach((t,i)=>{
   expected.push(t);
   if(i%4===2)expected.push(t+30/demo.bpm);
 });
 assert.equal(expected.length,120);
 assert.equal(track().course.length,expected.length);
 for(const [i,t] of expected.entries()){
   const key=track().course[i];
   const onset=Math.round(t*demo.rate)/demo.rate;
   assert.equal(key.time,onset);
   assert.equal(pathPosition(track().course,onset).y,key.y);
   assert.ok(pathPosition(track().course,onset-.01).y<key.y);
 }
 player.follow('rhythm');
 assert.equal(track().beats.length,168);
 setTrack(demo);
 assert.equal(track().mode,'melody');
});

test('ljudutgångens tidsstämpel tar hänsyn till tiden sedan mätningen',()=>{
 const context={state:'running',currentTime:3,outputLatency:.1,
   getOutputTimestamp:()=>({contextTime:2.8,performanceTime:1950})};
 assert.ok(Math.abs(player.audibleTime(context)-2.85)<1e-9);
 context.getOutputTimestamp=()=>({contextTime:0,performanceTime:0});
 assert.equal(player.audibleTime(context),2.9);
 assert.equal(player.audibleTime({currentTime:3,state:'running'}),3);
});

test('spolning håller positionen under ljudfördröjningen och övergången vid upprepning',()=>{
 player.setTrack(player.demo);
 const context={state:'running',currentTime:5,outputLatency:.125};
 player.play(context,10,false);
 assert.equal(player.position(),10);
 context.currentTime+=.25;
 assert.equal(player.position(),10.125);
 player.play(context,player.demo.duration-.25,true);
 context.currentTime+=.5;
 assert.ok(Math.abs(player.position()-.125)<1e-9);
 player.play(context,0,false); // Återställ testadapterns upprepningsläge.
});

test('enbart ljudet från Stjärnfall ger samma 120 meloditräffar som noterna',t=>{
 const {demo,analyzeTrack,setTrack,track}=player;
 const {samples,rate,duration}=demo;
 const result=analyzeTrack({samples,rate});
 setTrack({...result,samples,duration,name:'Blindtest'});
 assert.equal(track().mode,'melody');
 const expected=demo.parts.melody.beats;
 assert.equal(expected.length,120);
 const metrics=checkSync(t,'Stjärnfall',expected,track().beats,20);
 assert.ok(metrics.maxMs<20);
 player.follow('rhythm');
 assert.equal(track().mode,'rhythm');
});

test('paus mitt i hoppet, spolning och tre upprepningar följer ljudet',()=>{
 const sources=new Set();
 const audio={
   state:'running',currentTime:5,outputLatency:.125,
   createBuffer:()=>({copyToChannel(){}}),
   createBufferSource:()=>({
     connect(){},disconnect(){},
     start(when,offset){
       assert.equal(when,0);
       this.offset=offset;
       sources.add(this);
       assert.equal(sources.size,1);
     },
     stop(){sources.delete(this)}
   })
 };
 player.connect(audio);
 player.setTrack(player.demo);
 const {course,duration}=player.track();
 const middle=(course[0].time+course[1].time)/2;
 const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,actual+' ≠ '+expected);
 controls.repeat.onclick();
 controls.play.onclick();
 audio.currentTime+=audio.outputLatency+middle;
 frameCallback();
 close(rendered,middle);
 controls.play.onclick();
 assert.equal(sources.size,0);
 audio.currentTime+=7;
 close(player.position(),middle);
 close(rendered,middle);
 const offset=course[10].time;
 controls.seek.oninput({target:{value:offset}});
 close(rendered,offset);
 assert.equal(sources.size,0);
 controls.play.onclick();
 const [source]=sources;
 assert.equal(source.offset,offset);
 assert.equal(source.loop,true);
 const start=audio.currentTime+audio.outputLatency-offset;
 for(let lap=1;lap<=3;lap++){
   for(const key of [course[0],course.at(-1)]){
     audio.currentTime=start+lap*duration+key.time;
     frameCallback();
     close(rendered,key.time);
     close(player.pathPosition(course,rendered).y,key.y);
     assert.ok(sources.has(source));
   }
 }
 controls.play.onclick();
 assert.equal(sources.size,0);
});
