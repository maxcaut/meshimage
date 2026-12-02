/* Native photographic compression. No remote services or external libraries. */
(function(root){
'use strict';
function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
// Canvas encoders may attach an ICC profile larger than the entire radio budget.
// Opaque grayscale images only need the VP8/VP8L image chunk.
function compactWebP(raw){
 const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);
 for(let offset=12;offset+8<=raw.length;){const type=String.fromCharCode(...raw.slice(offset,offset+4)),length=view.getUint32(offset+4,true),end=offset+8+length+(length%2);if(end>raw.length)throw Error('WebP non valido.');if(type==='VP8 '||type==='VP8L'){const out=new Uint8Array(12+end-offset);out.set([82,73,70,70,0,0,0,0,87,69,66,80]);out.set(raw.slice(offset,end),12);new DataView(out.buffer).setUint32(4,out.length-8,true);return out;}offset=end;}throw Error('WebP non supportato.');
}
async function imageFrom(bytes,type='image/webp'){const url=URL.createObjectURL(new Blob([bytes],{type}));try{const img=new Image();img.src=url;await img.decode();return img;}finally{URL.revokeObjectURL(url);}}
async function decode(bytes){
 if(![2,3,4].includes(bytes[0]))return MeshCodec.unpack(bytes);
 const jpeg=bytes[0]===4,modern=bytes[0]!==2,header=modern?5:3;
 if(bytes.length<header)throw Error('Intestazione immagine incompleta.');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),w=modern?view.getUint16(1):bytes[1],h=modern?view.getUint16(3):bytes[2],raw=bytes.slice(header);
 const valid=jpeg?raw.length>=4&&raw[0]===255&&raw[1]===216&&raw[2]===255:String.fromCharCode(...raw.slice(0,4))==='RIFF'&&String.fromCharCode(...raw.slice(8,12))==='WEBP';
 if(!w||!h||w>512||h>512||raw.length>524288||!valid)throw Error('Immagine compressa non valida.');
 const img=await imageFrom(raw,jpeg?'image/jpeg':'image/webp');if(img.naturalWidth!==w||img.naturalHeight!==h)throw Error('Dimensioni immagine non valide.');const c=canvas(w,h),ctx=c.getContext('2d');ctx.drawImage(img,0,0);return {w,h,rgba:ctx.getImageData(0,0,w,h).data};
}
async function encode(source,maximum,progress,target=12){
 if(![128,256,512].includes(maximum)||![8,12,20,32].includes(target))throw Error('Impostazioni immagine non valide.');
 const scale=Math.min(1,maximum/Math.max(source.naturalWidth,source.naturalHeight)),w=Math.max(1,Math.round(source.naturalWidth*scale)),h=Math.max(1,Math.round(source.naturalHeight*scale));
 const reference=canvas(w,h),r=reference.getContext('2d',{willReadFrequently:true});r.fillStyle='white';r.fillRect(0,0,w,h);r.imageSmoothingQuality='high';r.drawImage(source,0,0,w,h);const pixels=r.getImageData(0,0,w,h),hist=new Uint32Array(256);
 for(let p=0;p<pixels.data.length;p+=4){const g=Math.round(.299*pixels.data[p]+.587*pixels.data[p+1]+.114*pixels.data[p+2]);pixels.data[p]=pixels.data[p+1]=pixels.data[p+2]=g;hist[g]++;}
 const percentile=f=>{let n=0;for(let i=0;i<256;i++){n+=hist[i];if(n>=w*h*f)return i;}return 255;},lo=percentile(.01),hi=percentile(.99);
 if(hi-lo>48)for(let p=0;p<pixels.data.length;p+=4){const v=Math.max(0,Math.min(255,(pixels.data[p]-lo)*255/(hi-lo)));pixels.data[p]=pixels.data[p+1]=pixels.data[p+2]=v;}
 r.putImageData(pixels,0,0);
 const budget=Math.floor(target*93*3/4)-5;
 // Safari can decode WebP while its canvas encoder silently returns PNG.
 const toBlob=(c,type,quality)=>new Promise(resolve=>c.toBlob(resolve,type,quality));
 const probe=await toBlob(canvas(1,1),'image/webp',.5);
 const type=probe?.type==='image/webp'?'image/webp':'image/jpeg';
 // Compare decoded candidates at the same resolution, including edge fidelity.
 const comparison=canvas(w,h),cx=comparison.getContext('2d',{willReadFrequently:true});cx.imageSmoothingQuality='high';
 const sizes=[...new Set([maximum,384,256,192,160,128,112,96,80,64,48,32,16,8].filter(n=>n<=maximum))].sort((a,b)=>b-a);let best=null,attempt=0;
 for(const side of sizes){const scale=Math.min(1,side/Math.max(w,h)),cw=Math.max(1,Math.round(w*scale)),ch=Math.max(1,Math.round(h*scale)),c=canvas(cw,ch),ctx=c.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(reference,0,0,cw,ch);
 for(const quality of [.06,.12,.22,.36,.55,.75,.9]){
 progress?.(++attempt);
 const blob=await toBlob(c,type,quality);
 if(!blob||blob.type!==type)throw Error('Il browser non riesce a comprimere questa immagine.');
 const data=new Uint8Array(await blob.arrayBuffer()),raw=type==='image/webp'?compactWebP(data):data;if(raw.length>budget)continue;
 const img=await imageFrom(raw,type);cx.clearRect(0,0,w,h);cx.drawImage(img,0,0,w,h);const reconstructed=cx.getImageData(0,0,w,h).data;let error=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=(y*w+x)*4,d=reconstructed[p]-pixels.data[p];error+=d*d;if(x){const gradient=(reconstructed[p]-reconstructed[p-4])-(pixels.data[p]-pixels.data[p-4]);error+=.5*gradient*gradient;}if(y){const gradient=(reconstructed[p]-reconstructed[p-w*4])-(pixels.data[p]-pixels.data[p-w*4]);error+=.5*gradient*gradient;}}
 if(!best||error<best.error){const bytes=new Uint8Array(5+raw.length),view=new DataView(bytes.buffer);bytes[0]=type==='image/webp'?3:4;view.setUint16(1,cw);view.setUint16(3,ch);bytes.set(raw,5);best={bytes,error};}
 }}
 if(!best)throw Error('Impossibile rispettare il budget: scegli più messaggi.');return best.bytes;
}

root.PhotoCodec={encode,decode};
})(globalThis);
