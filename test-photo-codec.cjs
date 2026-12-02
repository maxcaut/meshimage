const assert=require('node:assert/strict');
global.MeshCodec=require('./codec.js');
require('./photo-codec.js');
let webp=false;
const blobs=new Map();let sequence=0;
global.URL={createObjectURL(blob){const url=String(++sequence);blobs.set(url,blob);return url;},revokeObjectURL(url){blobs.delete(url);}};
global.Image=class {
 set src(url){this.blob=blobs.get(url);}
 async decode(){const raw=new Uint8Array(await this.blob.arrayBuffer());const jpeg=this.blob.type==='image/jpeg';this.naturalWidth=raw[jpeg?3:20];this.naturalHeight=raw[jpeg?4:21];}
};
global.document={createElement(){return {
 width:0,height:0,
 getContext(){return {fillRect(){},drawImage(){},putImageData(){},clearRect(){},getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(w*h*4).fill(255)})};},
 toBlob(callback,type){
  if(type==='image/webp'&&!webp){callback(new Blob([],{type:'image/png'}));return;}
  let raw;
  if(type==='image/jpeg')raw=Uint8Array.of(255,216,255,this.width,this.height,255,217);
  else {raw=new Uint8Array(22);raw.set(Buffer.from('RIFF'));raw.set(Buffer.from('WEBPVP8 '),8);new DataView(raw.buffer).setUint32(16,2,true);raw[20]=this.width;raw[21]=this.height;}
  callback(new Blob([raw],{type}));
 }
};}};
(async()=>{
 for(const supported of [false,true]){
  webp=supported;
  for(const budget of [8,12,20,32]){
   const bytes=await PhotoCodec.encode({naturalWidth:16,naturalHeight:8},128,null,budget);
   assert.equal(bytes[0],supported?3:4);
   const messages=MeshCodec.messages(bytes);assert(messages.length<=budget);
   const received=MeshCodec.assemble(messages.map(m=>MeshCodec.parse(m).data));
   const decoded=await PhotoCodec.decode(received);assert.equal(decoded.w,16);assert.equal(decoded.h,8);
  }
 }
 await assert.rejects(PhotoCodec.decode(Uint8Array.of(4,0,16,0,8,1,2,3,4)),/non valida/);
 assert.equal(blobs.size,0);
 console.log('OK: encoder WebP e fallback PNG→JPEG simulati, ricezione, budget e JPEG non valido.');
})().catch(error=>{console.error(error);process.exitCode=1;});
