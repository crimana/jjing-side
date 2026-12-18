/* GIF 압축 엔진: 색 고르기 → 색 번호로 바꾸기(디더링) → 바뀐 부분만 자르기 → LZW(손실 가능) → GIF 파일 */
const CORE=(()=>{
const pnnQuant=window.GIFLib.quantize;
const bits=n=>{let b=1;while((1<<b)<n)b++;return b};
const cl=v=>v<0?0:v>255?255:v|0;

/* ---------- 바이트 버퍼 ---------- */
function Bytes(cap=1<<16){
  let a=new Uint8Array(cap),n=0;
  const grow=m=>{if(n+m<=a.length)return;let s=a.length*2;while(s<n+m)s*=2;const b=new Uint8Array(s);b.set(a.subarray(0,n));a=b};
  return{push(v){if(n===a.length)grow(1);a[n++]=v},
    pushAll(arr){grow(arr.length);a.set(arr,n);n+=arr.length},
    get length(){return n},out(){return a.slice(0,n)}};
}

/* ---------- 색 고르기 (양자화) ---------- */
// 5비트씩 묶은 색 상자(32768칸) 히스토그램
function histo(s){
  const C=new Float64Array(32768),R=new Float64Array(32768),G=new Float64Array(32768),B=new Float64Array(32768);
  for(let i=0;i<s.length;i+=4){const k=(s[i]>>3)<<10|(s[i+1]>>3)<<5|(s[i+2]>>3);C[k]++;R[k]+=s[i];G[k]+=s[i+1];B[k]+=s[i+2]}
  let n=0;for(let k=0;k<32768;k++)if(C[k])n++;
  const r=new Float32Array(n),g=new Float32Array(n),b=new Float32Array(n),c=new Float32Array(n);
  for(let k=0,i=0;k<32768;k++)if(C[k]){c[i]=C[k];r[i]=R[k]/C[k];g[i]=G[k]/C[k];b[i]=B[k]/C[k];i++}
  return{n,r,g,b,c};
}
const asColors=(H,list)=>list.map(([r,g,b])=>[cl(Math.round(r)),cl(Math.round(g)),cl(Math.round(b))]);
const allBins=H=>Array.from({length:H.n},(_,i)=>[H.r[i],H.g[i],H.b[i]]);

// Median cut: 색이 가장 넓게 퍼진 상자를, 그 방향의 중간(픽셀 수 기준)에서 반으로 자르기를 반복
function mcCenters(H,k){
  const ax=[H.r,H.g,H.b];
  const mk=ids=>{
    let cnt=0;const lo=[1e9,1e9,1e9],hi=[-1,-1,-1];
    for(let t=0;t<ids.length;t++){const i=ids[t];cnt+=H.c[i];
      for(let a=0;a<3;a++){const v=ax[a][i];if(v<lo[a])lo[a]=v;if(v>hi[a])hi[a]=v}}
    let axis=0,range=-1;for(let a=0;a<3;a++){const d=hi[a]-lo[a];if(d>range){range=d;axis=a}}
    return{ids,cnt,axis,score:ids.length>1?range*Math.sqrt(cnt):0};
  };
  const boxes=[mk(Int32Array.from({length:H.n},(_,i)=>i))];
  while(boxes.length<k){
    let bi=-1,bs=0;for(let i=0;i<boxes.length;i++)if(boxes[i].score>bs){bs=boxes[i].score;bi=i}
    if(bi<0)break;
    const box=boxes[bi],a=ax[box.axis],ids=box.ids.slice().sort((x,y)=>a[x]-a[y]);
    const half=box.cnt/2;let acc=0,cut=ids.length-1;
    for(let i=0;i<ids.length-1;i++){acc+=H.c[ids[i]];if(acc>=half){cut=i+1;break}}
    boxes.splice(bi,1,mk(ids.subarray(0,cut)),mk(ids.subarray(cut)));
  }
  return boxes.map(b=>{let r=0,g=0,bb=0,c=0;for(const i of b.ids){const w=H.c[i];r+=H.r[i]*w;g+=H.g[i]*w;bb+=H.b[i]*w;c+=w}return[r/c,g/c,bb/c]});
}
function medianCut(s,k){const H=histo(s);if(!H.n)return[];return asColors(H,H.n<=k?allBins(H):mcCenters(H,k))}

// K-means: median cut 결과에서 출발해, "가까운 색끼리 묶고 → 평균으로 옮기기"를 반복해 다듬기
function kmeans(s,k,iters=10){
  const H=histo(s);if(!H.n)return[];if(H.n<=k)return asColors(H,allBins(H));
  const cen=mcCenters(H,k),m=cen.length;
  const cr=Float64Array.from(cen,c=>c[0]),cg=Float64Array.from(cen,c=>c[1]),cb=Float64Array.from(cen,c=>c[2]);
  const sr=new Float64Array(m),sg=new Float64Array(m),sb=new Float64Array(m),sc=new Float64Array(m);
  for(let it=0;it<iters;it++){
    sr.fill(0);sg.fill(0);sb.fill(0);sc.fill(0);let moved=0;
    for(let i=0;i<H.n;i++){
      const r=H.r[i],g=H.g[i],b=H.b[i];let best=0,bd=Infinity;
      for(let j=0;j<m;j++){const dr=r-cr[j];let d=dr*dr;if(d>=bd)continue;const dg=g-cg[j];d+=dg*dg;if(d>=bd)continue;const db=b-cb[j];d+=db*db;if(d<bd){bd=d;best=j}}
      const w=H.c[i];sr[best]+=r*w;sg[best]+=g*w;sb[best]+=b*w;sc[best]+=w;
    }
    for(let j=0;j<m;j++)if(sc[j]){const r=sr[j]/sc[j],g=sg[j]/sc[j],b=sb[j]/sc[j];moved+=Math.abs(r-cr[j])+Math.abs(g-cg[j])+Math.abs(b-cb[j]);cr[j]=r;cg[j]=g;cb[j]=b}
    if(moved<m*.05)break;
  }
  return asColors(H,Array.from({length:m},(_,j)=>[cr[j],cg[j],cb[j]]));
}
// PnnQuant (gifenc): 가까운 색 상자끼리 합치기를 반복. 기본값.
function pnn(s,k){if(!s.length)return[];return pnnQuant(s,k,{format:'rgb565'}).map(p=>[p[0]|0,p[1]|0,p[2]|0])}
const QUANT={pnn,median:medianCut,kmeans};

/* ---------- 색 번호로 바꾸기 + 디더링 ---------- */
function nearest(pal,n){
  const cache=new Int16Array(262144).fill(-1);
  const pr=Int32Array.from({length:n},(_,i)=>pal[i][0]),pg=Int32Array.from({length:n},(_,i)=>pal[i][1]),pb=Int32Array.from({length:n},(_,i)=>pal[i][2]);
  return(r,g,b)=>{
    const key=(r>>2)<<12|(g>>2)<<6|(b>>2);let v=cache[key];if(v>=0)return v;
    let bd=Infinity;v=0;
    for(let j=0;j<n;j++){const dr=r-pr[j];let d=dr*dr;if(d>=bd)continue;const dg=g-pg[j];d+=dg*dg;if(d>=bd)continue;const db=b-pb[j];d+=db*db;if(d<bd){bd=d;v=j}}
    cache[key]=v;return v;
  };
}
const BAYER=(()=>{let M=[[0]];for(let s=0;s<3;s++){const n=M.length,N=[];for(let y=0;y<2*n;y++){N.push([]);for(let x=0;x<2*n;x++)N[y][x]=M[y%n][x%n]*4+[0,2,3,1][(y<n?0:2)+(x<n?0:1)]}M=N}
  return Float32Array.from(M.flat(),v=>(v+.5)/64-.5)})();

function toIndex(rgba,w,h,pal,n,T,dither,str){
  const out=new Uint8Array(w*h),near=nearest(pal,n);
  if(dither==='bayer'){
    const sp=str*255/Math.cbrt(Math.max(2,n));
    for(let y=0,p=0;y<h;y++)for(let x=0;x<w;x++,p++){
      const q=p*4;if(rgba[q+3]<128){out[p]=T;continue}
      const o=BAYER[(y&7)*8+(x&7)]*sp;out[p]=near(cl(rgba[q]+o),cl(rgba[q+1]+o),cl(rgba[q+2]+o));
    }
  }else if(dither==='fs'){
    let e0=new Float32Array((w+2)*3),e1=new Float32Array((w+2)*3);
    for(let y=0;y<h;y++){
      const dir=y&1?-1:1;
      for(let s=0;s<w;s++){
        const x=dir>0?s:w-1-s,p=y*w+x,q=p*4,e=(x+1)*3;
        if(rgba[q+3]<128){out[p]=T;continue}
        const r=cl(rgba[q]+e0[e]),g=cl(rgba[q+1]+e0[e+1]),b=cl(rgba[q+2]+e0[e+2]);
        const j=near(r,g,b);out[p]=j;
        const c=pal[j],er=(r-c[0])*str,eg=(g-c[1])*str,eb=(b-c[2])*str;
        const f=e+dir*3,bk=e-dir*3;
        e0[f]+=er*7/16;e0[f+1]+=eg*7/16;e0[f+2]+=eb*7/16;
        e1[bk]+=er*3/16;e1[bk+1]+=eg*3/16;e1[bk+2]+=eb*3/16;
        e1[e]+=er*5/16;e1[e+1]+=eg*5/16;e1[e+2]+=eb*5/16;
        e1[f]+=er/16;e1[f+1]+=eg/16;e1[f+2]+=eb/16;
      }
      [e0,e1]=[e1,e0];e1.fill(0);
    }
  }else{
    for(let p=0,q=0;p<w*h;p++,q+=4)out[p]=rgba[q+3]<128?T:near(rgba[q],rgba[q+1],rgba[q+2]);
  }
  return out;
}

/* ---------- LZW (손실 LZW 포함) ---------- */
// 손실 LZW: 사전에 "지금 색"으로 이어지는 줄이 없으면, 충분히 비슷한 색으로 이어지는 줄을 대신 써서 코드를 아낌
function neighbors(pal,n,thr){
  if(thr<=0)return null;
  const t2=thr*thr,empty=new Int16Array(0),nb=new Array(pal.length).fill(empty);
  for(let i=0;i<n;i++){
    const l=[];for(let j=0;j<n;j++){if(j===i)continue;const dr=pal[i][0]-pal[j][0],dg=pal[i][1]-pal[j][1],db=pal[i][2]-pal[j][2],d=dr*dr+dg*dg+db*db;if(d<=t2)l.push([d,j])}
    l.sort((a,b)=>a[0]-b[0]);nb[i]=Int16Array.from(l.slice(0,24),v=>v[1]);
  }
  return nb;
}
const DICT=new Int16Array(1<<20),KEYS=new Int32Array(4096);
function lzw(idx,minCode,nb){
  const out=Bytes(Math.max(256,idx.length>>1));
  const clear=1<<minCode,eoi=clear+1;
  let next=eoi+1,size=minCode+1,maxcode=(1<<size)-1,nk=0,clearFlag=false,acc=0,nbits=0;
  const emit=code=>{
    acc|=code<<nbits;nbits+=size;
    while(nbits>=8){out.push(acc&255);acc>>>=8;nbits-=8}
    if(clearFlag){size=minCode+1;maxcode=(1<<size)-1;clearFlag=false}
    else if(next>maxcode&&size<12){size++;maxcode=size===12?4096:(1<<size)-1}
  };
  emit(clear);
  let cur=idx[0];
  for(let p=1;p<idx.length;p++){
    const k=idx[p],key=cur<<8|k;let c=DICT[key];
    if(c){cur=c;continue}
    if(nb){const l=nb[k];for(let t=0;t<l.length;t++){c=DICT[cur<<8|l[t]];if(c){idx[p]=l[t];break}}if(c){cur=c;continue}}
    emit(cur);
    if(next<4096){DICT[key]=next++;KEYS[nk++]=key}
    else{clearFlag=true;emit(clear);for(let i=0;i<nk;i++)DICT[KEYS[i]]=0;nk=0;next=eoi+1}
    cur=k;
  }
  emit(cur);emit(eoi);
  if(nbits>0)out.push(acc&255);
  for(let i=0;i<nk;i++)DICT[KEYS[i]]=0;
  return out.out();
}

/* ---------- GIF 파일 쓰기 ---------- */
function writeGIF(W,H,gct,frames){
  const B=Bytes(1<<16);
  const w16=v=>{B.push(v&255);B.push(v>>8&255)},str=s=>{for(const ch of s)B.push(ch.charCodeAt(0))};
  const table=p=>{const n=1<<bits(p.length);for(let i=0;i<n;i++){const c=p[i]||[0,0,0];B.push(c[0]);B.push(c[1]);B.push(c[2])}};
  str('GIF89a');w16(W);w16(H);
  B.push(gct?0xf0|(bits(gct.length)-1):0x70);B.push(0);B.push(0);
  if(gct)table(gct);
  B.push(0x21);B.push(0xff);B.push(11);str('NETSCAPE2.0');B.push(3);B.push(1);w16(0);B.push(0);
  for(const f of frames){
    B.push(0x21);B.push(0xf9);B.push(4);B.push((f.dispose&7)<<2|(f.T>=0?1:0));
    w16(Math.min(65535,Math.max(0,Math.round(f.delay/10))));B.push(f.T>=0?f.T:0);B.push(0);
    B.push(0x2c);w16(f.x);w16(f.y);w16(f.w);w16(f.h);
    if(f.lct){B.push(0x80|(bits(f.lct.length)-1));table(f.lct)}else B.push(0);
    B.push(f.min);
    for(let i=0;i<f.data.length;i+=255){const part=f.data.subarray(i,i+255);B.push(part.length);B.pushAll(part)}
    B.push(0);
  }
  B.push(0x3b);
  return B.out();
}

/* ---------- 전체 과정 ---------- */
// 여러 프레임에서 불투명 픽셀을 고르게 뽑아 색 고르기용 표본 만들기
function sample(list,px,max){
  const stride=Math.max(1,Math.ceil(list.length*px/max));
  const tmp=new Uint8ClampedArray((Math.ceil(px/stride)*list.length+1)*4);let o=0;
  for(const a of list)for(let p=0;p<px;p+=stride){const q=p*4;if(a[q+3]>=128){tmp[o]=a[q];tmp[o+1]=a[q+1];tmp[o+2]=a[q+2];tmp[o+3]=255;o+=4}}
  return tmp.slice(0,o);
}

async function build(frames,w,h,o){
  const Q=QUANT[o.q]||pnn;
  const needT=o.hasAlpha||(o.opt&&o.colors>=4);
  const k=Math.max(1,needT?o.colors-1:o.colors);
  const thr=o.lossy*.8,same2=thr*thr;
  const makePal=src=>{
    let p=Q(src,k).slice(0,k);if(!p.length)p=[[0,0,0]];
    const n=p.length;if(needT)p.push([0,0,0]);
    return{pal:p,n,T:needT?n:-1,nb:neighbors(p,n,thr)};
  };
  const G=o.pal==='global'?makePal(sample(frames.map(f=>f.rgba),w*h,400000)):null;
  const disp=new Uint8Array(w*h*3),diff=new Uint8Array(w*h),out=[];let firstPal=null;
  for(let i=0;i<frames.length;i++){
    const f=frames[i],P=G||makePal(sample([f.rgba],w*h,200000)),pal=P.pal;
    if(!firstPal)firstPal=pal.slice(0,P.n);
    const idx=toIndex(f.rgba,w,h,pal,P.n,P.T,o.dither,o.str);
    let x0=0,y0=0,sw=w,sh=h,sub=idx,usesT=o.hasAlpha;
    if(o.opt&&!o.hasAlpha&&out.length){
      // 앞 화면과 달라진 픽셀만 찾아 그 둘레 상자로 자르고, 상자 안에서도 그대로인 픽셀은 투명으로
      let ax=w,ay=h,bx=-1,by=-1;
      for(let y=0,p=0;y<h;y++)for(let x=0;x<w;x++,p++){
        const c=pal[idx[p]],q=p*3,dr=c[0]-disp[q],dg=c[1]-disp[q+1],db=c[2]-disp[q+2];
        if(dr*dr+dg*dg+db*db>same2){diff[p]=1;if(x<ax)ax=x;if(x>bx)bx=x;if(y<ay)ay=y;if(y>by)by=y}else diff[p]=0;
      }
      if(bx<0){out[out.length-1].delay+=f.delay;continue} // 똑같은 프레임은 앞 프레임 시간에 합치기
      x0=ax;y0=ay;sw=bx-ax+1;sh=by-ay+1;sub=new Uint8Array(sw*sh);usesT=P.T>=0;
      for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){const p=(y0+y)*w+x0+x;sub[y*sw+x]=!diff[p]&&usesT?P.T:idx[p]}
    }
    const min=Math.max(2,bits(pal.length));
    const data=lzw(sub,min,P.nb);
    for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){const v=sub[y*sw+x];if(usesT&&v===P.T)continue;const c=pal[v],q=((y0+y)*w+x0+x)*3;disp[q]=c[0];disp[q+1]=c[1];disp[q+2]=c[2]}
    out.push({x:x0,y:y0,w:sw,h:sh,min,data,lct:G?null:pal,delay:f.delay,T:usesT?P.T:-1,dispose:o.hasAlpha?2:1});
    if(o.progress)o.progress((i+1)/frames.length);
    if(o.tick&&i%2===0){await o.tick();if(o.cancelled&&o.cancelled())return null}
  }
  return{bytes:writeGIF(w,h,G?G.pal:null,out),frames:out.length,pal:firstPal};
}

return{build,lzw,toIndex,QUANT};
})();
