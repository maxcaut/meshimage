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
// Copy/paste from chat: lowercase header, Markdown escapes and trailing backslashes.
const pasted=String.raw`mi1:51e86ed4:0001:0012:AwB4AKBSSUZGMgMAAFdFQlBWUDggJgMAAFAYAJ0BKngAoAA_ZbDIXrMuuy2mdwsDYCyJaQAG-aNWWQYB9JoFIFG2LBvSm\
mi1:51e86ed4:0002:0012:qXs-BisIFoeBeVnKSQ2swPOxD3g4AV_eLyMytXj-eMf98J1dqOJJx-\_xIfftqSwdMMA49GSQDRm2TRnNmRa2oFYTd1X17\
mi1:51e86ed4:0003:0012:\_unYDaKMg6pEaPwx4Do-sfubUXNwj8nIkgq5Td3URbWuR9BEUhby4EwHUZotn1SDNBdi9Oj3gbQ\_-BDTsAR99QxHVjsM5\
mi1:51e86ed4:0004:0012:YCsKO0wFsLrAeY8_XDf4WOGwAAP7ve7orJIXvjRT-fwZtcnAEww3Oqc_FUUMgORoGjrMQvzPhuA5VImHkNScm78kk4EmN\
mi1:51e86ed4:0005:0012:YN10csar4cIZofLy-dTpI4nglircTrWkdCSkxA5PpluLYvXnh378sRpBNZ2iFnJ_f8ficfjAhm8rap3GxelUR_RtMbTqN\
mi1:51e86ed4:0006:0012:cL6d2BBidj--TCB9Osl-YMkWzU8B75y_Ibvg57hNe0Uaq2WbdIPobktsrAEqJCjqxRv-IHTdArkrkLC2Sjfy0AACB7EoG\
mi1:51e86ed4:0007:0012:sUiiU5dojeLfZC2HDTCIBYofZUEcYwtVtHo-Kh6nKZIacDPlPtHt0-mW07-lAzi8qwE7xc3J1iLXtTaQTMPSzXtDXPiTZ\
mi1:51e86ed4:0008:0012:ff7CMt8kQx_OyojqlBpjWyQNmOAqu4SmjokGOkuVivZE5czYcsx2p8h_hvv0luipc7PuGBptj7VLqa8NJmXc2wL68qZFk\
mi1:51e86ed4:0009:0012:gIjVERnsnSZaLwsk7M6GHLhXq2XWeWCIU0RUTvjHfgerw2xkGUP9hZB-r2NcUHmsyvPNOBD4dYY5Y9ELE3bht4GrU38xB\
mi1:51e86ed4:0010:0012:o3BFrb1zwpYgJZ5Dih7cokIB1hUPHNnSRqBSBVV6RDdfazVPWABDch1SXjNzNE4dSVoBp1HCXjYXw9iz1GkN2Ud-oEOcy\
mi1:51e86ed4:0011:0012:YmchJrArXMIy-9F_A8JopndVfrmnsUnSENSmM2Y3fb0JKeRGmgarA5Cajatm8AvGaB-3ZKT1W9Gph4MRi-HOI35ITb1tl\
mi1:51e86ed4:0012:0012:RGvQ0QGvFfeSP65DVX_O6LY2lORoYLPLVTyYknbzkYQel9ue8h9WljuPbtevL7Ooe6hx6EE49jyl6310QAAAA`;
const pastedParts=pasted.split('\n').map(C.parse);
assert.equal(pastedParts.length,12);
assert.equal(C.crc(C.assemble(pastedParts.map(p=>p.data))),'51e86ed4');
assert.deepEqual(C.parse(' Mi1:ABCDEF12:0001:0001:aB\\_c\\-D\\ '),{id:'abcdef12',index:1,total:1,data:'aB_c-D'});
for(const bad of ['MI1:12345678:0001:0001:ab\\q','MI1:12345678:0001:0001:ab!','Mario: MI1:12345678:0001:0001:ab'])assert.throws(()=>C.parse(bad));
console.log('OK: le 12 parti incollate dalla chat ricostruiscono il CRC originale.');
console.log('OK: 12 round trip, limiti messaggi, CRC32 e input non validi.');

const large=Uint8Array.from({length:180000},(_,i)=>i%256),chunks=C.messages(large);assert(chunks.length>133);assert(chunks.every(p=>p.length<=120));assert.deepEqual(C.assemble(chunks.map(p=>C.parse(p).data)),large);console.log('OK: round trip di 180 KB, oltre il precedente limite di ricezione.');

// Import chat exports without mixing images or accepting truncated oversized tokens.
{
 const codec=require('./codec.js');
 const a=codec.messages(new Uint8Array(100)),b=codec.messages(Uint8Array.of(1,2,3));
 const groups=codec.extract(`12:00 Alice: ${a[0]}\nother text\n12:01 Bob: ${b[0]}\n${a[0]}\n${a[1]}`);
 assert.equal(groups.length,2);assert.equal(groups[0].indices.size,2);assert.equal(groups[0].lines.length,3);
 assert.equal(codec.extract(a[0]+'A').length,0);
 assert.equal(codec.extract('no images').length,0);
 assert.throws(()=>codec.extract('a'.repeat(1300001)),/lungo/);
}
