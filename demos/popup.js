// Movement demo popup. Loaded by index.html on the first demo tap, never before.
// Player and motion data: TalktoFit 3D Exercises (MIT), see demos/LICENSE.txt.
const base=new URL('.',import.meta.url).href,V='?v='+new URL(import.meta.url).searchParams.get('v');
const ICON={ // Remix Icon, fill weight
  close:'M10.5859 12L2.79297 4.20706L4.20718 2.79285L12.0001 10.5857L19.793 2.79285L21.2072 4.20706L13.4143 12L21.2072 19.7928L19.793 21.2071L12.0001 13.4142L4.20718 21.2071L2.79297 19.7928L10.5859 12Z',
  play:'M19.376 12.4161L8.77735 19.4818C8.54759 19.635 8.23715 19.5729 8.08397 19.3432C8.02922 19.261 8 19.1645 8 19.0658V4.93433C8 4.65818 8.22386 4.43433 8.5 4.43433C8.59871 4.43433 8.69522 4.46355 8.77735 4.5183L19.376 11.584C19.6057 11.7372 19.6678 12.0477 19.5146 12.2774C19.478 12.3323 19.4309 12.3795 19.376 12.4161Z',
  pause:'M6 5H8V19H6V5ZM16 5H18V19H16V5Z',
};
const icon=(k)=>`<svg width='20' height='20' viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'><path d='${ICON[k]}'/></svg>`;
const CSS=`
.demo{position:fixed;inset:0;margin:auto;width:calc(100% - 24px);max-width:440px;max-height:92vh;max-height:92dvh;padding:0;border:1px solid var(--bdr-strong);border-radius:16px;background:var(--surf);color:var(--txt);overflow:hidden}
.demo[open]{display:flex;flex-direction:column}
.demo::backdrop{background:rgba(10,10,18,.88);backdrop-filter:blur(8px)}
.demo button{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
.demo button:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.demo-hd{display:flex;align-items:center;gap:8px;padding:10px 8px 10px 16px}
.demo-hd h2{flex:1;min-width:0;font-size:19px;font-weight:800;letter-spacing:-.5px;line-height:1.15}
.demo-x{width:44px;height:44px;flex-shrink:0;display:grid;place-items:center;background:none;border:none;color:var(--mut-light)}
.demo-stage{position:relative;height:min(44vh,360px);flex-shrink:0;background:radial-gradient(ellipse at 50% 38%,#34344a 0%,var(--surf2) 72%)}
.demo-stage canvas{display:block;width:100%;height:100%;opacity:0;transition:opacity .2s}
.demo-stage.on canvas{opacity:1}
.demo-msg{position:absolute;inset:0;display:grid;place-items:center;padding:24px;text-align:center;font-size:13px;color:var(--mut-light)}
.demo-stage.on .demo-msg{display:none}
.demo-ctl{display:flex;gap:8px;padding:10px 16px 0}
.demo-play{width:52px;height:44px;flex-shrink:0;display:grid;place-items:center;border:none;border-radius:12px 3px 12px 3px;background:var(--acc2);color:var(--acc)}
.demo-seg{flex:1;display:flex;border:1px solid var(--bdr-strong);border-radius:12px 3px 12px 3px;overflow:hidden}
.demo-seg button{flex:1;min-height:42px;border:none;background:none;font-size:13px;font-weight:700;color:var(--mut-light)}
.demo-seg button[aria-pressed=true]{background:var(--acc2);color:var(--acc)}
.demo-body{overflow-y:auto;overscroll-behavior:contain;padding:12px 16px 16px;-webkit-overflow-scrolling:touch}
.demo-lbl{font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--mut-light);margin-bottom:6px}
.demo-chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px}
.demo-chips button{min-height:44px;padding:0 14px;border:1px solid var(--bdr-strong);border-radius:12px 3px 12px 3px;background:none;font-size:13px;font-weight:600;color:var(--txt-dim)}
.demo-chips button[aria-pressed=true]{border-color:var(--acc);background:var(--acc2);color:var(--acc)}
.demo-chips.bad button[aria-pressed=true]{border-color:var(--bad);background:var(--bad2);color:var(--bad)}
.demo-note{font-size:12px;line-height:1.5;color:var(--mut-light)}
`;
let catalog=null;
const json=async(f)=>{const r=await fetch(base+f);if(!r.ok)throw new Error(r.status+' '+f);return r.json();};
const hex=(c)=>{const v=(c||'').match(/^var\((--[\w-]+)\)$/);return(v?getComputedStyle(document.documentElement).getPropertyValue(v[1]).trim():c)||'#818cf8';};

