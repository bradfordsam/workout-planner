#!/usr/bin/env node
'use strict';
// Movement demos: demo-map.json -> demos/ (vendored files), DEMO_CLIPS in index.html, DEMO_CACHE in sw.js.
//
//   node analysis/demo-vendor.js --check           every EX id is mapped or explained, files match, size under budget
//   node analysis/demo-vendor.js --stamp           after editing demos/popup.js: new DEMO_V, so phones fetch it
//   node analysis/demo-vendor.js <talktofit clone>  re-vendor after editing demo-map.json
//
// Adding an exercise: put its id under "mapped" (clip id) or "unmapped" (reason) in demo-map.json. Watch the clip
// first: movement, equipment and one/two-sided must all match. A wrong demo is worse than none.
// The clone must sit at the pinned commit with the mapped male clips checked out. demos/player.js is built once with:
//   esbuild web/src/player/index.ts --bundle --minify --format=esm --target=es2022   (three 0.188.0)
const fs=require('fs'),path=require('path'),crypto=require('crypto'),{execFileSync}=require('child_process');
const ROOT=path.resolve(__dirname,'..'),OUT=path.join(ROOT,'demos'),DATA=path.join(OUT,'data');
const map=JSON.parse(fs.readFileSync(path.join(__dirname,'demo-map.json'),'utf8'));
const html=()=>fs.readFileSync(path.join(ROOT,'index.html'),'utf8'),sw=()=>fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
const LINE=/^const DEMO_CLIPS=.*;$/m,CACHE=/const DEMO_CACHE = '[^']*';/;
const inline=()=>`const DEMO_CLIPS=${JSON.stringify(map.mapped)};`;
const cacheName=()=>`const DEMO_CACHE = 'workout-demos-${map.commit.slice(0,7)}';`;
// Hash of the code files with LF endings, so a Windows checkout gives the same answer.
const VER=/^const DEMO_V=.*;$/m,ver=()=>{const h=crypto.createHash('sha256');for(const f of ['popup.js','player.js','catalog.json'])h.update(fs.readFileSync(path.join(OUT,f),'utf8').replace(/\r\n/g,'\n'));return`const DEMO_V='${h.digest('hex').slice(0,8)}';`;};
const clips=()=>[...new Set(Object.values(map.mapped))].sort();

function exIds(){
  const lines=html().split(/\r?\n/),i=lines.findIndex(l=>/^const EX ?= ?\[/.test(l)),j=lines.findIndex((l,n)=>n>i&&/^\];?/.test(l));
  return new Function('return '+lines.slice(i,j+1).join('\n').replace(/^const EX ?= ?/,''))().map(e=>e.id);
}
function header(file){const b=fs.readFileSync(file);return JSON.parse(b.subarray(8,b.readUInt32LE(4)).toString());}
// Every data file the mapped clips need, read from the clips themselves.
function needed(dir){
  const f=new Set(['skins/male.jpg']);
  for(const c of clips()){
    const h=header(path.join(dir,'clips',c+'-male.bin'));f.add(`clips/${c}-male.bin`);
    for(const p of [`rigs/${h.rig}`,h.prop&&`equipment/${h.prop}`,h.stationary&&`equipment/${h.stationary}`])if(p){f.add(p+'.bin');f.add(p+'.json');}
    const sum=crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,'rigs',h.rig+'.bin'))).digest('hex');
    if(sum!==h.rigHash)throw new Error(`${c}: rig ${h.rig} does not match the hash in the clip`);
  }
  return[...f].sort();
}
function walk(d,p=''){return fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name),p+e.name+'/'):[p+e.name]).sort();}

function check(){
  const bad=[],ids=exIds(),m=map.mapped,u=map.unmapped;
  for(const id of ids){if(!m[id]&&!u[id])bad.push(`${id}: not in demo-map.json`);if(m[id]&&u[id])bad.push(`${id}: both mapped and unmapped`);}
  for(const id of [...Object.keys(m),...Object.keys(u)])if(!ids.includes(id))bad.push(`${id}: not an EX id`);
  if((html().match(LINE)||[])[0]!==inline())bad.push('DEMO_CLIPS in index.html is out of date');
  if((html().match(VER)||[])[0]!==ver())bad.push('demo code changed: run demo-vendor.js --stamp');
  if((sw().match(CACHE)||[])[0]!==cacheName())bad.push('DEMO_CACHE in sw.js does not name the pinned commit');
  let want=[];try{want=needed(DATA);}catch(e){bad.push(e.message);}
  const have=walk(DATA);
  want.filter(f=>!have.includes(f)).forEach(f=>bad.push('missing '+f));
  have.filter(f=>!want.includes(f)).forEach(f=>bad.push('not needed by any mapped clip: '+f));
  const cat=JSON.parse(fs.readFileSync(path.join(OUT,'catalog.json'),'utf8'));
  if(Object.keys(cat).sort().join()!==clips().join())bad.push('catalog.json does not match the mapped clips');
  if(!/Mustafa Cihat Ayka/.test(fs.readFileSync(path.join(OUT,'LICENSE.txt'),'utf8')))bad.push('TalktoFit MIT notice missing');
  const mb=walk(OUT).reduce((a,f)=>a+fs.statSync(path.join(OUT,f)).size,0)/1048576;
  if(mb>map.budgetMB)bad.push(`demos/ is ${mb.toFixed(1)} MB, budget ${map.budgetMB} MB`);
  bad.forEach(b=>console.log('  FAIL  '+b));
  const n=Object.keys(m).length;
  console.log(`${ids.length} exercises: ${n} mapped (${(100*n/ids.length).toFixed(1)}%), ${Object.keys(u).length} unmapped, ${clips().length} clips, demos/ ${mb.toFixed(1)} MB. ${bad.length?bad.length+' problems':'OK'}`);
  process.exitCode=bad.length?1:0;
}

function vendor(src){
  const head=execFileSync('git',['-C',src,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
  if(head!==map.commit)throw new Error(`clone is at ${head}, demo-map.json pins ${map.commit}`);
  const from=path.join(src,'data'),list=JSON.parse(fs.readFileSync(path.join(from,'catalog.json'),'utf8')),want=needed(from);
  for(const f of want){fs.mkdirSync(path.dirname(path.join(DATA,f)),{recursive:true});fs.copyFileSync(path.join(from,f),path.join(DATA,f));}
  walk(DATA).filter(f=>!want.includes(f)).forEach(f=>fs.unlinkSync(path.join(DATA,f)));
  const by=Object.fromEntries((list.exercises||list).map(e=>[e.id,e])),cat={};
  for(const c of clips())cat[c]={muscles:by[c].muscles.map(m=>[m.name,m.share]),mistakes:by[c].mistakes.map(x=>[x.id,x.region,x.label])};
  fs.writeFileSync(path.join(OUT,'catalog.json'),JSON.stringify(cat)+'\n');
  stamp();
}
function stamp(){
  const put=(file,text,re,line)=>{if(!re.test(text))throw new Error('no marker line in '+file);fs.writeFileSync(path.join(ROOT,file),text.replace(re,()=>line));};
  put('index.html',html(),LINE,inline());put('index.html',html(),VER,ver());put('sw.js',sw(),CACHE,cacheName());
  check();
}
const arg=process.argv[2];
if(arg==='--check')check();else if(arg==='--stamp')stamp();else if(arg)vendor(path.resolve(arg));else{console.log('usage: demo-vendor.js --check | --stamp | <talktofit clone>');process.exitCode=2;}
