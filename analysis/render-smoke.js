#!/usr/bin/env node
'use strict';
// RENDER SMOKE TEST — the gate the syntax check cannot be:
// a ReferenceError inside a template literal is invisible to `new Function()`,
// and only executing the render functions catches it.
//
// Usage:  node analysis/render-smoke.js
//         SMOKE_FILE=/tmp/baseline.html node analysis/render-smoke.js   (A/B a baseline)
//
// Loads the script block up to the // INIT sentinel into a vm sandbox with a
// mocked DOM, localStorage and clock, fabricates a realistic S (a generated
// week plus three sessions of history), then calls every render path and
// asserts the output contains no undefined / NaN / [object Object].
// renderReviewWorkout is deliberately not called — it writes to innerHTML and
// always throws in the sandbox, which is expected, not a regression.
const fs=require('fs'),path=require('path'),vm=require('vm');
const ROOT=path.resolve(__dirname,'..');
// SMOKE_FILE lets this run against a baseline copy written out with
// "git show HEAD:index.html", for an A/B the way the case-study harness is used.
const FILE=process.env.SMOKE_FILE||path.join(ROOT,'index.html');

const html=fs.readFileSync(FILE,'utf8');
const m=html.match(/<script>([\s\S]*?)<\/script>/);
const cut=m[1].indexOf('// INIT');
const SRC=m[1].slice(0,cut);

let simNowMs=Date.parse('2026-01-07T18:00:00');
class SimDate extends Date{constructor(...a){if(a.length===0)super(simNowMs);else super(...a);}static now(){return simNowMs;}}

const sandbox={
  console,
  localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
  document:(function(){const el=()=>({innerHTML:'',value:'',style:{},classList:{add(){},remove(){},toggle(){}},focus(){},scrollIntoView(){},addEventListener(){},removeEventListener(){},setAttribute(){},getAttribute:()=>null,appendChild(){},remove(){},dataset:{},checked:false,textContent:''});
    return{addEventListener(t,fn){(sandbox.__docListeners=sandbox.__docListeners||{})[t]=(sandbox.__docListeners[t]||[]).concat(fn);},removeEventListener(){},getElementById:el,querySelector:el,querySelectorAll:()=>[],createElement:el,visibilityState:'hidden',body:el()};})(),
  navigator:{},alert(){},confirm:()=>false,prompt:()=>null,
  setInterval:()=>0,clearInterval(){},setTimeout:()=>0,clearTimeout(){},
  fetch:()=>Promise.reject(new Error('no network')),
  location:{href:'https://sim.local/',search:'',hash:''},URLSearchParams,Date:SimDate,
};
sandbox.window=sandbox;sandbox.addEventListener=()=>{};sandbox.removeEventListener=()=>{};
const ctx=vm.createContext(sandbox);
vm.runInContext(SRC,ctx,{filename:'app.js'});
vm.runInContext('var saveToCloudSource=String(saveToCloud);saveToCloud=async function(){};if(typeof pullFromCloudThrottled!=="undefined")pullFromCloudThrottled=function(){};',ctx);
const get=(e)=>vm.runInContext(e,ctx);
const S=get('S');

let pass=0,fail=0;
const ok=(cond,label)=>{if(cond){pass++;}else{fail++;console.log('  FAIL  '+label);}};
const clean=(s,label)=>{
  ok(typeof s==='string','string: '+label);
  if(typeof s!=='string')return;
  ['undefined','NaN','[object Object]'].forEach(bad=>{
    ok(!s.includes(bad),label+' contains no "'+bad+'"');
  });
};
const call=(expr,label)=>{try{return get(expr);}catch(e){fail++;console.log('  THROW '+label+': '+e.message);return null;}};

// ─── Set up realistic state ───
S.weekPlan={weekOf:'2026-01-05',availability:(()=>{
  const av=get('defaultAvailability()');
  av[2].eve={on:true,mins:60,loc:'ymca',equipment:'ymca'};
  av[4].eve={on:true,mins:60,loc:'ymca',equipment:'ymca'};
  av[6]={on:true,mins:75,loc:'apartment_gym',equipment:'apartment_gym'};
  return av;})(),calGoal:{cals:2000,startDate:'2026-01-05',endDate:'2026-01-11'}};
S.logs=[];
// Seed history: three sessions of squat + incline, the third down ~10% so the
// strength-trend monitor has something real to find.
const mkSets=(w,r,n)=>Array.from({length:n},()=>({weight:w,reps:r}));
[['2026-01-01',225,180],['2026-01-04',230,185],['2026-01-06',200,160]].forEach(([d,sq,inc],i)=>{
  S.logs.push({id:'L'+i,date:new Date(d+'T18:00:00').toISOString(),dayName:'Legs',isLunch:false,duration:60,
    exercises:[{id:'squat',name:'Barbell Back Squat',muscle:'legs',sets:mkSets(sq,5,3)},
               {id:'incline_db',name:'Incline DB Press',muscle:'chest',sets:mkSets(inc,6,3)}],fatigue:3});
});
get('recalcLastWeights()');
S.program=call('genProgram(S.cfg,S.weekPlan.availability,S.logs)','genProgram');
ok(!!S.program&&Array.isArray(S.program.week),'genProgram produced a week');

// ─── 1. Non-workout routes ───
S.view='dash';
[['renderDash()','renderDash'],['renderPlan()','renderPlan'],['renderProgram()','renderProgram'],
 ['renderHistory()','renderHistory'],['renderMRVWidget()','renderMRVWidget'],
 ['renderMRVBreakdown()','renderMRVBreakdown'],['centuryHTML()','centuryHTML'],
 ['lunchBudgetHTML(1)','lunchBudgetHTML'],['dailySpineHTML()','dailySpineHTML'],
 ['pyramidHTML(todayDay())','pyramidHTML'],
 ['cindyHTML(todayDay())','cindyHTML'],['emomHTML(todayDay())','emomHTML'],
 ['centuryPrepHTML()','centuryPrepHTML'],['recoveryHTML(1)','recoveryHTML'],
 ['strengthBalanceHTML()','strengthBalanceHTML'],['ptPrescribedHTML()','ptPrescribedHTML'],
 ['combatTestHTML(todayDay())','combatTestHTML'],
].forEach(([expr,label])=>{const out=call(expr,label);if(out!==null)clean(out,label);});

// EMOM 20 shows a DB weight for its loaded moves, not reps only: the squat
// and the RDL carry an estimator weight in lb ea DBs, the bodyweight push-up
// and pull-up carry none. Open the card first — collapsed it shows no rows.
get('S.emomOpen=true');
const emomOut=call('emomHTML(todayDay())','emomHTML open');
if(emomOut!==null){
  clean(emomOut,'emomHTML open');
  ok(emomOut.includes('Heels Elevated Front Rack Squat'),'emom shows the squat');
  ok(/Heels Elevated Front Rack Squat[\s\S]{0,120}lb ea DBs/.test(emomOut),'emom squat shows a DB weight');
  ok(/Dumbbell RDL[\s\S]{0,120}lb ea DBs/.test(emomOut),'emom RDL shows a DB weight');
  ok(!/Feet Elevated Push-ups[\s\S]{0,120}lb ea DBs/.test(emomOut),'emom push-up shows no DB weight');
}
get('S.emomOpen=false');

// Pyramid ladder: a loaded ×2 substitute (pushdown / DB skull crushers) must
// carry a prescribed weight, scaled below the ordinary opener; bodyweight
// rungs carry none. Seed pushdown history so the anchor path is exercised.
S.logs.push({id:'Lpyr',date:new Date('2026-01-06T19:00:00').toISOString(),dayName:'Arms',isLunch:false,duration:30,
  exercises:[{id:'pushdown',name:'Rope Pushdown',muscle:'triceps',sets:mkSets(60,10,3)},
             {id:'skull_crushers',name:'DB Skull Crushers',muscle:'triceps',sets:mkSets(25,10,3)}],fatigue:3});
const pyrSkull=call("pyramidLoad({id:'skull_crushers',name:'DB Skull Crushers',muscle:'triceps',type:'isolation',eq:['dumbbells'],rMin:8,rMax:12,mult:2},6)",'pyramidLoad skull');
ok(pyrSkull&&pyrSkull.weight>0&&pyrSkull.weight<pyrSkull.opener,'pyramid skull crushers get a weight below the opener (got '+(pyrSkull&&pyrSkull.weight)+' vs opener '+(pyrSkull&&pyrSkull.opener)+')');
ok(pyrSkull&&pyrSkull.unit==='lb ea','pyramid skull weight is per-hand');
const pyrSkull10=call("pyramidLoad({id:'skull_crushers',name:'DB Skull Crushers',muscle:'triceps',type:'isolation',eq:['dumbbells'],rMin:8,rMax:12,mult:2},10)",'pyramidLoad skull peak10');
ok(pyrSkull10&&pyrSkull10.weight<=pyrSkull.weight,'a taller ladder prescribes no heavier (peak10 '+ (pyrSkull10&&pyrSkull10.weight)+' <= peak6 '+pyrSkull.weight+')');
const pyrPush=call("pyramidLoad({id:'pushdown',name:'Rope Pushdown',muscle:'triceps',type:'isolation',eq:['cables'],rMin:8,rMax:12,mult:2},6)",'pyramidLoad pushdown');
ok(pyrPush&&pyrPush.weight>0&&pyrPush.weight<pyrPush.opener&&pyrPush.unit==='lb','pyramid pushdown gets a stack weight below its opener');
ok(call("pyramidLoad({id:'bw_pushups',name:'Push-ups',muscle:'chest',type:'compound',eq:['bodyweight'],rMin:12,rMax:25,mult:3},6)",'pyramidLoad bw')===null,'bodyweight rung gets no weight');
get('S.pyramidOpen=true');
const pyrOut=call('pyramidHTML(todayDay())','pyramidHTML open');
if(pyrOut!==null){
  clean(pyrOut,'pyramidHTML open');
  ok(/lb( ea)?/.test(pyrOut)||pyrOut.includes('Dips'),'pyramid card shows a load for its loaded rung (or resolved to dips)');
}
get('S.pyramidOpen=false');

