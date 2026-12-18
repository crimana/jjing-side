{
const {parseGIF,decompressFrames}=window.GIFLib;
const $=id=>document.getElementById(id);
const COLORS=[2,4,8,16,32,64,128,256];
const Q_NAME={pnn:'PnnQuant',median:'Median cut',kmeans:'K-means'},D_NAME={none:'디더링 없음',bayer:'Bayer',fs:'Floyd–Steinberg'};
const Q_HINT={pnn:'대부분 이걸로 충분해요.',median:'빠르고 무난해요. 색 경계가 조금 거칠 수 있어요.',kmeans:'색이 가장 정확하지만 느려요. "프레임마다" 팔레트와 같이 쓰면 오래 걸려요.'};
const D_HINT={none:'가장 가까운 색으로 칠해요. 경계가 또렷하고 용량이 가장 작아요.',bayer:'촘촘한 격자 무늬로 색 계단을 가려요. 무늬가 프레임마다 그대로라 움직이는 GIF에도 잘 맞아요.',fs:'가장 자연스럽지만, 점 무늬가 프레임마다 달라져서 움직이는 GIF는 용량이 커질 수 있어요.'};
const PRESETS={
  quality:{step:1,colors:256,q:'pnn',d:'none',str:60,lossy:0,opt:true},
  balance:{step:1,colors:128,q:'pnn',d:'none',str:60,lossy:30,opt:true},
  small:{step:2,colors:64,q:'pnn',d:'none',str:60,lossy:60,opt:true}};
const summary=c=>[Q_NAME[c.q],D_NAME[c.d]+(c.d!=='none'?` ${c.str}%`:''),c.pal==='global'?'공통 팔레트':'프레임마다',c.lossy?`손실 ${c.lossy}`:'',c.opt?'':'전체 프레임'].filter(Boolean).join(' · ');
const MAX_PX=40e6; // 메모리에 펼쳐 둘 수 있는 픽셀 총량(가로×세로×프레임). 넘으면 줄여서 불러와요.
const tick=()=>new Promise(r=>setTimeout(r,0));
const kb=b=>b<1024?b+' B':b<1048576?(b/1024).toFixed(1)+' KB':(b/1048576).toFixed(2)+' MB';

const S={name:'',bytes:0,W:0,H:0,oW:0,oH:0,frames:[],hasAlpha:false,out:null,outW:0,outH:0,urlA:null,urlB:null,job:0,pal:'global',view:'fit'};

/* ---------- 미리보기: 두 칸을 같은 배율로 맞추거나, 실제 픽셀 크기로 ---------- */
function layout(){
  const A=$('imgA'),B=$('imgB');
  if(!S.W)return;
  const box=$('pvA'),pad=32;
  const bw=Math.max(40,box.clientWidth-pad),bh=Math.max(40,box.clientHeight-pad);
  const fit=Math.min(bw/S.oW,bh/S.oH); // 원본이 칸 안에 다 들어오는 배율 (크면 줄이고, 작으면 키움)
  const set=(img,w,h,natW)=>{img.style.width=Math.round(w)+'px';img.style.height=Math.round(h)+'px';
    img.classList.toggle('px',w>natW*1.01)}; // 확대될 때만 픽셀을 또렷하게
  if(S.view==='fit'){
    // 결과도 원본과 같은 화면 크기로 보여줘서 화질을 나란히 비교
    set(A,S.oW*fit,S.oH*fit,S.oW);
    if(S.outW)set(B,S.oW*fit,S.oH*fit,S.outW);
  }else{
    set(A,S.oW,S.oH,S.oW);
    if(S.outW)set(B,S.outW,S.outH,S.outW);
  }
  for(const id of ['pvA','pvB'])$(id).classList.toggle('real',S.view==='real');
  $('vNote').textContent=S.view==='fit'
    ?(fit<1?`화면에 맞춰 ${Math.round(fit*100)}%로 줄여 보여주는 중`:fit>1?`작아서 ${Math.round(fit*100)}%로 키워 보여주는 중`:'실제 크기와 같아요')
    :'실제 픽셀 크기 · 칸 안에서 스크롤해 보세요';
}
new ResizeObserver(layout).observe($('pvA'));
$('view').addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b)return;
  S.view=b.dataset.v;for(const x of $('view').children)x.setAttribute('aria-pressed',x===b);layout()});

