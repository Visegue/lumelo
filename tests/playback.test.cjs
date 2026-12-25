const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const analysis=html.match(/<script id="analysis">([\s\S]*?)<\/script>/i)[1];
const app=html.match(/<script>([\s\S]*?)<\/script>/i)[1];
const section=(from,to)=>app.slice(app.indexOf(from),app.indexOf(to));
const player=vm.runInNewContext([
 analysis,
 section('function rand(', 'const palettes='),
 section('function demoSong(', 'function initAudio('),
 section('const modes=', "$('follow').onchange"),
 '({demo,setTrack,follow,pathPosition,analyzeTrack,track:()=>track,position,audibleTime,',
 ' play(context,offset,repeat){audio=context;started=context.currentTime-offset;paused=offset;loop=repeat;playing=true}})'
].join('\n'),{
 Math,performance:{now:()=>2000},$:()=>({}),stop(){},draw(){},updateControls(){}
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
});

test('enbart ljudet från Stjärnfall ger samma 120 meloditräffar som noterna',()=>{
 const {demo,analyzeTrack,setTrack,track}=player;
 const {samples,rate,duration}=demo;
 const result=analyzeTrack({samples,rate});
 setTrack({...result,samples,duration,name:'Blindtest'});
 assert.equal(track().mode,'melody');
 const expected=demo.parts.melody.beats;
 assert.equal(track().beats.length,expected.length);
 expected.forEach((t,i)=>assert.ok(Math.abs(track().beats[i]-t)<.02,'Ton '+i));
 player.follow('rhythm');
 assert.equal(track().mode,'rhythm');
});
test('synkad import väntar på Spela och använder samma tidslinje för anslag, paus och spolning',async()=>{
 const starts=[];
 const context={state:'running',currentTime:0,
   createBufferSource:()=>({connect(){},stop(){},disconnect(){},start(_,t){starts.push(t)}}),
   decodeAudioData:async()=>({sampleRate:player.demo.rate,numberOfChannels:1,
     duration:player.demo.duration,getChannelData:()=>player.demo.samples})};
 const noop=()=>{};
 const node={focus:noop,setAttribute:noop,querySelector(){return node}};
 const p=vm.runInNewContext([
   analysis,section('function rand(', 'const palettes='),
   section('function demoSong(', 'function draw(){'),
   section('let job;', "$('follow').onchange"),
   'audio=context; ({load,toggle,seek,position,track:()=>track,pathPosition})'
 ].join('\n'),{context,$:()=>node,wake:noop,closeMenus:noop,notify:noop,draw:noop,
   updateControls:noop,requestAnimationFrame:noop,cancelAnimationFrame:noop});
 await p.load({name:'Suno.mp3',size:10,arrayBuffer:async()=>new ArrayBuffer(10)},false,false);
 assert.equal(p.track().name,'Suno');
 assert.equal(p.track().mode,'melody');
 assert.deepEqual(starts,[]);
 const key=p.track().course[3];
 assert.ok(Math.abs(key.time-player.demo.parts.melody.beats[3])<.02);
 p.toggle();
 context.currentTime=key.time;
 assert.equal(p.pathPosition(p.track().course,p.position()).y,key.y);
 p.toggle();
 context.currentTime+=10;
 assert.equal(p.position(),key.time);
 p.seek(3);
 assert.equal(p.position(),3);
 p.toggle();
 context.currentTime+=.25;
 assert.ok(Math.abs(p.position()-3.25)<1e-8);
 p.seek(1);
 assert.deepEqual(starts,[0,3,1]);
 assert.equal(p.position(),1);
});