// ─── 2. The new Plan-screen cards, in every block state ───
clean(call('blockPlanHTML()','blockPlanHTML draft'),'blockPlanHTML (draft, not started)');
clean(call('stapleLockPlanHTML()','stapleLockPlanHTML'),'stapleLockPlanHTML');
ok(call('blockActive()','blockActive')===false,'a seeded draft block is NOT active');
ok(call('blockRoles()','blockRoles')===null,'no roles while the block is unstarted');
ok(call('getMRVLimits().shoulders.min','mrv base')===8,'unstarted block leaves bands untouched');

// Start it.
S.cfg.block.start='2026-01-05';S.cfg.block.on=true;
ok(call('blockActive()','blockActive2')===true,'a started block IS active');
ok(call('blockWeek()','blockWeek')===1,'blockWeek is 1-based');
ok(call('blockWeeksTotal()','blockWeeksTotal')>=12,'a 4-month block is at least 12 weeks');
const lim=call('getMRVLimits()','limits');
ok(lim.shoulders.min===13&&lim.shoulders.max===18,'emphasis raises the FLOOR only (shoulders 8-18 -> 13-18)');
ok(lim.back.min===17&&lim.back.max===22,'emphasis raises the FLOOR only (back 12-22 -> 17-22)');
ok(lim.biceps.min===3&&lim.biceps.max===6,'maintenance ceiling = the old floor (biceps 6-16 -> 3-6)');
ok(lim.triceps.min===3&&lim.triceps.max===6,'maintenance ceiling = the old floor (triceps 6-16 -> 3-6)');
ok(lim.legs.min===14&&lim.legs.max===24,'an unroled muscle is untouched');
Object.keys(lim).forEach(k=>ok(lim[k].min<=lim[k].max,'band not inverted: '+k));
clean(call('blockPlanHTML()','blockPlanHTML active'),'blockPlanHTML (active)');
clean(call('renderPlan()','renderPlan active block'),'renderPlan with an active block');
// Expiry.
S.cfg.block.start='2020-01-01';
ok(call('blockActive()','blockActive3')===false,'a lapsed block stops steering');
ok(call('blockExpired()','blockExpired')===true,'a lapsed block reports expired');
ok(call('getMRVLimits().biceps.max','mrv after expiry')===16,'bands return to base once a block lapses');
clean(call('blockPlanHTML()','blockPlanHTML expired'),'blockPlanHTML (expired)');
S.cfg.block.start='2026-01-05';
// Efficiency mode must not invert a band.
const savedAv=S.weekPlan.availability;
S.weekPlan.availability=(()=>{const av={};[1,2,3,4,5].forEach(d=>{av[d]={lunch:false,eve:{on:[1,3,5].includes(d),mins:60,loc:'ymca',equipment:'ymca'}};});av[6]={on:false};av[0]={on:false};return av;})();
const elim=call('getMRVLimits()','efficiency limits');
Object.keys(elim).forEach(k=>ok(elim[k].min<=elim[k].max,'efficiency band not inverted: '+k));
ok(elim.biceps.max===3,'efficiency + maintenance collapses the ceiling to the old floor');
// The too-thin-for-two-emphasis warning, which is the whole reason chest does
// not silently finish a block on zero sets.
// The daily max's extra sets cost a lift per evening; this block tests the WARNING
// logic against the base ledger, so zero that charge here and restore it after.
get('DAILY_MAX_EXTRA_MINS.evening=0,DAILY_MAX_EXTRA_MINS.lunch=0');
const thin3=call('weeklyLiftSlots(S.weekPlan.availability)','weeklyLiftSlots thin');
ok(thin3>0&&thin3<=4,'a 3-evening week has very few lift slots (got '+thin3+')');
ok(String(call('blockPlanHTML()','thin warn')).includes('leaves nothing for the others'),
   'a 2-muscle emphasis on a thin schedule shows the warning');
S.cfg.block.emphasis=['shoulders'];
// RDJ (2026-12-02): the 35-min cap thins the 3-evening week to 2 slots, so
// even a single emphasis muscle now trips the warning (2 < 4) — the warning
// is doing its job, the schedule genuinely has nothing left for the others.
ok(String(call('blockPlanHTML()','thin warn rdj')).includes('leaves nothing for the others'),
   'RDJ thins the 3-evening week to 2 slots, so even 1-muscle emphasis warns');
get('DAILY_MAX_EXTRA_MINS.evening=12,DAILY_MAX_EXTRA_MINS.lunch=2');
clean(call('blockPlanHTML()','blockPlanHTML thin'),'blockPlanHTML (thin schedule)');
S.cfg.block.emphasis=['shoulders','back'];
S.weekPlan.availability=savedAv;
// RDJ + the century host move: the full schedule holds 7 slots (was 8),
// still above the 6 a 2-muscle emphasis needs — no warning. Before the host
// move it read 5 and warned; moving the hundred to lunch restored the two
// evening sessions it had eaten.
ok(!String(call('blockPlanHTML()','thin warn full')).includes('leaves nothing for the others'),
   'the full schedule shows no thin warning');
S.cfg.block.emphasis=['shoulders'];
ok(!String(call('blockPlanHTML()','thin warn full 1')).includes('leaves nothing for the others'),
   'a 1-muscle emphasis still fits the RDJ full schedule');
S.cfg.block.emphasis=['shoulders','back'];
ok(call('weeklyLiftSlots(S.weekPlan.availability)','weeklyLiftSlots full')>=5,
   'the full schedule has room for a 2-muscle emphasis');

// ─── 2b. RDJ 35-minute rule ───
ok(call('rdj35On()','rdj35On')===true,'RDJ 35-minute rule defaults on');
ok(call('rdj35Cap(60)','rdj cap 60')===35,'RDJ caps a 60-min evening to 35');
ok(call('rdj35Cap(90)','rdj cap 90')===35,'RDJ caps a 90-min evening to 35');
ok(call('rdj35Cap(35)','rdj cap 35')===35,'a 35-min evening is already at the cap');
ok(call('eveningLifts(60,2,defaultAvailability(),"ymca")','rdj eve60')===call('eveningLifts(35,2,defaultAvailability(),"ymca")','rdj eve35'),'a 60-min evening prices exactly like a 35-min one while RDJ is on');
ok(call('eveningLifts(60,2,defaultAvailability(),"ymca")','rdj eve lifts')===2,'a capped evening holds 2 lifts');
const rdjPlan=call('sessionPlan({mins:35,dow:2,av:defaultAvailability(),isLunch:false,lifts:2})','rdj sessionPlan');
ok(rdjPlan&&rdjPlan.total<=35,'a 35-min evening session plan fits in 35 (got '+(rdjPlan&&rdjPlan.total)+')');
ok(rdjPlan&&!rdjPlan.items.some(i=>i.key==='dailymax'),'no daily-max extra sets on a 35-min evening');
ok(rdjPlan&&!rdjPlan.items.some(i=>i.key==='finisher'),'no finisher stacked on a 35-min evening');
ok(rdjPlan&&rdjPlan.items.some(i=>i.key==='prep'&&i.mins===4),'a 35-min evening uses the abbreviated 4-min prep');
ok(call('rdj35PlanHTML()','rdj card').includes('35'),'Plan screen shows the RDJ card');
ok(call("centuryHostFor(2,S.weekPlan.availability)",'rdj century host')==='lunch','RDJ moves the century to lunch on a lunch+evening day');
get('S.cfg.rdj35=false');
ok(call("centuryHostFor(2,S.weekPlan.availability)",'rdj off century host')==='eve','RDJ off: the century goes back to the evening');
get('S.cfg.rdj35=true');
ok(call('pyramidEveMins()','rdj pyramid mins')<=35,'the pyramid never prescribes on a capped night');
// Off lifts the CAP, not the box pricing: the 35-minute efficiency pricing
// keys off the box size, so a hand-picked 35 still fits 2 lifts with RDJ off
// (prep 4, no daily-max extra). What changes is that long evenings are long
// again — a 90-min evening buys 4 lifts, not the capped 2.
get('S.cfg.rdj35=false');
ok(call('eveningLifts(90,2,defaultAvailability(),"ymca")','rdj off eve90')>call('eveningLifts(35,2,defaultAvailability(),"ymca")','rdj off eve35'),'RDJ off: a 90-min evening buys more lifts than a 35-min one');
ok(call('eveningLifts(35,2,defaultAvailability(),"ymca")','rdj off eve35b')===2,'RDJ off: a hand-picked 35 still fits 2 lifts');
get('S.cfg.rdj35=true');

// ─── 3. Staple lock ───
ok(call('stapleLockOn()','stapleLockOn')===true,'staple lock defaults on');
ok(!call('blockStapleIds()','blockStapleIds early').has('squat'),'a fresh block has no staples yet — it re-establishes them');
S.cfg.block.start='2025-12-01';
const staples=call('blockStapleIds()','blockStapleIds');
ok(staples&&staples.has('squat'),'a movement logged 3x inside the block is a staple');
ok(staples&&!staples.has('bb_row'),'an unlogged movement is not a staple');
S.cfg.block.on=false;
ok(call('blockStapleIds()','no block').has('squat'),'with no block running the window is the whole recent log');
S.cfg.block.on=true;S.cfg.block.start='2026-01-05';
S.cfg.stapleLock=false;
ok(call('blockStapleIds()!==null','blockStapleIds off')===true,'staple lock stays on even with an old stapleLock:false');
S.cfg.stapleLock=true;

// ─── 4. Sequencing + tension ───
ok(call("[...SHORTENED_BIAS_IDS].every(id=>!LENGTHENED_PARTIAL_IDS.has(id))",'no contradiction')===true,
   'no id is classed both shortened and lengthened');