/* ---------- 디코딩: 조각 프레임을 disposal 규칙대로 합성해 완전한 프레임으로 ---------- */
async function load(buf,name){
  const job=++S.job;
  $('decBar').style.width='0%';
  let gif,raw;
  try{gif=parseGIF(buf);raw=decompressFrames(gif,true)}catch(err){say('GIF로 읽을 수 없는 파일이에요.');return}
  if(!raw.length){say('프레임이 없는 GIF예요.');return}
  const oW=gif.lsd.width,oH=gif.lsd.height;
  // 아주 큰 GIF는 브라우저 메모리가 터지지 않게 비율을 유지한 채 줄여서 펼쳐 둬요
  const k=Math.min(1,Math.sqrt(MAX_PX/(oW*oH*raw.length)));
  const W=Math.max(1,Math.round(oW*k)),H=Math.max(1,Math.round(oH*k));
  const cv=new OffscreenCanvas(oW,oH),cx=cv.getContext('2d',{willReadFrequently:true});
  const pc=new OffscreenCanvas(1,1),px=pc.getContext('2d');
  const sm=k<1?new OffscreenCanvas(W,H):null,smx=sm?sm.getContext('2d',{willReadFrequently:true}):null;
  if(smx)smx.imageSmoothingQuality='high';
  const frames=[];let hasAlpha=false;
  say(k<1?'큰 GIF라 조금 걸려요…':'불러오는 중…');
  for(let i=0;i<raw.length;i++){
    const f=raw[i],{left,top,width,height}=f.dims;
    const saved=f.disposalType===3?cx.getImageData(0,0,oW,oH):null;
    pc.width=width;pc.height=height;
    px.putImageData(new ImageData(f.patch,width,height),0,0);
    cx.drawImage(pc,left,top);
    let img;
    if(smx){smx.clearRect(0,0,W,H);smx.drawImage(cv,0,0,W,H);img=smx.getImageData(0,0,W,H)}
    else img=cx.getImageData(0,0,W,H);
    if(!hasAlpha){const d=img.data;for(let q=3;q<d.length;q+=4)if(d[q]<128){hasAlpha=true;break}}
    frames.push({img,delay:f.delay||100});
    f.patch=null;
    if(f.disposalType===2)cx.clearRect(left,top,width,height);
    else if(saved)cx.putImageData(saved,0,0);
    if(i%4===0){$('decBar').style.width=(100*i/raw.length)+'%';await tick();if(job!==S.job)return}
  }
  $('decBar').style.width='0%';
  Object.assign(S,{name,bytes:buf.byteLength,W,H,oW,oH,frames,hasAlpha,out:null,outW:0,outH:0});
  if(S.urlA)URL.revokeObjectURL(S.urlA);
  S.urlA=URL.createObjectURL(new Blob([buf],{type:'image/gif'}));
  $('imgA').src=S.urlA;
  $('nameA').textContent=`${name} · ${oW}×${oH} · ${raw.length}프레임`;$('sizeA').textContent=kb(S.bytes);
  $('big').hidden=k>=1;
  $('big').textContent=k<1?`원본(${oW}×${oH}, ${raw.length}프레임)이 아주 커서, 브라우저가 멈추지 않게 ${W}×${H}로 줄여서 작업해요. 크기 100%가 이 크기예요.`:'';
  $('log').tBodies[0].innerHTML='';
  layout();run();
}

/* ---------- 설정 읽기 ---------- */
let scalePct=100;
const cfg=()=>({scale:scalePct,step:+$('step').value,colors:COLORS[+$('colors').value-1],pal:S.pal,q:$('q').value,d:$('d').value,str:+$('str').value,lossy:+$('lossy').value,opt:$('opt').checked});
function labels(){
  const c=cfg();
  const w=Math.max(1,Math.round(S.W*c.scale/100)),h=Math.max(1,Math.round(S.H*c.scale/100));
  const px=$('wpx');px.max=S.W||'';if(document.activeElement!==px)px.value=S.W?w:'';
  $('vScale').textContent=`${Math.round(c.scale)}%${S.W?` · ${w}×${h}`:''}`;
  $('vStep').textContent=c.step===1?'모든 프레임':`${c.step}장 중 1장`;
  $('vColors').textContent=`${c.colors}색`;
  $('vLossy').textContent=c.lossy?`${c.lossy}`:'끔';
  $('vStr').textContent=`${c.str}%`;
  $('strBox').hidden=c.d==='none';
  for(const btn of $('presets').children){const P=PRESETS[btn.dataset.v];btn.setAttribute('aria-pressed',Object.keys(P).every(k=>k==='str'&&c.d==='none'||P[k]===c[k]))}
  $('dHint').textContent=D_HINT[c.d];$('qHint').textContent=Q_HINT[c.q];
}