// {clip, name, color, cueHTML}: everything exercise-specific comes from the app.
export function openDemo({clip,name,color,cueHTML}){
  if(document.querySelector('dialog.demo'))return;
  if(!document.getElementById('demo-css'))document.head.insertAdjacentHTML('beforeend',`<style id='demo-css'>${CSS}</style>`);
  const d=document.createElement('dialog');
  d.className='demo';d.setAttribute('aria-labelledby','demo-title');
  d.innerHTML=`<div class='demo-hd'><h2 id='demo-title'>${name}</h2><button class='demo-x' data-demo='close' aria-label='Close demo'>${icon('close')}</button></div>
    <div class='demo-stage'><canvas aria-label='3D figure performing ${String(name).replace(/'/g,'&#39;')}. Drag to rotate.'></canvas><div class='demo-msg' role='status'>Loading demo…</div></div>
    <div class='demo-ctl'><button class='demo-play' data-demo='play' aria-label='Pause'>${icon('pause')}</button>
      <div class='demo-seg' role='group' aria-label='Speed'>${[[.25,'¼×'],[.5,'½×'],[1,'1×']].map(([v,l])=>`<button data-demo='speed' data-v='${v}' aria-pressed='${v===1}'>${l}</button>`).join('')}</div></div>
    <div class='demo-body'>${cueHTML||''}<div class='demo-more'></div>
      <div class='demo-note'>The figure is an approximation. Where it goes deeper or moves differently than the cues above, follow the cues.</div></div>`;
  document.body.appendChild(d);
  let player=null,closed=false;
  const $=(s)=>d.querySelector(s),stage=$('.demo-stage'),msg=$('.demo-msg');
  const press=(el,on)=>el.parentNode.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(on&&b===el)));
  const setPlay=(on)=>{on?player.play():player.pause();const b=$('.demo-play');b.innerHTML=icon(on?'pause':'play');b.setAttribute('aria-label',on?'Pause':'Play');};
  d.addEventListener('close',()=>{closed=true;if(player){player.renderer.forceContextLoss();player.dispose();}d.remove();});
  d.addEventListener('click',e=>{
    if(e.target===d){d.close();return;}                    // the backdrop belongs to the dialog element
    const b=e.target.closest('[data-demo]');if(!b)return;
    const a=b.dataset.demo;
    if(a==='close'){d.close();return;}
    if(!player)return;
    if(a==='play')setPlay(!player.playing);
    if(a==='speed'){player.speed=+b.dataset.v;press(b,true);if(!player.playing)setPlay(true);}
    if(a==='muscle'||a==='fault'){
      const on=b.getAttribute('aria-pressed')!=='true';
      d.querySelectorAll('.demo-chips button').forEach(x=>x.setAttribute('aria-pressed','false'));
      b.setAttribute('aria-pressed',String(on));
      if(a==='muscle'){player.compare(null);player.select(on?+b.dataset.i:0);}
      else{player.select(0);player.compare(on?{id:b.dataset.id,region:b.dataset.region}:null);}
    }
  });
  d.showModal();
  (async()=>{
    const [{ExercisePlayer},cat]=await Promise.all([import('./player.js'+V).catch(()=>import('./player.js'+V+'&r='+Date.now())),catalog||json('catalog.json'+V)]);
    catalog=cat;const meta=cat[clip];if(!meta)throw new Error('no catalog entry for '+clip);
    if(closed)return;
    player=new ExercisePlayer($('canvas'),{data:base+'data',accent:hex(color)});
    const ok=await player.load(clip,'male',meta.muscles.map(m=>m[1]));
    if(closed||!ok)return;
    stage.classList.add('on');
    $('.demo-more').innerHTML=`${meta.mistakes.length?`<div class='demo-lbl'>Common mistakes</div><div class='demo-chips bad'>${meta.mistakes.map(([id,region,label])=>`<button data-demo='fault' data-id='${id}' data-region='${region}' aria-pressed='false'>${label}</button>`).join('')}</div>`:''}
      <div class='demo-lbl'>Muscles</div><div class='demo-chips'>${meta.muscles.map(([n,share],i)=>share?`<button data-demo='muscle' data-i='${i+1}' aria-pressed='false'>${n}</button>`:'').join('')}</div>`;
  })().catch(err=>{console.warn('demo',err);if(!closed)msg.textContent=navigator.onLine===false?'This demo needs a connection the first time. The cues below still apply.':'The demo did not load. The cues below still apply.';});
}