ok(call("lengthRank(exById('pushdown'))",'r1')===0,'pushdown ranks shortened');
ok(call("lengthRank(exById('incline_curl'))",'r2')===2,'incline curl ranks lengthened');
ok(call("lengthRank(exById('seated_cable_deadlift'))",'r3')===2,'a stretch-tagged movement ranks lengthened');
ok(call("lengthRank(exById('squat'))",'r4')===1,'a compound defaults to mid');
const seq=call(`(function(){
  const ids=['face_pulls','db_overhead_ext','pushdown','heavy_box_squat','db_row'];
  const exs=ids.map(id=>({...exById(id),sets:3}));
  flagFirstWorkingSet(exs);
  return exs.map(e=>e.id);
})()`,'sequencing');
ok(Array.isArray(seq)&&seq[0]==='heavy_box_squat','the heavy 1-5 lift leads the session');
ok(Array.isArray(seq)&&seq[seq.length-1]==='face_pulls','postural prehab closes the session');
ok(Array.isArray(seq)&&seq.indexOf('pushdown')<seq.indexOf('db_overhead_ext'),'within one muscle, shortened runs before lengthened');
ok(Array.isArray(seq)&&seq.length===5,'sequencing loses no exercises');
const seqAll=call(`(function(){
  const out=[];
  for(const d of (S.program.week||[])){
    if(!d||d.rest)continue;
    for(const s of [d,d.eveningSession]){
      if(!s||!s.exercises)continue;
      const c=s.exercises.map(e=>e.type);
      const lastC=c.lastIndexOf('compound'), firstNon=c.findIndex(t=>t!=='compound');
      out.push(firstNon===-1||lastC===-1||lastC<firstNon);
    }
  }
  return out;
})()`,'compound-first across the week');
ok(Array.isArray(seqAll)&&seqAll.every(Boolean),'every generated session runs compounds before accessories');
// The length/prehab ordering is a GUARANTEE, not a change: measured over 112
// generated sessions it never reorders one, because the generator's own slot
// order already happens to satisfy it. That is only worth anything if it is
// asserted — otherwise 'it never fires' and 'it is broken' look identical.
const inv=call(`(function(){
  const bad=[];
  for(const d of (S.program.week||[])){
    if(!d||d.rest)continue;
    for(const s of [d,d.eveningSession]){
      if(!s||!s.exercises)continue;
      const tail=s.exercises.filter(e=>e.type!=='compound');
      const pi=tail.findIndex(e=>PREHAB_FINISH_IDS.has(e.id));
      if(pi>=0&&pi!==tail.length-1)bad.push(s.name+': prehab not last');
      const byM={};
      tail.forEach(e=>{(byM[e.muscle]=byM[e.muscle]||[]).push(e);});
      Object.keys(byM).forEach(mm=>{
        const g=byM[mm].filter(e=>!PREHAB_FINISH_IDS.has(e.id)).map(lengthRank);
        for(let i=1;i<g.length;i++)if(g[i]<g[i-1])bad.push(s.name+': '+mm+' length order');
      });
    }
  }
  return bad;
})()`,'sequencing invariant');
ok(Array.isArray(inv)&&inv.length===0,'generated sessions satisfy the length/prehab ordering'+(inv&&inv.length?': '+inv.join(' | '):''));
['squat','pushdown','snap_down','wall_sit','heavy_box_squat'].forEach(id=>{
  const t=call("tensionNote(exById('"+id+"'))",'tensionNote '+id);
  ok(typeof t==='string','tensionNote returns a string for '+id);
  ok(!String(t).includes('undefined'),'tensionNote clean for '+id);
});
ok(call("tensionNote(exById('snap_down'))",'t1').includes('SPEED'),'speed-tagged work gets the speed line, not a tempo');
ok(call("tensionNote(exById('heavy_box_squat'))",'t2').includes('BAR SPEED'),'the heavy 1-5 tier gets the reserve line');
ok(call("tensionNote(exById('wall_sit'))",'t3')==='','a timed hold gets no tempo line');
ok(call("tensionNote(exById('pushdown'))",'t4').includes('take it to failure'),'hypertrophy work gets the tension line (failure, cable)');
ok(call("tensionNote(EX.find(e=>e.eq&&e.eq.length===1&&e.eq[0]==='barbell'&&!(e.tags||[]).includes('strength')&&!e.noWeight&&e.muscle!=='core'))",'t4b').includes('unless someone is spotting'),'pin-risk barbell lift stays 1 short without a spotter');
ok(call("tensionNote(exById('pullups'))",'t5')==='','bodyweight work gets no tempo line');
ok(call("tensionNote(exById('crunches'))",'t6')==='','core work gets no tempo line');
// stretchRot is seeded off Date.now(), so walk 60 days to cover every rotation offset.
const bosuIn=(k)=>call(`(function(){const real=Date.now;try{return Array.from({length:60},(_,d)=>{Date.now=()=>real()+d*864e5;return prepPlan({isLegDay:true,equip:EQUIPMENT_PRESETS['${k}'].equipment});}).some(p=>JSON.stringify(p).includes('Balance Lunges'));}finally{Date.now=real;}})()`,'bosu '+k);
ok(bosuIn('ymca'),'Balance Lunges can appear at the YMCA (has a Bosu)');
ok(!bosuIn('apartment_gym'),'Balance Lunges never appear without a Bosu');
clean(call("TENSION_ROW(exById('pushdown'))",'TENSION_ROW'),'TENSION_ROW');
ok(call("TENSION_ROW(exById('wall_sit'))",'TENSION_ROW empty')==='','TENSION_ROW empty when there is no note');

// ─── 5. New movements resolve everywhere ───
['incline_machine_press','reverse_curl','forearm_curl','seated_cable_deadlift'].forEach(id=>{
  const def=call("exById('"+id+"')",'exById '+id);
  ok(!!def,'exById resolves '+id);
  if(!def)return;
  clean(call("cueBlockHTML(exById('"+id+"'),'#fff')",'cue '+id),'cueBlockHTML '+id);
  const est=call("estimateStartingWeight('"+id+"',S.logs,MOVEMENT_CLASS)",'est '+id);
  ok(est&&typeof est.weight==='number'&&!isNaN(est.weight),'estimateStartingWeight works for '+id);
  ok(call("!!resolveEx("+JSON.stringify(def.name)+")",'resolveEx '+id),'resolveEx finds '+id+' by name');
});
ok(call("EX.findIndex(e=>e.id==='incline_machine_press')<EX.findIndex(e=>e.id==='flat_db_press')",'order'),
   'incline machine press is ordered before both flat variants');
ok(call("legAutoOK(exById('seated_cable_deadlift'))",'legAutoOK')===false,
   'seated cable deadlift stays out of auto-generation');
// Cue splitting must stay lossless over the whole database after the cue edits.
const lossless=call(`(function(){
  const bad=[];
  [...EX].forEach(e=>{
    if(!e.cue)return;
    const b=cueBullets(e.cue);
    const joined=b.join(' ').replace(/\\s+/g,' ').trim();
    const orig=e.cue.replace(/\\s+/g,' ').trim();
    if(joined!==orig)bad.push(e.id);
  });
  return bad;
})()`,'cue sweep');
ok(Array.isArray(lossless)&&lossless.length===0,'cue bullet split is lossless over every EX entry'+(lossless&&lossless.length?' ('+lossless.join(',')+')':''));

// ─── 6. Strength-trend monitor ───
simNowMs=Date.parse('2026-01-07T18:00:00');
const drops=call('strengthTrendDrops()','strengthTrendDrops');
ok(Array.isArray(drops),'strengthTrendDrops returns an array');
ok(drops.length===2,'two corroborating movements are reported (got '+(drops&&drops.length)+')');
ok(drops.every(d=>d.pct>0&&d.name&&!/undefined/.test(d.name)),'each drop names a real movement and a positive %');
const adv=call('getRecoveryAdvisories()','getRecoveryAdvisories');
ok(Array.isArray(adv)&&adv.some(a=>/Strength is down/.test(a)),'the drop reaches the advisory banner');
adv.forEach((a,i)=>clean(a,'advisory '+i));
// Corroboration rule: one movement alone must stay silent.
const savedLogs=S.logs.slice();
S.logs=S.logs.map(l=>({...l,exercises:l.exercises.filter(e=>e.id==='squat')}));
ok(call('strengthTrendDrops()','solo').length===0,'a single lift down is NOT reported');
S.logs=savedLogs;
// A long gap is detraining, not fatigue.
const gapLogs=S.logs.map((l,i)=>i===2?{...l,date:new Date('2026-01-07T18:00:00').toISOString()}:{...l,date:new Date('2025-10-0'+(i+1)+'T18:00:00').toISOString()});
const realLogs=S.logs;S.logs=gapLogs;
ok(call('strengthTrendDrops()','gap').length===0,'a drop after a long layoff is not reported as fatigue');
S.logs=realLogs;

// ─── 7. Density structure ───
ok(call("CUSTOM_STRUCTURES.some(s=>s.key==='density')",'density listed'),'density is a custom structure');
clean(call("CUSTOM_STRUCTURES.map(s=>s.label+' '+s.sub).join(' ')",'structure labels'),'custom structure labels');
S.active={density:true};
clean(call('densityBannerHTML()','densityBanner'),'densityBannerHTML');
ok(call('densityBannerHTML()','db').includes('10'),'the density banner names the set count');
S.active=null;
ok(call("(function(){S.customSession={name:'D',mins:60,dow:3,equipmentKey:'ymca',isLunch:false,structure:'density',exercises:[{name:'Incline DB Press',sets:3}]};startCustomWorkout();const r=S.active&&S.active.exercises[0].sets;const d=S.active&&S.active.density;S.active=null;S.view='dash';return r===DENSITY_SETS&&d===true;})()",'density start'),
   'starting a density session forces 10 sets and flags the banner');