/* ---------- 인코딩 ---------- */
let timer=null;
function schedule(){labels();clearTimeout(timer);timer=setTimeout(run,250)}

async function run(){
  if(!S.frames.length)return;
  const job=++S.job,c=cfg(),t0=performance.now();
  const w=Math.max(1,Math.round(S.W*c.scale/100)),h=Math.max(1,Math.round(S.H*c.scale/100));
  $('save').hidden=true;say('인코딩 중…');

  // 1) 프레임 고르기 + 건너뛴 프레임의 시간은 남은 프레임에 더하기
  const pick=[];
  for(let i=0;i<S.frames.length;i+=c.step){
    let delay=0;for(let j=i;j<Math.min(i+c.step,S.frames.length);j++)delay+=S.frames[j].delay;
    pick.push({img:S.frames[i].img,delay});
  }
  // 2) 크기 줄이기
  const src=new OffscreenCanvas(S.W,S.H),sx=src.getContext('2d');
  const dst=new OffscreenCanvas(w,h),dx=dst.getContext('2d',{willReadFrequently:true});
  dx.imageSmoothingQuality='high';
  const scaled=[];
  for(let i=0;i<pick.length;i++){
    const p=pick[i];
    sx.putImageData(p.img,0,0);dx.clearRect(0,0,w,h);dx.drawImage(src,0,0,w,h);
    scaled.push({rgba:dx.getImageData(0,0,w,h).data,delay:p.delay});
    if(i%8===7){await tick();if(job!==S.job)return}
  }
  // 3) 색 고르기 → 색 번호 → 바뀐 부분만 → LZW (core.js)
  const res=await CORE.build(scaled,w,h,{q:c.q,colors:c.colors,pal:c.pal,dither:c.d,str:c.str/100,lossy:c.lossy,opt:c.opt,hasAlpha:S.hasAlpha,
    tick,cancelled:()=>job!==S.job,progress:v=>{$('encBar').style.width=(100*v)+'%'}});
  if(!res)return;
  const out=res.bytes,ms=performance.now()-t0;
  $('encBar').style.width='0%';
  Object.assign(S,{out,outW:w,outH:h});
  if(S.urlB)URL.revokeObjectURL(S.urlB);
  S.urlB=URL.createObjectURL(new Blob([out],{type:'image/gif'}));
  $('imgB').src=S.urlB;
  layout();
  show(c,w,h,scaled,ms,res.pal,res.frames);
}

