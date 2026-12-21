import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Writable} from 'node:stream';
import {streamMp3} from './audio.mjs';

const file='https://cdn1.suno.ai/music.mp3';
test('endast uttryckligen tillåtna HTTPS-adresser hämtas',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error()});
  for(const url of ['http://cdn1.suno.ai/x','https://cdn1.suno.ai.example.org/x',
    'https://localhost/x','https://token@cdn1.suno.ai/x',file+'#test','https://cdn1.suno.ai:444/x']){
    assert.equal(await streamMp3(url,{}),'MP3-HOST');
  }
  assert.equal(fetch.mock.callCount(),0);
});

test('feltyp, felaktig filsignatur och för stor fil stoppas före strömning',async t=>{
  const queue=[
    new Response('ID3',{headers:{'Content-Type':'text/html'}}),
    new Response('html',{headers:{'Content-Type':'audio/mpeg'}}),
    new Response('ID3',{headers:{'Content-Type':'audio/mpeg','Content-Length':String(33*1024*1024)}}),
  ];
  t.mock.method(globalThis,'fetch',async()=>queue.shift());
  for(const code of ['TYPE','FORMAT','SIZE']) assert.equal(await streamMp3(file,{}),'MP3-'+code);
});

test('stora filer strömmas även när MP3-signaturen delas mellan paket',async t=>{
  const body=new ReadableStream({
    start(c) {
      c.enqueue(Buffer.from('I'));
      c.enqueue(Buffer.from('D3'));
      for(let i=0;i<6;i++) c.enqueue(Buffer.alloc(1024*1024));
      c.close();
    },
  });
  t.mock.method(globalThis,'fetch',async()=>new Response(body,{headers:{'Content-Type':'audio/mpeg'}}));
  let size=0;
  const res=new Writable({write(chunk,encoding,done){size+=chunk.length;done()}});
  res.setHeader=()=>{};
  await streamMp3(file,res);
  assert.equal(size,6*1024*1024+3);
  assert.equal(res.statusCode,200);
});