// ─── 8. The workout screen ───
S.view='dash';
const day=(S.program.week||[]).find(d=>d&&!d.rest&&d.exercises&&d.exercises.length);
ok(!!day,'the generated week has a liftable day');
if(day){
  call("startWorkout(S.program.week.find(d=>d&&!d.rest&&d.exercises&&d.exercises.length),'lunch')",'startWorkout');
  const w=call('renderWorkout()','renderWorkout');
  clean(w,'renderWorkout');
  ok(typeof w==='string'&&w.includes("class='view'"),'the workout screen keeps class="view"');
  ok(typeof w==='string'&&!w.includes("class='view rag"),'the workout screen still opts out of the rag layer');
  const wantT=call("tensionNote(S.active.exercises[S.active.exIdx||0])!==''",'wantT');
  ok(typeof w==='string'&&w.includes('Tension:')===wantT,'the tension line renders exactly when the current lift has one');
  // Every exercise index, so a bad template literal deeper in the list is caught.
  const n=(get('S.active')||{}).exercises.length;
  for(let i=0;i<n;i++){
    get('S.active.exIdx='+i);
    clean(call('renderWorkout()','renderWorkout ex'+i),'renderWorkout at exercise '+i);
  }
  get('S.active.exIdx=0');
  // Paired mode, since sequencing now reorders before pairSession runs.
  S.cfg.pairedSets=true;
  call("(function(){const d=S.program.week.find(x=>x&&!x.rest&&x.exercises&&x.exercises.length);S.active=null;startWorkout(d,'lunch');})()",'paired start');
  clean(call('renderWorkout()','renderWorkout paired'),'renderWorkout with paired sets on');
  S.cfg.pairedSets=false;
  // A1/A2: the partner is part of THIS station, so Next Up, Next and Skip all
  // step past it. Fabricate a 3-lift session with lifts 0+1 paired.
  call("(function(){const d=S.program.week.find(x=>x&&!x.rest&&x.exercises&&x.exercises.length);S.active=null;startWorkout(d,'eve');const e=S.active.exercises;while(e.length<3)e.push({...e[0],id:'x'+e.length,name:'Filler '+e.length,done:[],pairId:null,pairPos:null});e.forEach(x=>{delete x.pairId;delete x.pairPos;});e[0].pairId='A';e[0].pairPos=1;e[1].pairId='A';e[1].pairPos=2;S.active.exIdx=0;})()",'pair fab');
  ok(call('nextStationIdx(0)','ns0')===2,'next station after an A1/A2 pair skips the partner');
  ok(call('nextStationIdx(2)','ns2')===3,'next station after a straight lift is the next index');
  const pw=call('renderWorkout()','renderWorkout pair');
  clean(pw,'renderWorkout on a pair');
  const names=get('S.active.exercises.map(e=>e.name)');
  const nu=pw.slice(pw.indexOf('Next Up'));
  ok(pw.includes('Next Up')&&nu.includes(names[2])&&!nu.slice(0,600).includes('>'+names[1]+'<'),'Next Up on A1 names the next station, not A2');
  S.active=null;
}
// ─── Daily max (2026-10-14) ───
ok(call("dailyMaxCycleWeek('2026-10-12')",'cw0')===0&&call("dailyMaxCycleWeek('2026-11-09')",'cw4')===4&&call("dailyMaxCycleWeek('2026-11-16')",'cw5')===0,'daily max cycles 4 on / 1 off from the anchor Monday');
ok(call("dailyMaxMode('2026-11-10')",'deload')==='off','week 5 of the cycle is a deload');
(function(){
  const mk="[{id:'bb_row',name:'Row',muscle:'back',type:'compound',eq:['barbell'],sets:3,tags:['horizontal']},{id:'flat_db_press',name:'Flat DB',muscle:'chest',type:'compound',eq:['dumbbells'],sets:3,tags:[]},{id:'crunches',name:'Crunch',muscle:'core',type:'isolation',eq:['bodyweight'],sets:3,tags:['flexion']}]";
  const eq="EQUIPMENT_PRESETS.ymca.equipment";
  const r=call(`(function(){const e=${mk};applyDailyMax(e,{dateStr:'2026-10-14',isLunch:false,equip:${eq},lockedMuscles:new Set()});flagFirstWorkingSet(e);return e.map(x=>x.id+':'+(x.dailyMax||'')+':'+x.sets).join(',');})()`,'press');
  ok(/^floor_press:press:6,/.test(r)&&r.includes('bb_row'),'non-leg evening: floor press max replaces the chest compound, leads, max + 5 (got '+r+')');
  const rl=call(`(function(){const e=${mk};applyDailyMax(e,{dateStr:'2026-10-14',isLunch:true,equip:${eq},lockedMuscles:new Set()});return e.find(x=>x.dailyMax).sets;})()`,'lunch');
  ok(rl===4,'lunch daily max is max + 3');
  const rc=call(`(function(){const e=${mk};applyDailyMax(e,{dateStr:'2026-10-14',isLunch:false,equip:${eq},lockedMuscles:new Set(['chest'])});return e.some(x=>x.dailyMax);})()`,'chest locked');
  ok(rc===false,'no press max while chest is inside its 48h window');
  const rb=call(`(function(){const e=[${mk}[0],${mk}[2]];applyDailyMax(e,{dateStr:'2026-10-14',isLunch:false,equip:${eq},lockedMuscles:new Set()});return e.map(x=>x.id).join(',');})()`,'back kept');
  ok(rb==='bb_row,crunches','the press never takes a back slot');
  const rleg=call(`(function(){const e=[{...exById('heavy_box_squat'),sets:3},${mk}[1]];applyDailyMax(e,{dateStr:'2026-10-14',isLunch:false,equip:${eq},lockedMuscles:new Set()});return e.map(x=>x.id+':'+(x.dailyMax||'')).join(',');})()`,'legs');
  ok(rleg.startsWith('heavy_trap_bar:legs')&&!rleg.includes(':press'),'recovered legs: the heavy strength slot becomes the trap bar max (got '+rleg+')');
  const rnob=call(`(function(){const e=[{...exById('heavy_box_squat'),sets:3}];applyDailyMax(e,{dateStr:'2026-10-14',isLunch:false,equip:EQUIPMENT_PRESETS.bodyweight.equipment,lockedMuscles:new Set()});return e[0].id;})()`,'no barbell');
  ok(rnob==='heavy_box_squat','with no allowed max lift the slot keeps its own movement');
  get("S.dmShoulderLog={'2026-10-14':true}");
  ok(call("dailyMaxMode('2026-10-18')",'hurt')==='legs'&&call("dailyMaxMode('2026-10-21')",'hurt2')==='on','shoulder hurt pulls the press for 7 days, then it returns');
  const rh=call(`(function(){const e=${mk};applyDailyMax(e,{dateStr:'2026-10-16',isLunch:false,equip:${eq},lockedMuscles:new Set()});return e.some(x=>x.dailyMax);})()`,'hurt press');
  ok(rh===false,'no press max while the shoulder flag is active');
  get("S.dmShoulderLog={}");
  const h=call("dailyMaxHTML(makeDailyMax(exById('floor_press'),'press',false))",'dmhtml');
  clean(h,'dailyMaxHTML');
  ok(h.includes('Daily max')&&h.includes('dm-shoulder-hurt')&&h.includes('5 × 2–3'),'floor press card shows the protocol and the shoulder-hurt button');
  ok(!call("dailyMaxHTML(makeDailyMax(exById('heavy_trap_bar'),'legs',false))",'dmleg').includes('dm-shoulder-hurt'),'trap bar card has no shoulder button');
  ok((function(){const off=call("dailyMaxMode(weekDateForDow(3))",'m3')==='off';return call("dailyMaxExtraMins(3,false)",'xm')===(off?0:12)&&call("dailyMaxExtraMins(3,true)",'xl')===(off?0:2);})(),'ledgers charge the extra heavy sets');
})();
// Left IT band block: fixed, every session, and the lunch warm-up still fits.
['lunch','evening'].forEach(k=>{
  const p=call(`prepPlan({isLunch:${k==='lunch'},isLegDay:true,hipCaution:true,shoulderCaution:true,equip:EQUIPMENT_PRESETS.ymca.equipment})`,'prep '+k);
  ok(JSON.stringify(p).includes('Standing IT Band Lean'),'IT band block is in the '+k+' warm-up');
  const secs=call(`(function(){const p=prepPlan({isLunch:${k==='lunch'},isLegDay:true,hipCaution:true,shoulderCaution:true,equip:EQUIPMENT_PRESETS.ymca.equipment});return p.blocks?p.blocks.reduce((a,b)=>a+b.items.reduce((x,it)=>x+prepItemSecs(it),0),0):-1})()`,'secs '+k);
  console.log('    '+k+' prep secs',secs,'cap',call(`PREP_BUDGET_MINS.${k}*60`,'cap'));
});
// Bounce isos: leg days only, and every hold actually gets dealt across two weeks
// at the realistic (hip+shoulder caution) budget — a block the cap always starves
// would look fine in a syntax check.
['lunch','evening'].forEach(k=>{
  const r=call(`(function(){const real=Date.now;try{const seen=new Set();let days=0;for(let d=0;d<14;d++){Date.now=()=>real()+d*864e5;const p=prepPlan({isLunch:${k==='lunch'},isLegDay:true,hipCaution:true,shoulderCaution:true,equip:EQUIPMENT_PRESETS.ymca.equipment});const b=p.blocks.find(b=>b.key==='bounceiso');if(b){days++;b.items.forEach(it=>seen.add(it.n));}}return{days,seen:seen.size,total:BOUNCE_ISO_POOL.length,missing:BOUNCE_ISO_POOL.map(i=>i.n).filter(n=>!seen.has(n)).join(', ')};}finally{Date.now=real;}})()`,'bounce '+k);
  console.log('    '+k+' bounce isos: on',r.days,'of 14 leg days,',r.seen,'of',r.total,'holds dealt',r.missing?'(never: '+r.missing+')':'');
  ok(r.days>0,'bounce isos land in the '+k+' leg-day warm-up');
});
ok(!JSON.stringify(call(`prepPlan({isLunch:false,isLegDay:false,equip:EQUIPMENT_PRESETS.ymca.equipment})`,'bounce desk')).includes('bounceiso'),'bounce isos stay off non-leg days');
// Mobility picks: every session, all four dealt across two weeks on both day
// types and both budgets (needs a dumbbell gym — two of the four carry eq).
[['lunch',true],['lunch',false],['evening',true],['evening',false]].forEach(([k,leg])=>{
  const r=call(`(function(){const real=Date.now;try{const seen=new Set();let days=0;for(let d=0;d<14;d++){Date.now=()=>real()+d*864e5;const p=prepPlan({isLunch:${k==='lunch'},isLegDay:${leg},hipCaution:true,shoulderCaution:true,equip:EQUIPMENT_PRESETS.ymca.equipment});const b=p.blocks.find(b=>b.key==='mobpicks');if(b){days++;b.items.forEach(it=>seen.add(it.n));}}return{days,missing:MOBILITY_PICKS_POOL.map(i=>i.n).filter(n=>!seen.has(n)).join(', ')};}finally{Date.now=real;}})()`,'mob '+k+leg);
  console.log('    '+k+(leg?' leg':' desk')+' mobility picks: on',r.days,'of 14 days',r.missing?'(never: '+r.missing+')':'(all 4 dealt)');
  // Lunch is the exception: the 6-min cap is spent on the leg blocks and (desk
  // days) the PT block, which ranks ahead at lunch, so full coverage is evenings.
  ok(r.days>0&&(!r.missing||k==='lunch'),'every mobility pick lands in the '+k+(leg?' leg':' desk')+' warm-up');
});
// Sprint hips: leg days only; all six cycle through the 15-min evening.
(function(){
  const r=call(`(function(){const real=Date.now;try{const seen=new Set();let days=0;for(let d=0;d<14;d++){Date.now=()=>real()+d*864e5;const p=prepPlan({isLunch:false,isLegDay:true,hipCaution:true,shoulderCaution:true,equip:EQUIPMENT_PRESETS.ymca.equipment});const b=p.blocks.find(b=>b.key==='sprinthips');if(b){days++;b.items.forEach(it=>seen.add(it.n));}}return{days,missing:SPRINT_HIP_POOL.map(i=>i.n).filter(n=>!seen.has(n)).join(', ')};}finally{Date.now=real;}})()`,'sprint');
  console.log('    evening sprint hips: on',r.days,'of 14 leg days',r.missing?'(never: '+r.missing+')':'(all dealt)');
  ok(r.days===14&&!r.missing,'every sprint-hip move lands in the evening leg warm-up');
  ok(!JSON.stringify(call(`prepPlan({isLunch:false,isLegDay:false,equip:EQUIPMENT_PRESETS.ymca.equipment})`,'sprint desk')).includes('sprinthips'),'sprint hips stay off non-leg days');
  ok(call('PREP_BUDGET_MINS.evening','cap')===15,'evening prep cap is 15');
})();
// Shoulder rehab is a daily home card, not a warm-up block (see SHOULDER_REHAB_POOL).
(function(){
  const was=call('S.cfg.shoulderCaution','sc');
  get('S.cfg.shoulderCaution=true');
  const on=call('dailySpineHTML()','rehab card on');clean(on,'shoulder rehab card');
  ok(on.includes('Left Shoulder Rehab')&&on.includes('Side-Lying External Rotation')&&on.includes('3/10'),'shoulder rehab card shows all six and the pain rule');
  get('S.cfg.shoulderCaution=false');
  ok(!call('dailySpineHTML()','rehab card off').includes('Left Shoulder Rehab'),'shoulder rehab card hidden when shoulder caution is off');
  get('S.cfg.shoulderCaution='+JSON.stringify(was));
  ok(!JSON.stringify(call(`prepPlan({isLunch:true,isLegDay:false,shoulderCaution:true,equip:EQUIPMENT_PRESETS.ymca.equipment})`,'rehab prep')).includes('Side-Lying External Rotation'),'shoulder rehab stays out of the warm-up budget');
})();
// PT week complete → shoulder rehab takes the PT Hip slot; not before.
(function(){
  const base='isLegDay:false,hipCaution:true,shoulderCaution:true,equip:EQUIPMENT_PRESETS.ymca.equipment';
  ['lunch','evening'].forEach(k=>{
    const L=k==='lunch';
    const off=JSON.stringify(call(`prepPlan({isLunch:${L},${base},ptWeekDone:false})`,'pt open '+k));
    ok(off.includes('pthip')&&!off.includes('shoulderrehab'),'PT not done: PT Hip block, no shoulder rehab ('+k+')');
    const on=call(`prepPlan({isLunch:${L},${base},ptWeekDone:true})`,'pt done '+k);
    const b=on.blocks.find(b=>b.key==='shoulderrehab');
    ok(b&&!on.blocks.some(b=>b.key==='pthip'),'PT done: shoulder rehab replaces the PT Hip block ('+k+')');
    ok(b&&b.items.every(it=>call(`prepItemSecs(${JSON.stringify(it)})`,'secs')>=50),'warm-up rehab items are priced from their reps ('+k+')');
    ok(on.secs<=call(`PREP_BUDGET_MINS.${k}*60`,'cap'),'swap stays inside the '+k+' cap');
    // all six cycle through in two weeks
    const miss=call(`(function(){const real=Date.now;try{const seen=new Set();for(let d=0;d<14;d++){Date.now=()=>real()+d*864e5;const p=prepPlan({isLunch:${L},${base},ptWeekDone:true});(p.blocks.find(b=>b.key==='shoulderrehab')||{items:[]}).items.forEach(it=>seen.add(it.n));}return SHOULDER_REHAB_POOL.map(i=>i.n).filter(n=>!seen.has(n)).join(', ');}finally{Date.now=real;}})()`,'rehab cycle '+k);
    console.log('    '+k+' desk, PT done: shoulder rehab '+(miss?'never: '+miss:'all 6 dealt in 14 days'));
  });
  ok(call(`prepPlan({isLunch:false,isLegDay:false,shoulderCaution:false,ptWeekDone:true,equip:EQUIPMENT_PRESETS.ymca.equipment})`,'sc off').blocks.some(b=>b.key==='pthip'),'shoulder caution off: PT Hip block stays');
  ok(typeof call('ptWeekComplete()','pwc')==='boolean','ptWeekComplete runs');
})();
// ptWeekComplete counts only the 3x/week moves; the daily stretches don't block it.
(function(){
  const saved=JSON.stringify(call('S.ptLog||{}','ptlog'));
  get('S.ptLog={}');
  ok(call('ptWeekComplete()','pwc0')===false,'PT 3x/week moves not logged: no swap');
  const mon=call('thisMonday()','mon');
  get(`PT_PRESCRIBED.filter(e=>e.weeklyFreq<7).forEach(e=>{S.ptLog[ptLogKey(e.id,'${mon}')]=e.weeklyFreq;})`);
  ok(call('ptWeekComplete()','pwc1')===true,'3x/week moves done, daily stretches not: swap on');
  get('S.ptLog='+saved);
})();
// Who pays when a block is added: items dealt per block over 14 days. The prep
// budget is zero-sum, so read this line before and after any pool/block change.
[['lunch',true],['evening',true],['lunch',false],['evening',false]].forEach(([k,leg])=>{
  const r=call(`(function(){const real=Date.now;try{const c={};for(let d=0;d<14;d++){Date.now=()=>real()+d*864e5;prepPlan({isLunch:${k==='lunch'},isLegDay:${leg},hipCaution:true,shoulderCaution:true,equip:EQUIPMENT_PRESETS.ymca.equipment}).blocks.forEach(b=>{c[b.key]=(c[b.key]||0)+b.items.length;});}return Object.entries(c).map(([k,v])=>k+'='+v).join(' ');}finally{Date.now=real;}})()`,'dealt '+k+leg);
  console.log('    dealt/14d '+k+(leg?' leg ':' desk')+': '+r);
});
// PT in the time plan: today's owed PT is a line in sessionPlan, sheds after the
// spine holds, never changes the lift count, and drops off once logged.
(function(){
  const plan=(mins,dow)=>call(`sessionPlan({mins:${mins},dow:${dow},av:S.weekPlan&&S.weekPlan.availability,equipmentKey:'ymca',isLunch:false,lifts:2})`,'pt plan');
  const today=call('todayDow()','dow');
  call('S.ptLog={}','reset');
  const owedMins=call('ptMinsToday()','pt mins');
  const p=plan(120,today),pt=p.items.find(i=>i.key==='pt');
  console.log('    PT owed today:',owedMins,'min');
  ok(owedMins>0&&pt&&!pt.deferred&&pt.mins===owedMins,'owed PT is a kept line in a long session');
  ok(!plan(120,(today+1)%7).items.some(i=>i.key==='pt'),'PT is only priced on today');
  const tight=plan(45,today);
  const sp=tight.items.find(i=>i.key==='spine'),tp=tight.items.find(i=>i.key==='pt');
  ok(!tp||!tp.deferred||(sp&&sp.deferred),'PT sheds only after the spine holds');
  ok(call(`eveningLifts(60,${today},S.weekPlan&&S.weekPlan.availability,'ymca')`,'el')===call(`(function(){const s=ptMinsToday;ptMinsToday=()=>0;try{return eveningLifts(60,${today},S.weekPlan&&S.weekPlan.availability,'ymca')}finally{ptMinsToday=s}})()`,'el0'),'PT never changes the lift count');
  call(`PT_PRESCRIBED.forEach(ex=>{for(let i=0;i<7;i++)S.ptLog[ptLogKey(ex.id,todayStr())]=(S.ptLog[ptLogKey(ex.id,todayStr())]||0)+1})`,'log all');
  ok(!plan(120,today).items.some(i=>i.key==='pt'),'logged PT drops off the clock');
  call('S.ptLog={}','reset2');
})();

