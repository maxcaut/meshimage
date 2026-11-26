const assert=require('node:assert/strict');const C=require('./codec.js');
for(const bits of [1,2,8])for(const [w,h] of [[1,1],[16,9],[32,32],[96,96]]){
 const rgba=Uint8ClampedArray.from({length:w*h*4},(_,i)=>(i*71)%256);
 const bytes=C.pack(rgba,w,h,bits),messages=C.messages(bytes);
 assert(messages.every(m=>Buffer.byteLength(m,'utf8')<=120));
 const parsed=messages.map(C.parse).reverse().sort((a,b)=>a.index-b.index);
 const restored=C.assemble(parsed.map(p=>p.data));assert.deepEqual(restored,bytes);
 const decoded=C.unpack(restored);assert.equal(decoded.w,w);assert.equal(decoded.h,h);
 assert.deepEqual(C.pack(decoded.rgba,w,h,bits),bytes);
 const corrupt=restored.slice();corrupt[corrupt.length-1]^=1;assert.notEqual(C.crc(corrupt),parsed[0].id);
}
for(const line of ['', 'MI1:12345678:0000:0001:aa','MI1:12345678:0002:0001:aa','MI1:12345678:0001:0000:aa','MI1:12345678:0001:0002:aa'])assert.throws(()=>C.parse(line));
assert.throws(()=>C.unpack(new Uint8Array([1,255,255,8])));
assert.equal(C.crc(new TextEncoder().encode('123456789')),'cbf43926');
console.log('OK: 12 round trip, limiti messaggi, CRC32 e input non validi.');

const large=Uint8Array.from({length:180000},(_,i)=>i%256),chunks=C.messages(large);assert(chunks.length>133);assert(chunks.every(p=>p.length<=120));assert.deepEqual(C.assemble(chunks.map(p=>C.parse(p).data)),large);console.log('OK: round trip di 180 KB, oltre il precedente limite di ricezione.');
