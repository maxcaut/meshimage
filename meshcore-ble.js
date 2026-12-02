/* MeshCore Companion protocol v3 subset. No network dependencies. */
(function(root){
'use strict';
const SERVICE='6e400001-b5a3-f393-e0a9-e50e24dcca9e',RX=SERVICE.replace('0001','0002'),TX=SERVICE.replace('0001','0003');
const hex=b=>Array.from(b,n=>n.toString(16).padStart(2,'0')).join('');
const uint32=(b,offset)=>new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(offset,true);
const decode=b=>new TextDecoder().decode(b).replace(/\0.*$/s,'');
class MeshCoreBLE {
 constructor(){this.tail=Promise.resolve();this.pending=null;this.device=null;this.ready=false;this.onmessage=()=>{};this.ondisconnect=()=>{};this.onnotice=()=>{};this.epoch=0;this.contacts=[];this.direct=null;this.ackGraceMs=2000;}
 async connect(){
  if(!root.isSecureContext)throw Error('Bluetooth richiede HTTPS o localhost.');
  if(!navigator.bluetooth)throw Error('Web Bluetooth non disponibile. Su Android usa Chrome; su iPhone usa Safari con Beacio abilitato per questo sito.');
  const epoch=++this.epoch;
  const device=await navigator.bluetooth.requestDevice({filters:[{services:[SERVICE]}]});
  this.device=device;
  this.disconnected=()=>this.cleanup();device.addEventListener('gattserverdisconnected',this.disconnected);
  try{
   const server=await device.gatt.connect();
   const service=await server.getPrimaryService(SERVICE);
   this.rx=await service.getCharacteristic(RX);this.tx=await service.getCharacteristic(TX);
   this.notify=e=>{const v=e.target.value;this.frame(new Uint8Array(v.buffer,v.byteOffset,v.byteLength));};
   this.tx.addEventListener('characteristicvaluechanged',this.notify);await this.tx.startNotifications();
   if(epoch!==this.epoch)throw Error('Connessione annullata.');
   const start=new Uint8Array(17);start[0]=1;start.set(new TextEncoder().encode('MeshImage'),8);
   await this.command(start,[5]);await this.command([22,3],[13]);
   const channels=[];
   for(let i=0;i<64;i++){
    let f;try{f=await this.command([31,i],[18]);}catch(e){if(e.code===2||e.code===6)break;throw e;}
    if(f.length<50||f[1]!==i)throw Error('Risposta canale non valida.');
    const name=decode(f.slice(2,34));if(name)channels.push({index:i,name});
   }
   this.contacts=await this.getContacts();
   this.ready=true;return channels;
  }catch(e){this.close();throw e;}
 }
 command(bytes,expected,timeout=10000,consume=null){
  const epoch=this.epoch;
  const run=()=>new Promise((resolve,reject)=>{
   if(epoch!==this.epoch||!this.device?.gatt.connected||!this.rx){reject(Error('Radio scollegata.'));return;}
   let timer,settled=false,written=false,replied=false,response,responseError;
   const settle=(error,value)=>{
    if(settled)return;settled=true;clearTimeout(timer);
    if(this.pending?.finish===finish)this.pending=null;
    error?reject(error):resolve(value);
   };
   const finish=(error,value)=>{
    // A disconnect cancels immediately; ordinary responses wait for the GATT write.
    if(epoch!==this.epoch){settle(responseError||error||Error('Radio scollegata.'));return;}
    if(replied)return;replied=true;response=value;responseError=error;
    if(written)settle(error,value);
   };
   const expired=()=>{settle(Error('La radio non risponde. Ricollega il companion prima di riprovare.'));if(epoch===this.epoch)this.close();};
   timer=setTimeout(expired,timeout);
   this.pending={expected,finish,consume,touch:()=>{clearTimeout(timer);timer=setTimeout(expired,timeout);}};
   Promise.resolve().then(()=>{
    if(epoch!==this.epoch)throw Error('Radio scollegata.');
    return this.rx.writeValueWithResponse(Uint8Array.from(bytes));
   }).then(()=>{written=true;if(replied)settle(responseError,response);},e=>{
    settle(e);if(epoch===this.epoch)this.close();
   });
  });
  const result=this.tail.then(run);this.tail=result.catch(()=>{});return result;
 }
 frame(f){
  if(!f.length)return;
  if(f[0]===0x82){
   if(f.length>=9&&this.direct){const ack=uint32(f,1),t=this.direct;if(t.ackCode===null){if(t.early.size<8)t.early.add(ack);}else if(t.ackCode===ack)t.finish?.(null,{ackCode:ack});}
   return;
  }
  if(f[0]===0x83){this.onnotice();return;}
  if([8,17].includes(f[0])){
   const offset=f[0]===17?4:1;
   if(f.length>=offset+7&&f[offset+2]===0)this.onmessage({channel:f[offset],text:decode(f.slice(offset+7))});
  }
  if([7,16].includes(f[0])){
   const offset=f[0]===16?4:1;
   if(f.length>=offset+12&&f[offset+7]===0)this.onmessage({type:'direct',sender:hex(f.slice(offset,offset+6)),text:decode(f.slice(offset+12))});
  }
  const p=this.pending;if(!p)return;
  if(p.consume){try{if(p.consume(f))p.touch();}catch(e){p.finish(e);this.close();return;}}
  if(f[0]===1){const e=Error(`Errore companion (${f[1]??'sconosciuto'}).`);e.code=f[1];p.finish(e);}
  else if(p.expected.includes(f[0]))p.finish(null,f);
 }
 async getContacts(){
  const contacts=[];let count=null;
  await this.command([4],[4],10000,f=>{
   if(f[0]===2){if(f.length<5||count!==null)throw Error('Elenco contatti non valido.');count=uint32(f,1);if(count>4096)throw Error('Troppi contatti nella risposta.');return true;}
   if(f[0]===3){
    if(count===null||f.length<132||contacts.length>=count)throw Error('Contatto non valido.');
    contacts.push({key:hex(f.slice(1,33)),type:f[33],name:decode(f.slice(100,132))});return true;
   }
   if(f[0]===4&&(count===null||contacts.length!==count))throw Error('Elenco contatti incompleto.');
   return false;
  });
  return contacts;
 }
 async sendDirect(key,text,{attempt=0,timestamp=Math.floor(Date.now()/1000),signal}={}){
  if(!this.ready)throw Error('Collega prima il companion.');
  if(this.direct)throw Error('Un messaggio diretto è già in attesa di conferma.');
  const contact=this.contacts.find(c=>c.key===key&&c.type===1);
  if(!/^[a-f0-9]{64}$/.test(key)||!contact)throw Error('Seleziona un contatto personale presente sulla radio.');
  if(this.contacts.filter(c=>c.key.startsWith(key.slice(0,12))).length!==1)throw Error('Prefisso del contatto ambiguo: invio bloccato.');
  if(!Number.isInteger(attempt)||attempt<0||attempt>2||!Number.isInteger(timestamp)||timestamp<0||timestamp>0xffffffff)throw Error('Parametri di invio non validi.');
  this.validatePart(text);
  if(signal?.aborted)throw Object.assign(Error('Invio fermato.'),{name:'AbortError'});
  const tracker={ackCode:null,early:new Set(),error:null};this.direct=tracker;
  tracker.cancel=error=>{tracker.error=error;tracker.finish?.(error);};
  const abort=()=>tracker.cancel(Object.assign(Error('Invio fermato. Una parte già inviata può ancora arrivare.'),{name:'AbortError'}));
  signal?.addEventListener('abort',abort,{once:true});
  try{
   const f=new Uint8Array(13+text.length);f.set([2,0,attempt]);new DataView(f.buffer).setUint32(3,timestamp,true);
   f.set(key.slice(0,12).match(/../g).map(n=>parseInt(n,16)),7);f.set(new TextEncoder().encode(text),13);
   const sent=await this.command(f,[6]);
   if(tracker.error)throw tracker.error;
   if(sent.length<10||sent[1]>1)throw Error('Conferma di invio non valida.');
   tracker.ackCode=uint32(sent,2);
   if(!tracker.ackCode)throw Error('La radio non ha fornito un codice di conferma per questo messaggio.');
   if(tracker.early.has(tracker.ackCode))return {ackCode:tracker.ackCode};
   return await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{const e=Error('Conferma del destinatario non ricevuta: la parte potrebbe essere arrivata.');e.code='ACK_TIMEOUT';tracker.finish(e);},Math.min(0x7fffffff,uint32(sent,6)+this.ackGraceMs));
    tracker.finish=(error,result)=>{clearTimeout(timer);tracker.finish=null;error?reject(error):resolve(result);};
   });
  }finally{signal?.removeEventListener('abort',abort);if(this.direct===tracker)this.direct=null;}
 }
 validatePart(text){
  if(/^MeshImage [a-f0-9]{8}: ti invio un'immagine in [1-9]\d{0,3} parti\. Apri MeshImage e collega il companion, oppure incolla la chat\.$/.test(text)&&text.length<=150)return;
  if(!/^MI1:[a-f0-9]{8}:\d{4}:\d{4}:[A-Za-z0-9_-]+$/.test(text)||text.length>116)throw Error('Parte MI1 non valida.');
 }
 async drain(){
  if(this.draining||!this.ready)return;this.draining=true;
  try{for(let i=0;i<256&&this.ready;i++){const f=await this.command([10],[7,8,10,16,17]);if(f[0]===10)break;}}
  finally{this.draining=false;}
 }
 async send(channel,text){
  if(!this.ready)throw Error('Collega prima il companion.');
  if(!Number.isInteger(channel)||channel<0||channel>63)throw Error('Canale non valido.');
  this.validatePart(text);
  const f=new Uint8Array(7+text.length);f.set([3,0,channel]);new DataView(f.buffer).setUint32(3,Math.floor(Date.now()/1000),true);f.set(new TextEncoder().encode(text),7);
  await this.command(f,[0]);
 }
 cleanup(){
  this.epoch++;this.ready=false;this.contacts=[];
  this.direct?.cancel(Error('Radio scollegata.'));
  this.pending?.finish(Error('Radio scollegata.'));
  if(this.tx&&this.notify)this.tx.removeEventListener('characteristicvaluechanged',this.notify);
  if(this.device&&this.disconnected)this.device.removeEventListener('gattserverdisconnected',this.disconnected);
  this.rx=null;this.tx=null;this.ondisconnect();
 }
 close(){const device=this.device;this.cleanup();if(device?.gatt.connected)device.gatt.disconnect();this.device=null;}
}
root.MeshCoreBLE=MeshCoreBLE;if(typeof module!=='undefined')module.exports=MeshCoreBLE;
})(globalThis);
