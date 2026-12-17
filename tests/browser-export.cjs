'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
function parseMidi(buf){
 assert.equal(buf.toString('ascii',0,4),'MThd');assert.equal(buf.readUInt32BE(4),6);assert.equal(buf.readUInt16BE(8),1);assert.equal(buf.readUInt16BE(12),480);
 const tracks=[];let pos=14;
 while(pos<buf.length){
  assert.equal(buf.toString('ascii',pos,pos+4),'MTrk');const end=pos+8+buf.readUInt32BE(pos+4);pos+=8;assert.ok(end<=buf.length);
  const channels=new Set();let notes=0,ended=false;
  const vlq=()=>{let n=0,v;do{assert.ok(pos<end);v=buf[pos++];n=n*128+(v&127);}while(v&128);return n;};
  while(pos<end){vlq();const status=buf[pos++];if(status===255){const type=buf[pos++],n=vlq();pos+=n;if(type===47)ended=true;}else{assert.ok((status&240)===128||(status&240)===144);const note=buf[pos++],velocity=buf[pos++];assert.ok(note<128&&velocity<128);if((status&240)===144&&velocity){channels.add(status&15);notes++;}}}
  assert.equal(pos,end);assert.ok(ended);tracks.push({channels:[...channels],notes});
 }
 assert.equal(tracks.length,buf.readUInt16BE(10));return tracks;
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:800},acceptDownloads:true,serviceWorkers:'block'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:8080'?r.continue():r.abort());
  await page.goto('http://127.0.0.1:8080/',{waitUntil:'domcontentloaded'});
  await page.locator('#genre').selectOption('ebm');await page.locator('#loadGrooveBtn').click();
  const grab=async(id)=>{const wait=page.waitForEvent('download',{timeout:60000});await page.locator(id).click();const d=await wait;return fs.readFile(await d.path());};
  await page.locator('#exportBtn').click();const midi=parseMidi(await grab('#midiBtn'));
  assert.equal(midi.length,13);
  const melodic=midi.slice(6,12);assert.ok(melodic.every(t=>t.notes>0&&t.channels.length===1));
  assert.equal(new Set(melodic.flatMap(t=>t.channels)).size,6);
  assert.ok(melodic.every(t=>!t.channels.includes(9)));assert.ok(midi.slice(1,6).every(t=>t.channels.every(c=>c===9)));
  if(!await page.locator('#wavBtn').isVisible())await page.locator('#exportBtn').click();
  const wav=await grab('#wavBtn');assert.equal(wav.toString('ascii',0,4),'RIFF');assert.equal(wav.toString('ascii',8,12),'WAVE');assert.equal(wav.readUInt16LE(22),2);assert.equal(wav.readUInt32LE(24),44100);assert.equal(wav.readUInt16LE(34),16);assert.equal(wav.readUInt32LE(40),wav.length-44);
  let sum=0,peak=0;for(let i=44;i<wav.length;i+=2){const n=wav.readInt16LE(i);sum+=n*n;peak=Math.max(peak,Math.abs(n));}
  const rms=Math.sqrt(sum/((wav.length-44)/2));assert.ok(rms>100&&peak>100);assert.deepEqual(errors,[]);
  console.log('MUSIC LAB REAL EXPORT PASS',JSON.stringify({channels:melodic.flatMap(t=>t.channels),wavBytes:wav.length,rms,peak}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
