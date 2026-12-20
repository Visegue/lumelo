const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const code=html.match(/<script id="analysis">([\s\S]*?)<\/script>/i)[1];
const {analyzeTrack}=vm.runInNewContext(code+'\n;({analyzeTrack})',{TextDecoder,Math});

// Skapa testfiler med 96 pulser per fjärdedelsnot.
const end=[0,255,47,0];
function file(...tracks){
 const data=[...Buffer.from('MThd'),0,0,0,6,0,Number(tracks.length>1),0,tracks.length,0,96];
 for(const track of tracks)data.push(...Buffer.from('MTrk'),0,0,track.length>>8,track.length&255,...track);
 return Uint8Array.from(data).buffer;
}
const chord=file([
 0,192,1, 0,240,2,1,247, 48,144,60,60, 0,67,100, 48,60,0, 0,67,0,
 48,144,65,90, 48,128,65,0, ...end
]);
const multi=file(
 [0,255,81,3,7,161,32, 0x81,16,255,81,3,15,66,64,...end],
 [0,255,3,4,...Buffer.from('Solo'), 0,144,64,100, 96,64,0, 96,67,80, 96,67,0, ...end],
 [48,153,36,110, 96,38,100, 96,42,80,...end]
);
function check(actual,expected){
 assert.equal(actual.length,expected.length);
 expected.forEach((value,i)=>assert.ok(Math.abs(value-actual[i])<1e-8,actual[i]+' ≠ '+value));
}
function peak(song,start,end){
 const slice=song.samples.subarray(start*song.rate,end*song.rate);
 return slice.reduce((max,x)=>Math.max(max,Math.abs(x)),0);
}

test('format 0 bevarar inledande tystnad, ackord, kanalstatus och notslut med styrka noll',()=>{
 const song=analyzeTrack({midi:chord});
 assert.equal(song.bpm,120);
 assert.equal(song.duration,1);
 check(song.parts.rhythm.beats,[.25,.75]);
 check(song.parts.rhythm.heights,[100/127,90/127]);
 assert.ok(song.parts.melody.heights[0]>song.parts.melody.heights[1]);
 assert.equal(song.parts.midi0.label,'Kanal 1');
 assert.equal(peak(song,0,.25),0);
 assert.ok(peak(song,.25,.5)>.1);
 assert.equal(peak(song,.6,.75),0);
 assert.ok(peak(song,.75,1)>.1);
 assert.ok(peak(song,0,1)<=1);
});

test('format 1 synkar spåren och grundpulsen när tempot byts mitt i ett slag',()=>{
 const song=analyzeTrack({midi:multi});
 assert.equal(song.variableTempo,true);
 assert.equal(song.duration,2.25);
 check(song.beats,[0,.5,1.25]);
 check(song.parts.melody.beats,[0,1.25]);
 check(song.parts.bass.beats,[.25]);
 check(song.parts.drums.beats,[.25,.75,1.75]);
 assert.equal(song.parts.midi1.label,'Spår 2 · Solo');
 check(song.parts.midi2.beats,[.25,.75,1.75]);
 assert.ok(peak(song,1.25,1.5)>.1);
});

test('separat MIDI-spår använder bara träfftider och styrkor',()=>{
 const guide=analyzeTrack({midi:multi,guide:true});
 check(guide.beats,[0,.25,.75,1.25,1.75]);
 assert.equal(guide.samples,undefined);
 assert.equal(guide.parts,undefined);
});

test('pedalen håller tonen tills den släpps och ger inga extra träffar',()=>{
 const midi=file([0,144,48,100, 24,176,64,127, 24,128,48,0, 48,176,64,0, 96,255,47,0]);
 const song=analyzeTrack({midi});
 check(song.parts.bass.beats,[0]);
 assert.ok(peak(song,.35,.5)>.1);
 assert.equal(peak(song,.6,1),0);
});

test('tomma, trasiga, inkompatibla och för långa MIDI-filer ger begripliga fel',()=>{
 const type2=chord.slice(0),smpte=chord.slice(0);
 new Uint8Array(type2)[9]=2;
 new Uint8Array(smpte)[12]=255;
 for(const midi of [file(end),chord.slice(0,-1),file([0,64,64,...end]),file([255,255,255,255,0]),type2,smpte]){
   assert.match(analyzeTrack({midi}).error,/MIDI/);
 }
 const long=file([0,144,60,100, 0xff,0xff,0x7f,128,60,0,...end]);
 assert.match(analyzeTrack({midi:long}).error,/15 minuter/);
});