/* ---------- 결과 표시 ---------- */
const HEAD=['크기','프레임','색상','설정','용량','원본 대비','시간'];
function show(c,w,h,scaled,ms,pal,nOut){
  const a=S.bytes,b=S.out.length,pct=Math.round(100*b/a),max=Math.max(a,b);
  $('sizeB').textContent=kb(b);
  $('ratio').textContent=b<a?`원본의 ${pct}% · ${100-pct}% 줄었어요`:`원본의 ${pct}% · 오히려 커졌어요`;
  $('tip').hidden=b<a;
  $('bars').innerHTML=[['원본',a,''],['결과',b,'r']].map(([l,v,k])=>`<div class="bar ${k}"><span>${l}</span><s style="width:${(100*v/max).toFixed(1)}%"></s><em>${kb(v)}</em></div>`).join('');
  $('sDim').textContent=`${w}×${h}`;
  $('sFr').textContent=`${nOut} / ${S.frames.length}`;
  $('sDur').textContent=(scaled.reduce((s,f)=>s+f.delay,0)/1000).toFixed(2)+'초';
  $('sTime').textContent=Math.round(ms)+' ms';
  $('palN').textContent=`· ${pal.length}색`;
  $('sw').innerHTML=pal.map(p=>`<i style="background:rgb(${p[0]|0} ${p[1]|0} ${p[2]|0}${p.length>3&&p[3]===0?'/0;outline:1px dashed var(--mute)':''})"></i>`).join('');
  const base=S.name.replace(/\.gif$/i,'').replace(/[\\/:*?"<>|]/g,'')||'result';
  const a2=$('save');a2.href=S.urlB;a2.download=`${base}-min.gif`;a2.hidden=false;
  say('');
  const tb=$('log').tBodies[0],tr=document.createElement('tr');
  tr.tabIndex=0;tr.dataset.c=JSON.stringify(c);
  [`${Math.round(c.scale)}% · ${w}×${h}`,c.step===1?'전부':`${c.step}장 중 1`,`${c.colors}색`,summary(c),kb(b),pct+'%',Math.round(ms)+' ms']
    .forEach((v,i)=>{const td=document.createElement('td');td.textContent=v;td.dataset.l=HEAD[i];if(i>3)td.className='n';tr.append(td)});
  tb.prepend(tr);while(tb.rows.length>12)tb.lastElementChild.remove();
}
function say(t){$('msg').textContent=t}

/* ---------- 이벤트 ---------- */
$('scale').addEventListener('input',()=>{scalePct=+$('scale').value;schedule()});
['step','colors'].forEach(id=>$(id).addEventListener('input',schedule));
$('wpx').addEventListener('input',()=>{const v=Math.round(+$('wpx').value);if(!S.W||!v||v<1)return;
  scalePct=100*Math.min(v,S.W)/S.W;$('scale').value=Math.round(scalePct/5)*5;schedule()});
$('wpx').addEventListener('change',()=>{if(S.W)$('wpx').value=Math.max(1,Math.round(S.W*scalePct/100))});
['q','d'].forEach(id=>$(id).addEventListener('change',schedule));
['str','lossy'].forEach(id=>$(id).addEventListener('input',schedule));
$('opt').addEventListener('change',schedule);
$('presets').addEventListener('click',ev=>{const b=ev.target.closest('button');if(b)apply(PRESETS[b.dataset.v])});
$('pal').addEventListener('click',ev=>{const b=ev.target.closest('button');if(!b)return;
  S.pal=b.dataset.v;for(const x of $('pal').children)x.setAttribute('aria-pressed',x===b);schedule()});
$('log').tBodies[0].addEventListener('click',ev=>restore(ev.target.closest('tr')));
$('log').tBodies[0].addEventListener('keydown',ev=>{if(ev.key==='Enter')restore(ev.target.closest('tr'))});
function restore(tr){if(tr)apply(JSON.parse(tr.dataset.c))}
function apply(c){
  if(c.scale!=null){scalePct=c.scale;$('scale').value=Math.round(c.scale/5)*5}
  if(c.step!=null)$('step').value=c.step;
  if(c.colors!=null)$('colors').value=COLORS.indexOf(c.colors)+1;
  if(c.pal){S.pal=c.pal;for(const x of $('pal').children)x.setAttribute('aria-pressed',x.dataset.v===c.pal)}
  for(const k of ['q','d','str','lossy'])if(c[k]!=null)$(k).value=c[k];
  if(c.opt!=null)$('opt').checked=c.opt;
  schedule();
}
$('pick').addEventListener('click',()=>$('file').click());
$('file').addEventListener('change',()=>{const f=$('file').files[0];if(f)openFile(f);$('file').value=''});
async function openFile(f){if(!/gif$/i.test(f.type)&&!/\.gif$/i.test(f.name)){say('GIF 파일만 열 수 있어요.');return}
  load(await f.arrayBuffer(),f.name)}
const body=document.body;
body.addEventListener('dragover',ev=>{ev.preventDefault();$('pvA').classList.add('drop')});
body.addEventListener('dragleave',ev=>{if(!ev.relatedTarget||!body.contains(ev.relatedTarget))$('pvA').classList.remove('drop')});
body.addEventListener('drop',ev=>{ev.preventDefault();$('pvA').classList.remove('drop');const f=ev.dataTransfer.files[0];if(f)openFile(f)});

/* ---------- 샘플 GIF: 그라데이션이라 색을 줄이면 계단이 바로 보여요 ---------- */
(async function sample(){
  const W=240,H=180,N=30,cv=new OffscreenCanvas(W,H),x=cv.getContext('2d',{willReadFrequently:true}),frames=[];
  for(let i=0;i<N;i++){
    const t=i/N,g=x.createLinearGradient(0,0,W,H);
    g.addColorStop(0,'hsl(340 80% 62%)');g.addColorStop(1,'hsl(30 85% 58%)');
    x.fillStyle=g;x.fillRect(0,0,W,H);
    const r=x.createRadialGradient(0,0,4,0,0,40),cxp=W/2+Math.cos(t*Math.PI*2)*70,cyp=H/2+Math.sin(t*Math.PI*4)*40;
    r.addColorStop(0,'#fffbea');r.addColorStop(1,'#f5a623');
    x.save();x.translate(cxp,cyp);x.fillStyle=r;x.beginPath();x.arc(0,0,30,0,7);x.fill();x.restore();
    frames.push({rgba:x.getImageData(0,0,W,H).data,delay:60});
  }
  const res=await CORE.build(frames,W,H,{q:'pnn',colors:256,pal:'local',dither:'none',str:0,lossy:0,opt:false,hasAlpha:false});
  if(!S.frames.length)load(res.bytes.buffer,'샘플.gif');
})();
labels();
}