// Auto training blocks (2026-11-05): first block = Ronnie, rollover never repeats,
// 3 months, ending by hand turns auto off.
console.log('  auto blocks');
(function(){
  const saved=call('JSON.stringify({b:S.cfg.block||null,a:S.cfg.blockAuto})','save');
  call('S.cfg.block=null;delete S.cfg.blockAuto','reset');
  ok(call('blockAutoTick()','tick1')===true&&call('blockActive()','act'),'auto starts a block when none runs');
  const e1=call('S.cfg.block.emphasis.join()','e1');
  ok(call('S.cfg.block.months','mo')===3,'auto block is 3 months');
  ok(/back/.test(e1),'first auto block is the Ronnie preset ('+e1+')');
  ok(call('blockAutoTick()','tick2')===false,'no restart while a block runs');
  call("S.cfg.block.start=localDateStr(new Date(Date.now()-100*864e5))",'age');
  ok(call('blockAutoTick()','tick3')===true,'rolls over when the block ends');
  const e2=call('S.cfg.block.emphasis.join()','e2');
  ok(e2&&!e1.split(',').some(m=>e2.split(',').includes(m)),'next block pushes different muscles ('+e1+' -> '+e2+')');
  ok(call('S.cfg.block.history.length','h')===1,'ended block is kept in history');
  S.view='plan';clean(call('blockPlanHTML()','bp'),'block card with auto on');
  ok(call('blockPlanHTML()','bp2').includes('Auto:'),'card says auto is on');
  call('S.cfg.blockAuto=false;S.cfg.block.on=false','off');
  ok(call('blockAutoTick()','tick4')===false,'auto off never starts a block');
  ok(call('blockPlanHTML()','bp3').includes('Automate it'),'card offers automation when off');
  call('(function(o){S.cfg.block=o.b;if(o.a===undefined)delete S.cfg.blockAuto;else S.cfg.blockAuto=o.a;})('+saved+')','restore');
})();
// Log edit labels timed sets in seconds, the way the in-session form does
// (2026-12-15): a 30s hold read as "30 reps" in the edit screen.
(function(){
  S.editLogDraft={id:'LE1',date:new Date('2026-01-06T18:00:00').toISOString(),dayName:'Edit test',duration:30,exercises:[
    {id:'board_pu_hold',name:'Push-up Board: Halfway Hold',muscle:'chest',sets:[{weight:0,reps:30}]},
    {id:'farmers_carry',name:'Farmers Carry',muscle:'back',sets:[{weight:45,reps:60}]},
    {id:'squat',name:'Barbell Back Squat',muscle:'legs',sets:[{weight:225,reps:5}]}]};
  const out=call('renderLogEdit()','renderLogEdit');
  if(out!==null){
    clean(out,'renderLogEdit');
    const t=out.split("<div class='sets-hdr'").slice(1);
    ok(t.length===3,'log edit renders three set tables');
    ok(t.length===3&&/<div class='sh'>Sec<\/div>/.test(t[0])&&/placeholder='sec'/.test(t[0])&&/max='600'/.test(t[0]),'log edit: an unloaded hold reads Sec');
    ok(t.length===3&&/Weight<\/div><div class='sh'>Sec<\/div>/.test(t[1])&&/placeholder='sec'/.test(t[1]),'log edit: a loaded carry reads Weight + Sec');
    ok(t.length===3&&/Weight<\/div><div class='sh'>Reps<\/div>/.test(t[2])&&/placeholder='reps'/.test(t[2])&&/max='50'/.test(t[2]),'log edit: a lift still reads Reps');
  }
  S.editLogDraft=null;
})();
// Two workouts on the same day both show in the week view (2026-12-17).
(function(){
  const before=S.logs;
  const mk=(id,h,name,ex)=>({id,date:new Date('2026-01-05T'+h+':00:00').toISOString(),dayName:name,duration:30,exercises:[{id:ex,name:ex==='squat'?'Barbell Back Squat':'Incline DB Press',muscle:'legs',sets:[{weight:100,reps:5}]}]});
  S.logs=(before||[]).concat([mk('SD1','07','SameDayAM','squat'),mk('SD2','18','SameDayPM','incline_db')]);
  const out=call('renderProgram()','renderProgram same-day');
  if(out!==null){
    ok(/SameDayAM/.test(out)&&/SameDayPM/.test(out),'program week: both same-day workouts show');
    ok(/Incline DB Press/.test(out)&&/Barbell Back Squat/.test(out),'program week: both same-day exercise lists show');
  }
  S.logs=before;
})();
// ─── Henry bodyweight family (2026-12-18, muse-inbox #33) ───
// Reachability, not just rendering: each of the three sessions PRESCRIBED, then
// offered-not-prescribed (RDJ box), hip-caution-gated, Century-day-blocked,
// YMCA, lunch-only and another-benchmark-owns-the-night — plus the handler path
// (session pick, typed score, Log it) through to the log, MRV and leg recovery.
(function(){
  const has=n=>{try{return get('typeof '+n)==='function';}catch(e){return false;}};
  ok(has('henryGate')&&has('henryHTML')&&has('henryExercises'),'henry: functions exist');
  if(!has('henryGate'))return;
  const L=sandbox.__docListeners||{};
  const click=(action,data)=>{const btn={dataset:{action,...(data||{})}};(L.click||[]).forEach(fn=>fn({target:{closest:()=>btn}}));};
  const type=(field,value)=>{const t={dataset:{henryField:field},value:String(value)};(L.input||[]).forEach(fn=>fn({target:t}));(L.change||[]).forEach(fn=>fn({target:t}));};
  ok((L.click||[]).length>0&&(L.input||[]).length>0,'henry: click/input listeners captured');
  const savedLogs=S.logs.slice(),savedProgram=S.program,savedWeek=S.program.week[3],savedCfg=JSON.stringify(S.cfg);
  get('__origCenturyDows=centuryDows');
  const noCentury=()=>get('centuryDows=function(){return [];}');
  noCentury();
  const iso=d=>new Date(d+'T18:00:00').toISOString();
  // Cindy, EMOM and the Combat Test logged recently, so none is DUE and none owns tonight.
  const recentBenchmarks=[
    {id:'HB1',date:iso('2026-01-02'),dayName:'Cindy',cindy:true,cindyRounds:12,duration:20,exercises:[]},
    {id:'HB2',date:iso('2026-01-03'),dayName:'EMOM',emom:true,emomRounds:5,duration:20,exercises:[]},
    {id:'HB3',date:iso('2026-01-04'),dayName:'Combat',combatTest:true,ctEvents:7,ctComplete:true,duration:30,timedMins:30,exercises:[]},
  ];
  const prior=sess=>({id:'HP',date:iso('2025-12-28'),dayName:'Henry',henry:true,henrySession:sess,henryScore:{},henryVariants:{},duration:30,exercises:[]});
  const eve=(mins,key)=>({name:'Chest',desc:'',isLunch:true,exercises:[],eveningSession:{name:'Back',mins,equipmentKey:key,exercises:[]}});
  const setup=(o)=>{
    S.logs=savedLogs.concat(recentBenchmarks,o.prior?[prior(o.prior)]:[]).sort((x,y)=>x.date<y.date?-1:1);
    S.program.week[3]=o.day;S.henry=null;S.henryOpen=false;
  };
  // 1) Each session PRESCRIBED in turn, by rotation.
  [['full','upper'],['upper','lower'],['lower','full']].forEach(([prev,next])=>{
    setup({prior:prev,day:eve(60,'apartment_gym')});
    const g=call('henryGate()','henryGate '+next);
    ok(g&&g.rx&&g.rx.session===next,'henry: '+next+' is PRESCRIBED after '+prev+' (why: '+(g&&g.why)+')');
    const out=call('henryHTML(todayDay())','henryHTML rx '+next);
    if(out!==null){clean(out,'henryHTML rx '+next);ok(/Tonight's call/.test(out)&&out.includes(call('HENRY_SESSIONS.'+next+'.label','lbl')),'henry: '+next+' card is expanded with the call');}
    ok(call('emomPrescription()','emom')===null&&call('cindyPrescription()','cindy')===null,'henry: no other benchmark claims that night');
  });
  // Never with no history → Upper.
  setup({day:eve(60,'apartment_gym')});
  ok(call('henryGate().rx.session','first')==='upper','henry: first ever session is Upper');
  // 2) OFFERED, not prescribed: the RDJ 35-minute box.
  setup({day:eve(35,'apartment_gym')});
  let g=call('henryGate()','gate rdj');
  ok(g&&!g.rx&&/RDJ/.test(g.why),'henry: 35-min evening is not prescribed, and says RDJ ('+(g&&g.why)+')');
  let out=call('henryHTML(todayDay())','henryHTML collapsed');
  if(out!==null){clean(out,'henryHTML collapsed');ok(/Henry Bodyweight/.test(out)&&/henry-toggle/.test(out)&&!/Tonight's call/.test(out),'henry: collapsed offer card');}
  S.henryOpen=true;
  out=call('henryHTML(todayDay())','henryHTML open not-rx');
  if(out!==null){clean(out,'henryHTML open not-rx');ok(/Not prescribed tonight/.test(out)&&/RDJ/.test(out),'henry: open card says why not');}
  // With RDJ on, generated evenings really are 35 (so the RDJ case is the live default).
  ok(call('genProgram(S.cfg,S.weekPlan.availability,S.logs).week.filter(d=>d&&d.eveningSession).every(d=>d.eveningSession.mins<=35)','rdj mins')===true,'henry: RDJ on caps generated evenings at 35');
  // 3) Century day, YMCA, lunch-only, another benchmark.
  setup({prior:'full',day:eve(60,'apartment_gym')});
  get('centuryDows=function(){return [todayDow()];}');
  g=call('henryGate()','gate century');ok(g&&!g.rx&&/Century/.test(g.why),'henry: blocked on a Century day');
  noCentury();
  setup({prior:'full',day:eve(60,'ymca')});
  g=call('henryGate()','gate ymca');ok(g&&!g.rx&&/YMCA/.test(g.why),'henry: not prescribed at the YMCA');
  setup({prior:'full',day:eve(60,'hotel_gym')});
  g=call('henryGate()','gate hotel');ok(g&&g.rx,'henry: prescribed at the hotel gym (travel day)');
  setup({prior:'full',day:{name:'Chest',desc:'',isLunch:true,exercises:[]}});
  g=call('henryGate()','gate lunch');ok(g&&!g.rx&&/lunch/.test(g.why),'henry: never prescribed at lunch');
  S.henryOpen=true;out=call('henryHTML(todayDay())','henryHTML lunch');
  if(out!==null){clean(out,'henryHTML lunch');ok(/Lunch-only day/.test(out),'henry: lunch-only warning');}
  setup({prior:'full',day:eve(60,'apartment_gym')});
  S.logs=S.logs.filter(l=>!l.emom);
  ok(!!call('emomPrescription()','emom due'),'henry: EMOM due and prescribable');
  g=call('henryGate()','gate other');ok(g&&!g.rx&&/another benchmark/.test(g.why),'henry: defers to a prescribed benchmark');
  // 4) Hip caution gates both impact ladders, with a printed substitute.
  setup({prior:'full',day:eve(60,'apartment_gym')});
  S.cfg.hipCaution=true;
  ok(call("henryVariants('lower',false).b",'v lower')==='reverse_lunge','henry: hip caution → death-by reverse lunges');
  ok(call("henryVariants('upper',false).b",'v upper')==='step_back_burpee','henry: hip caution → step-back burpees');
  ok(call("henryVariants('upper',false).top",'v top')==='pike_pushup'&&call("henryVariants('upper',true).top",'v top2')==='handstand_pushup','henry: pike default, handstand opt-in');
  S.henry={date:call('todayStr()','t'),session:'lower',scores:{},hspu:false,startedAt:null,touchedAt:null};S.henryOpen=true;
  out=call('henryHTML(todayDay())','henryHTML lower hip');
  if(out!==null){clean(out,'henryHTML lower hip');ok(/Death by Reverse Lunges \(hip caution\)/.test(out)&&/STANDARD is split squat jumps/.test(out),'henry: lower card prints standard + substitute');ok(/100 forward lunges are the published standard/.test(out)&&/pinch/.test(out),'henry: forward-lunge hip flag');}
  S.henry.session='upper';
  out=call('henryHTML(todayDay())','henryHTML upper hip');
  if(out!==null){clean(out,'henryHTML upper hip');ok(/Step-Back Burpees/.test(out)&&/fist height/.test(out)&&!/chest to (the )?floor/i.test(out),'henry: upper card substitute + shoulder-stop push-up cue');}
  S.henry.hspu=true;out=call('henryHTML(todayDay())','henryHTML hspu');
  if(out!==null)ok(/INVERTED OVERHEAD PRESSING/.test(out),'henry: handstand rung prints its flag');
  S.cfg.hipCaution=false;
  if(!call('shinCareOn()','shin')){
    ok(call("henryVariants('lower',false).b",'v lower2')==='lunge_hops'&&call("henryVariants('upper',false).b",'v upper2')==='burpees','henry: no hip caution → the standard jump ladders');
  }
  S.cfg.hipCaution=true;
  // 5) Handler path → log → MRV → recovery, all three sessions.
  const vol=()=>{const v=JSON.parse(JSON.stringify(call('getWeeklySetVolumes()','vol')||{}));['chest','back','shoulders','legs','biceps','triceps','core'].forEach(k=>v[k]=v[k]||0);return v;};
  const run=(sess,scores,hspu)=>{
    setup({prior:null,day:eve(60,'apartment_gym')});
    S.logs=S.logs.filter(l=>!l.henry);
    const before=vol();
    click('henry-toggle');
    click('henry-session',{s:sess});
    if(hspu)click('henry-hspu');
    Object.entries(scores).forEach(([k,v])=>type(k,v));
    ok(S.henry&&S.henry.startedAt&&S.henry.scores&&String(S.henry.scores[Object.keys(scores)[0]])===String(Object.values(scores)[0]),'henry: '+sess+' typed score lands in the draft');
    click('henry-finish');
    const log=S.logs.find(l=>l.henry&&l.henrySession===sess);
    ok(!!log&&S.henry===null,'henry: '+sess+' Log it writes a henry log and clears the draft');
    const after=vol();
    return{log,before,after};
  };
  // Upper: 8 rounds + 12 reps (top rung 5), burpees to minute 10 + 3.
  let r=run('upper',{aTop:5,aRounds:8,aReps:12,bMin:10,bReps:3});
  if(r.log){
    const ids=r.log.exercises.map(e=>e.id+':'+e.sets[0].reps).join(',');
    ok(ids==='pike_pushup:45,bw_pushups:87,hands_elevated_pushup:120,step_back_burpee:58','henry: upper reps split ('+ids+')');
    ok(r.after.shoulders>r.before.shoulders&&r.after.chest>r.before.chest,'henry: upper books shoulders + chest MRV');
    ok(Math.abs((r.after.core-r.before.core)-1)<0.6,'henry: death-by booked ~1 conditioning set to core (Δ'+(r.after.core-r.before.core).toFixed(2)+')');
    ok(r.log.exercises.every(e=>e.sets[0].weight===0),'henry: weight 0 on every entry');
    ok(!r.log.isCardio,'henry: a REAL session (no isCardio)');
    out=call('henryHTML(todayDay())','henryHTML done');if(out!==null){clean(out,'henryHTML done');ok(/Henry Upper logged/.test(out)&&/8 rounds \+ 12 reps/.test(out),'henry: done card shows the score');}
  }
  // Lower: 300 total, split-squat ladder (hip caution → reverse lunges) to minute 8 + 2.
  r=run('lower',{aReps:300,bMin:8,bReps:2});
  if(r.log){
    const ids=r.log.exercises.map(e=>e.id+':'+e.sets[0].reps).join(',');
    ok(ids==='reverse_lunge:50,forward_lunge:50,bw_squat:100,reverse_lunge:74','henry: lower reps split, lunges per leg ('+ids+')');
    const dL=r.after.legs-r.before.legs;
    ok(dL>3&&dL<8,'henry: lower books legs MRV (Δ'+dL.toFixed(2)+')');
    ok(r.log.exercises.every(e=>e.henryLoad),'henry: leg entries carry henryLoad');
    const t=call('todayStr()','t');
    const lr=d=>call(`legsRecovered('${d}',[S.logs.find(l=>l.henry&&l.henrySession==='lower')])`,'legsRecovered');
    ok(lr(call(`addDays('${t}',1)`,'d1'))===false,'henry: legs NOT recovered 24h after a Henry lower day');
    ok(lr(call(`addDays('${t}',2)`,'d2'))===true,'henry: legs recovered at 48h (light window, never the heavy 72h)');
    const plain=JSON.parse(JSON.stringify(S.logs.find(l=>l.henry&&l.henrySession==='lower')));
    plain.henry=false;plain.exercises.forEach(e=>delete e.henryLoad);
    sandbox.__plain=plain;
    ok(call(`legsRecovered(addDays(todayStr(),1),[__plain])`,'plain')===true,'henry: ordinary bodyweight leg logs still do NOT lock legs (rule unchanged)');
  }
  // Full: 20/20 sets of 15 squats / 10 push-ups, full ladder, 6 rounds 50/10.
  r=run('full',{aSq:15,aPu:10,aSets:20,ladder:12,core:6});
  if(r.log){
    const ids=r.log.exercises.map(e=>e.id+':'+e.sets[0].reps).join(',');
    ok(ids==='bw_squat:150,bw_pushups:100,bw_pushups:78,henry_ladder_plank:78,henry_core_5010:6','henry: full reps split ('+ids+')');
    ok(r.after.legs>r.before.legs&&r.after.chest>r.before.chest&&r.after.core>r.before.core,'henry: full books legs + chest + core');
    ok(call('henryClean(S.logs.find(l=>l.henry&&l.henrySession==="full"))','clean')===true,'henry: 20/20 + full ladder is clean');
    ok(call("henryVestReady('apartment_gym')",'vest apt')===true&&call("henryVestReady('ymca')",'vest y')===false&&call("henryVestReady('hotel_gym')",'vest h')===false,'henry: vest only where own_gear is on hand');
    S.henry={date:call('todayStr()','t'),session:'full',scores:{},hspu:false,startedAt:null,touchedAt:null};S.henryOpen=true;
    S.logs=S.logs.map(l=>l.henry?{...l,date:iso('2026-01-01')}:l);
    // Log it calls replanCurrentWeek(), which rebuilds S.program — put tonight back.
    S.program.week[3]=eve(60,'apartment_gym');
    out=call('henryHTML(todayDay())','henryHTML full vest');
    if(out!==null){clean(out,'henryHTML full vest');ok(/Next step: the vest/.test(out)&&/50\/10 plank/.test(out)&&/covers today's 60 s spine plank/.test(out),'henry: full card shows vest step + 50/10 without double-counting the plank');}
    S.program.week[3]=eve(60,'ymca');
    out=call('henryHTML(todayDay())','henryHTML full ymca');
    if(out!==null)ok(!/Next step: the vest/.test(out),'henry: no vest step at the YMCA');
  }
  // Breakdown reconciles with the widget totals for henry logs.
  setup({prior:null,day:eve(60,'apartment_gym')});
  out=call('renderMRVBreakdown()','renderMRVBreakdown henry');if(out!==null)clean(out,'renderMRVBreakdown with henry logs');
  // 6) Cloud merge: newer stamp wins; a session done today kills both drafts.
  const t=call('todayStr()','t');
  sandbox.__a={date:t,session:'upper',scores:{aRounds:'5'},startedAt:'2026-01-07T17:00:00Z',touchedAt:'2026-01-07T17:10:00Z'};
  sandbox.__b={date:t,session:'upper',scores:{aRounds:'7'},startedAt:'2026-01-07T16:59:00Z',touchedAt:'2026-01-07T17:20:00Z'};
  S.logs=savedLogs.slice();
  const m=call('mergeHenry(__a,__b)','merge');
  ok(m&&m.scores.aRounds==='7'&&m.startedAt==='2026-01-07T16:59:00Z','henry: merge keeps the newer draft and the earliest start');
  ok(call("mergeHenry(__a,{date:'x',session:'bogus'})",'merge bad').scores.aRounds==='5','henry: malformed cloud draft is ignored');
  S.logs=savedLogs.concat([{id:'HD',date:new Date(simNowMs).toISOString(),henry:true,henrySession:'upper',henryScore:{},exercises:[]}]);
  ok(call('mergeHenry(__a,__b)','merge done')===null,'henry: logged today → no draft resurrects');
  // 7) The movements the protocol needs exist, are reachable, and carry the flags.
  ['pike_pushup','hands_elevated_pushup','forward_lunge','step_back_burpee','reverse_lunge','burpees','lunge_hops','handstand_pushup'].forEach(id=>ok(!!call(`exById('${id}')`,'ex '+id),'henry: '+id+' in EX'));
  ok(call("exById('step_back_burpee').tags.includes('plyometric')",'sbb')===false&&call("exById('step_back_burpee').highSweat",'sbb2')===true,'henry: step-back burpee is not plyometric, is highSweat');
  ok(call("plyoHidden(exById('lunge_hops'))",'lh')===true,'henry: split squat jumps stay banned under hip caution');
  ok(/fist height/.test(call("HENRY_PUSHUP_STOP",'stop')),'henry: one shared push-up stop line');
  // Dashboard carries the card.
  setup({prior:'full',day:eve(60,'apartment_gym')});
  out=call('renderDash()','renderDash henry');if(out!==null){clean(out,'renderDash henry');ok(/Henry Bodyweight/.test(out),'henry: dashboard shows the card');}
  // Restore.
  get('centuryDows=__origCenturyDows');
  S.program=savedProgram;S.logs=savedLogs;S.program.week[3]=savedWeek;S.henry=null;S.henryOpen=false;
  Object.assign(S.cfg,JSON.parse(savedCfg));
})();
// ─── Century needs a bar (2026-12-21) ───
// Sam in Houston set Tuesday After Work + Bodyweight Only and got NO session:
// the day was picked as a century day, the RDJ evening hosting 100 pull-ups
// priced to zero lifts, and there was no bar to do them on anyway. A day whose
// sessions have no pull-up bar is never a century day, and the bodyweight
// evening must generate lifts. Lunch must also offer the travel presets.
(function(){
  const savedWeekPlan=S.weekPlan,savedProgram2=S.program,savedLogs2=S.logs;
  const av={};
  for(let d=1;d<=5;d++)av[d]={lunch:false,eve:{on:false,mins:60,loc:'ymca',equipment:'ymca'}};
  av[6]={on:false,mins:60,loc:'ymca',equipment:'ymca'};
  av[0]={on:false,mins:60,loc:'ymca',equipment:'ymca'};
  av[2].eve={on:true,mins:35,loc:'bodyweight',equipment:'bodyweight'};
  S.weekPlan={weekOf:'2026-01-05',availability:av,calGoal:null};
  S.logs=[];S.program=null;
  ok(call('centuryEligibleDow(S.weekPlan.availability,2)','century elig bw')===false,
     'bodyweight-only Tuesday is not century-eligible (no bar)');
  ok(!call('centuryDows(S.weekPlan.availability)','century dows bw').includes(2),
     'centuryDows excludes the bodyweight-only day');
  const prog=call('genProgram(S.cfg,S.weekPlan.availability,S.logs)','genProgram bw tue');
  const tue=prog&&prog.week.find(d=>d.dow===2);
  ok(!!tue&&!tue.rest&&(tue.exercises||[]).length>0,
     'bodyweight Tuesday evening generates lifts instead of rest');
  // A bar on the other session still hosts: lunch YMCA + evening bodyweight.
  av[2].lunch=true;av[2].lunchEquipment='ymca';
  ok(call('centuryEligibleDow(S.weekPlan.availability,2)','century elig mixed')===true,
     'lunch-with-bar + bodyweight evening stays century-eligible');
  ok(call('centuryHostFor(2,S.weekPlan.availability)','century host mixed')==='lunch',
     'century host rides the session with the bar');
  // Lunch equipment offers the travel presets (evenings off, so any
  // bodyweight/hotel button in the Plan render is a lunch button).
  for(let d=1;d<=5;d++){av[d].lunch=true;av[d].lunchEquipment='ymca';av[d].eve.on=false;}
  const plan=call('renderPlan()','renderPlan lunch travel');
  if(plan!==null){clean(plan,'renderPlan lunch travel');
    ok(plan.includes("data-action='set-lunch-equipment'")&&plan.includes("data-val='bodyweight'")&&plan.includes("data-val='hotel_gym'"),
       'lunch equipment offers Bodyweight Only and Hotel Gym');}
  S.weekPlan=savedWeekPlan;S.program=savedProgram2;S.logs=savedLogs2;
})();
// ─── Century: Damon method (muse-inbox #52) ───
// 100 reps, any set sizes, set count is the score, nothing prescribed.
(function(){
  const saved={logs:S.logs,century:S.century,view:S.view};
  const mk=(d,reps,extra)=>Object.assign({id:'C'+d,date:new Date(d+'T12:00:00').toISOString(),century:true,isCardio:true,timedMins:0,
    exercises:[{id:'pullup_century',muscle:'back',sets:reps.map(n=>({weight:0,reps:n}))}]},extra||{});
  S.logs=[mk('2026-01-01',[10,10,10,10,10,10,10,10,10,10])];S.century=null;
  const est=call('centuryEstimate()','century estimate');
  ok(est.sets===10,'estimate follows his own full centuries, got '+est.sets);
  const full=(d,n)=>mk(d,Array.from({length:n},(_,i)=>Math.floor(100/n)+(i<100%n?1:0)));
  S.logs=[14,13,6,12,11].map((n,i)=>full('2026-01-0'+(i+1),n));
  ok(call('centuryEstimate().sets','est median')===12,'estimate takes a true median of unsorted history');
  S.logs=[mk('2026-01-01',[10])];
  ok(call('centuryEstimate().sets','est from best')===13,'best 10, no full century: estimate 13 sets');
  const reps=[10,9,9,8,8,8,7,7,7,6,6,6,5,4];
  ok(reps.reduce((a,n)=>a+n,0)===100,'test reps sum to 100');
  const today=get('todayStr()');
  S.century={date:today,sets:reps.slice(0,5),startedAt:null,touchedAt:null};
  const card=call('centuryHTML()','century card');
  clean(card,'century card mid-session');
  ok(card.includes('As few sets as you can')&&card.includes('Estimate for planning only'),'card: goal + labeled estimate');
  ok(!/sets of \d|half (your|of)|half-max|to failure/i.test(card),'card prescribes no set size');
  ok(!/odyssey/i.test(card)&&card.includes('Jason Walsh'),'card credits Walsh, not The Odyssey');
  ok(card.includes('Next rest: '+get('centuryFiller(5)').n),'filler shows after set 5');
  ok(get('centuryFiller(37).n')===get('DAILY_SPINE_MINIMUMS[36%DAILY_SPINE_MINIMUMS.length].n'),'filler cycles past any set count');
  S.century={date:today,sets:reps,startedAt:null,touchedAt:null};
  ok(!call('centuryHTML()','century card at 100').includes('Next rest'),'no filler once at 100');
  S.logs=[mk('2026-01-03',reps)];S.century=null;
  const st=call('centuryStats()','century stats');
  ok(st.lastFullSets===14&&st.fewestSets===14,'14 variable sets summing to 100 score 14');
  S.logs.push(mk('2026-01-04',[20,20]),mk('2026-01-05',[50,50],{estimated:true}));
  ok(call('centuryStats().fewestSets','score guard')===14,'partials and estimates never score');
  S.logs=saved.logs;S.century=saved.century;S.view=saved.view;
})();
// ─── Movement demos ───
// Skipped under SMOKE_FILE: a baseline from before the feature has no demoBtn.
if(!process.env.SMOKE_FILE){
ok(call("demoBtn(exById('floor_press'))",'demo mapped').includes("data-action='demo'"),'a mapped exercise gets a demo button');
ok(call("demoBtn(exById('battle_ropes'))+demoBtn(null)",'demo unmapped')==='','an unmapped exercise gets no demo button');
(function(){
  const w=call("(function(){const d=S.program.week.find(x=>x&&!x.rest&&x.exercises&&x.exercises.length);const keep=S.active;S.active=null;startWorkout(d,'eve');const e=S.active.exercises;e[0]={...e[0],...exById('floor_press')};delete e[0].pairId;S.active.exIdx=0;const h=renderWorkout();S.active=keep;return h;})()",'renderWorkout demo');
  clean(w,'renderWorkout with a demo button');
  ok(typeof w==='string'&&w.includes("data-action='demo' data-id='floor_press'"),'the workout screen offers the demo');
})();
  const r=require('child_process').spawnSync(process.execPath,[path.join(__dirname,'demo-vendor.js'),'--check'],{encoding:'utf8'});
  ok(r.status===0,'demo-vendor --check: '+(r.stdout+r.stderr).trim());
}
S.view='dash';
clean(call('renderDash()','renderDash final'),'renderDash after the block is active');

// sign-in card: signed-out states (muse-inbox #75)
(function(){
  const ls=sandbox.localStorage,was=ls.getItem;
  ls.getItem=k=>k==='fbConfig'?'{"apiKey":"x"}':k==='lastSignInEmail'?"a'b@example.com":k==='signInSentAt'?String(simNowMs):null;
  get('fbReady=true;signIn.known=true;fbUser=null');
  const h=call('renderDash()','renderDash signed out');
  clean(h,'renderDash signed out');
  ok(h.indexOf('signin-card')>0&&h.indexOf('signin-card')<h.indexOf('wk-grid'),'signed out: the sign-in card sits above the week');
  ok(h.split("id='signin-email'").length===2,'signed out: one sign-in form, not two');
  ok(h.includes('a&#39;b@example.com'),'signed out: last email prefilled and escaped');
  get("signIn.error=signInErrorText({code:'auth/invalid-action-code'});signIn.pendingLink='x'");
  ok(call('renderSignInCard()','signin error').includes('Send a new link'),'expired link offers a new one');
  get("signIn.error='';signIn.pendingLink='';signIn.strandedLink='x'");
  clean(call('renderStrandedLink()','stranded link'),'stranded link card');
  ok(call("(function(){const p=S.program,v=S.view;S.program=null;const el={innerHTML:''},g=document.getElementById,u=updateModals;document.getElementById=()=>el;updateModals=()=>{};render();document.getElementById=g;updateModals=u;S.program=p;S.view=v;return el.innerHTML;})()",'render stranded on fresh browser').includes('Copy sign-in link'),'never-set-up browser: the link card shows on the setup screen');
  get("signIn.strandedLink='';signIn.known=false");
  ok(!call('renderCloudCard()','card before auth restore').includes('signin-card'),'no signed-out flash before auth is restored');
  get("signIn.known=true;fbUser={email:'a@example.com'}");
  ok(!call('renderDash()','renderDash signed in').includes('signin-card'),'signed in: no sign-in card');
  get('fbReady=false;signIn.known=false;fbUser=null');ls.getItem=was;
})();

// ─── Cloud upload safety (muse-inbox #75 follow-up) ───
(function(){
  const src=get('saveToCloudSource');
  ok(/ref\.set\(JSON\.parse\(JSON\.stringify\(data\)\)\)/.test(src),'upload strips undefined (Firestore rejects it)');
  ok(/\|\|isBlankDevice\(\)\)return/.test(src),'a blank device never uploads');
  ok(call("(function(){const p=S.program,l=S.logs;S.program=null;S.logs=[];const b=isBlankDevice();S.program=p;S.logs=l;return b;})()",'blank')===true,'no program and no logs is blank');
  const h=call("(function(){const p=S.program,v=S.view;S.program=null;S.view='setup';S.step=1;const h=renderSetup();S.program=p;S.view=v;return h;})()",'setup sign-in');
  ok(typeof h==='string'&&h.includes("data-action='go-cloud-setup'"),'setup offers a way back to Cloud Sync');
})();

console.log('\n  '+pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
