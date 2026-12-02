/* MI1: fixed width headers, packed pixels, CRC32, ASCII Base64url. */
(function(root){
'use strict';
function crc(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return ((c^0xffffffff)>>>0).toString(16).padStart(8,'0');}
function pack(rgba,w,h,bits){if(![1,2,8].includes(bits)||w<1||h<1||w>96||h>96||rgba.length!==w*h*4)throw Error('Dimensioni non valide.');const out=new Uint8Array(4+Math.ceil(w*h*bits/8));out.set([1,w,h,bits]);for(let i=0;i<w*h;i++){const p=i*4,a=rgba[p+3]/255,r=Math.round(rgba[p]*a+255*(1-a)),g=Math.round(rgba[p+1]*a+255*(1-a)),b=Math.round(rgba[p+2]*a+255*(1-a));let v;if(bits===8)v=((r>>5)<<5)|((g>>5)<<2)|(b>>6);else v=Math.round((.299*r+.587*g+.114*b)/255*((1<<bits)-1));const bit=i*bits;out[4+(bit>>3)]|=v<<(8-bits-(bit%8));}return out;}
function unpack(bytes){const [v,w,h,bits]=bytes;if(v!==1||![1,2,8].includes(bits)||!w||!h||w>96||h>96||bytes.length!==4+Math.ceil(w*h*bits/8))throw Error('Formato immagine non valido.');const rgba=new Uint8ClampedArray(w*h*4);for(let i=0;i<w*h;i++){const bit=i*bits,n=(bytes[4+(bit>>3)]>>(8-bits-bit%8))&((1<<bits)-1),p=i*4;if(bits===8){rgba[p]=Math.round((n>>5)*255/7);rgba[p+1]=Math.round(((n>>2)&7)*255/7);rgba[p+2]=(n&3)*85;}else rgba[p]=rgba[p+1]=rgba[p+2]=Math.round(n*255/((1<<bits)-1));rgba[p+3]=255;}return {w,h,bits,rgba};}
function messages(bytes){let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));const id=crc(bytes),data=btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');const size=93,total=Math.ceil(data.length/size);if(total>9999)throw Error('Immagine troppo grande per questo formato.');return Array.from({length:total},(_,i)=>`MI1:${id}:${String(i+1).padStart(4,'0')}:${String(total).padStart(4,'0')}:${data.slice(i*size,(i+1)*size)}`);}
function parse(line){
 // Chat exports can escape Base64url underscores/hyphens and append a line-break backslash.
 // Normalize only this formatting: payload letter case must remain unchanged.
 const clean=line.trim().replace(/\\([_-])/g,'$1').replace(/\\$/,'');
 const m=/^[Mm][Ii]1:([a-fA-F0-9]{8}):(\d{4}):(\d{4}):([A-Za-z0-9_-]{1,93})$/.exec(clean);
 if(!m)throw Error('Parte non valida: incolla una parte MI1 per riga, senza nome del mittente o orario.');
 const index=+m[2],total=+m[3];if(!index||index>total||total>9999||(index<total&&m[4].length!==93))throw Error('Numerazione o lunghezza della parte non valida.');return {id:m[1].toLowerCase(),index,total,data:m[4]};
}
function announcement(id,total){return `MeshImage ${id}: ti invio un'immagine in ${total} parti. Apri MeshImage e collega il companion, oppure incolla la chat.`;}
function extract(text){
 if(text.length>1300000)throw Error('Testo troppo lungo. Incolla una porzione della chat.');
 const groups=new Map();
 // Keep complete tokens only: never accept a truncated prefix of an oversized payload.
 const normalized=text.replace(/\\([_-])/g,'$1');
 const tokens=normalized.match(/\bMI1:[a-f0-9]{8}:\d{4}:\d{4}:[A-Za-z0-9_-]+/gi)||[];
 for(const token of tokens){
  let part;try{part=parse(token);}catch{continue;}
  const key=`${part.id}:${part.total}`;
  if(!groups.has(key))groups.set(key,{id:part.id,total:part.total,lines:[],indices:new Set()});
  const group=groups.get(key);group.lines.push(token);group.indices.add(part.index);
 }
 return Array.from(groups.values());
}
function assemble(parts){const data=parts.join('');if(data.length%4===1)throw Error('Testo danneggiato.');const raw=atob(data.replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
// Contrast stretch (2nd–98th percentile) and serpentine Floyd–Steinberg dithering.
function monochrome(rgba,w,h){
 if(rgba.length!==w*h*4||w<1||h<1||w>96||h>96)throw Error('Dimensioni non valide.');
 const gray=new Float32Array(w*h),hist=new Uint32Array(256);
 for(let i=0;i<gray.length;i++){const p=i*4,a=rgba[p+3]/255;gray[i]=(.299*rgba[p]+.587*rgba[p+1]+.114*rgba[p+2])*a+255*(1-a);hist[Math.round(gray[i])]++;}
 function percentile(t){let n=0;for(let i=0;i<256;i++){n+=hist[i];if(n>=t)return i;}return 255;}
 const low=percentile(Math.max(1,gray.length*.02)),high=percentile(Math.max(1,gray.length*.98));
 if(high-low>24)for(let i=0;i<gray.length;i++)gray[i]=Math.max(0,Math.min(255,(gray[i]-low)*255/(high-low)));
 const out=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++){const dir=y%2?-1:1;for(let step=0;step<w;step++){const x=dir===1?step:w-1-step,i=y*w+x,old=Math.max(0,Math.min(255,gray[i])),v=old>=128?255:0,err=old-v,p=i*4;out[p]=out[p+1]=out[p+2]=v;out[p+3]=255;
 const add=(xx,yy,weight)=>{if(xx>=0&&xx<w&&yy<h)gray[yy*w+xx]+=err*weight/16;};
 add(x+dir,y,7);add(x-dir,y+1,3);add(x,y+1,5);add(x+dir,y+1,1);
 }}return out;
}
const api={monochrome,crc,pack,unpack,messages,parse,announcement,extract,assemble};root.MeshCodec=api;if(typeof module!=='undefined')module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
