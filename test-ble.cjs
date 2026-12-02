'use strict';
const assert=require('node:assert/strict');
const MeshCoreBLE=require('./meshcore-ble.js');
const MeshCodec=require('./codec.js');
globalThis.isSecureContext=true;
const ALICE='010203040506'+'11'.repeat(26),BOB='102030405060'+'22'.repeat(26);
const keyBytes=key=>Uint8Array.from(key.match(/../g),n=>parseInt(n,16));
class Target{
 constructor(){this.listeners=new Map();}
 addEventListener(type,fn){this.listeners.set(type,fn);}
 removeEventListener(type,fn){if(this.listeners.get(type)===fn)this.listeners.delete(type);}
 emit(type,event){this.listeners.get(type)?.(event);}
}
function channel(index,name){const f=new Uint8Array(50);f.set([18,index]);f.set(new TextEncoder().encode(name),2);return f;}
function contact(key,name,type=1){const f=new Uint8Array(148);f[0]=3;f.set(keyBytes(key),1);f[33]=type;f.set(new TextEncoder().encode(name),100);return f;}
function uintFrame(code,n){const f=new Uint8Array(5);f[0]=code;new DataView(f.buffer).setUint32(1,n,true);return f;}
function ack(code){const f=new Uint8Array(9);f.set(uintFrame(0x82,code));return f;}
function sent(code,timeout=0){const f=new Uint8Array(10);f[0]=6;new DataView(f.buffer).setUint32(2,code,true);new DataView(f.buffer).setUint32(6,timeout,true);return f;}
function message(text,v3=false,ch=0){const offset=v3?4:1,f=new Uint8Array(offset+7+text.length);f[0]=v3?17:8;f[offset]=ch;f.set(new TextEncoder().encode(text),offset+7);return f;}
function directMessage(key,text,v3=false){const offset=v3?4:1,f=new Uint8Array(offset+12+text.length);f[0]=v3?16:7;f.set(keyBytes(key).slice(0,6),offset);f.set(new TextEncoder().encode(text),offset+12);return f;}
function mock(){
 const tx=new Target(),device=new Target(),writes=[],inbox=[];let active=0,maximum=0,drop=false;
 const state={holdWrite:false,autoAck:'normal',ackCode:0x12345678,contactFrames:[contact(ALICE,'Alice'),contact(BOB,'Bob'),contact('33'.repeat(32),'Repeater',2)]};
 function respond(f){const storage=new Uint8Array(f.length+6);storage.set(f,3);tx.emit('characteristicvaluechanged',{target:{value:new DataView(storage.buffer,3,f.length)}});}
 const rx={async writeValueWithResponse(bytes){
  writes.push([...bytes]);maximum=Math.max(maximum,++active);
  await new Promise(r=>setTimeout(r,1));
  if(drop){active--;return;}
  const cmd=bytes[0];
  if(cmd===1)respond(Uint8Array.of(5));
  else if(cmd===22)respond(Uint8Array.of(13,3));
  else if(cmd===31)respond(bytes[1]<2?channel(bytes[1],bytes[1]?'Images':'Public'):Uint8Array.of(1,2));
  else if(cmd===4){respond(uintFrame(2,state.contactFrames.length));for(const c of state.contactFrames)respond(c);respond(uintFrame(4,0));}
  else if(cmd===3)respond(Uint8Array.of(0));
  else if(cmd===2){
   if(state.autoAck==='early')respond(ack(state.ackCode));
   respond(sent(state.ackCode));
   if(state.autoAck==='normal')queueMicrotask(()=>respond(ack(state.ackCode)));
   if(state.autoAck==='wrong')queueMicrotask(()=>respond(ack(state.ackCode+1)));
  }
  else if(cmd===10)respond(inbox.shift()||Uint8Array.of(10));
  if(state.holdWrite)return new Promise(()=>{});
  await new Promise(r=>setTimeout(r,1));active--;
 }};
 tx.startNotifications=async()=>{};
 device.name='MeshCore test';device.gatt={connected:false,async connect(){this.connected=true;return this;},async getPrimaryService(){return{getCharacteristic:async uuid=>uuid.startsWith('6e400002')?rx:tx};},disconnect(){this.connected=false;device.emit('gattserverdisconnected');}};
 return{device,writes,inbox,respond,state,get maximum(){return maximum;},set drop(value){drop=value;}};
}
const tick=()=>new Promise(r=>setTimeout(r,5));
(async()=>{
 let m=mock();Object.defineProperty(globalThis,'navigator',{configurable:true,value:{bluetooth:{requestDevice:async options=>{assert.equal(options.filters[0].services[0],'6e400001-b5a3-f393-e0a9-e50e24dcca9e');return m.device;}}}});
 const radio=new MeshCoreBLE(),received=[];radio.onmessage=x=>received.push(x);radio.ackGraceMs=15;
 assert.deepEqual(await radio.connect(),[{index:0,name:'Public'},{index:1,name:'Images'}]);
 assert.deepEqual(m.writes.map(f=>f[0]),[1,22,31,31,31,4]);
 assert.deepEqual(radio.contacts.map(c=>[c.key,c.name,c.type]),[[ALICE,'Alice',1],[BOB,'Bob',1],['33'.repeat(32),'Repeater',2]]);
 const part=MeshCodec.messages(Uint8Array.of(1,1,1,1,0))[0];
 await Promise.all([radio.send(1,part),radio.send(1,part)]);
 assert.equal(m.maximum,1,'commands must be serialized');
 const channelSent=m.writes.find(f=>f[0]===3);assert.deepEqual(channelSent.slice(0,3),[3,0,1]);assert.equal(new TextDecoder().decode(Uint8Array.from(channelSent.slice(7))),part);
 m.inbox.push(message(`Alice: ${part}`),message(`Bob: ${part}`,true,1),directMessage(ALICE,part),directMessage(BOB,part,true));await radio.drain();
 assert.deepEqual(received,[{channel:0,text:`Alice: ${part}`},{channel:1,text:`Bob: ${part}`},{type:'direct',sender:ALICE.slice(0,12),text:part},{type:'direct',sender:BOB.slice(0,12),text:part}]);
 for(const code of [7,8,16,17])radio.frame(Uint8Array.of(code));assert.equal(received.length,4,'truncated frames ignored');
 assert.equal((await radio.sendDirect(ALICE,part,{attempt:1,timestamp:123456})).ackCode,m.state.ackCode);
 const directSent=m.writes.find(f=>f[0]===2);
 assert.deepEqual(directSent.slice(0,3),[2,0,1]);assert.equal(new DataView(Uint8Array.from(directSent).buffer).getUint32(3,true),123456);
 assert.deepEqual(directSent.slice(7,13),[1,2,3,4,5,6]);assert.equal(new TextDecoder().decode(Uint8Array.from(directSent.slice(13))),part);
 m.state.autoAck='early';await radio.sendDirect(ALICE,part);
 m.state.autoAck='wrong';await assert.rejects(radio.sendDirect(ALICE,part),{code:'ACK_TIMEOUT'});assert.equal(radio.ready,true,'missing delivery ACK must not disconnect GATT');
 m.state.autoAck=null;const waiting=radio.sendDirect(ALICE,part);await tick();
 let completed=false;waiting.then(()=>{completed=true;});
 await radio.command([10],[10]);assert.equal(completed,false,'NO_MORE_MESSAGES must not satisfy delivery ACK');
 await assert.rejects(radio.sendDirect(BOB,part),/già in attesa/);
 m.respond(ack(m.state.ackCode));await waiting;
 const ctrl=new AbortController(),cancelled=radio.sendDirect(ALICE,part,{signal:ctrl.signal});await tick();ctrl.abort();await assert.rejects(cancelled,{name:'AbortError'});
 const before=m.writes.length;await assert.rejects(radio.sendDirect(ALICE,part,{signal:ctrl.signal}),{name:'AbortError'});assert.equal(m.writes.length,before);
 await assert.rejects(radio.sendDirect('33'.repeat(32),part),/contatto personale/);
 radio.contacts.push({key:ALICE.slice(0,12)+'44'.repeat(26),type:1,name:'Collision'});await assert.rejects(radio.sendDirect(ALICE,part),/ambiguo/);radio.contacts.pop();
 await assert.rejects(radio.send(1,'not an image'));await assert.rejects(radio.sendDirect(ALICE,'not an image'));
 const lost=radio.sendDirect(ALICE,part);await tick();m.device.gatt.disconnect();await assert.rejects(lost,/scollegata/);assert.equal(radio.ready,false);
 m=mock();await radio.connect();m.drop=true;const pending=radio.command([10],[10]),queued=radio.command([10],[10]);
 m.device.gatt.disconnect();await assert.rejects(pending,/scollegata/);await assert.rejects(queued,/scollegata/);
 m=mock();await radio.connect();m.drop=true;
 await assert.rejects(radio.command([10],[10],10),e=>e.code==='COMMAND_TIMEOUT'&&e.written&&!e.replied&&/Scrittura Bluetooth completata/.test(e.message));assert.equal(radio.ready,false);assert.equal(m.device.gatt.connected,false);
 m=mock();await radio.connect();m.state.holdWrite=true;
 await assert.rejects(radio.command([10],[10],10),e=>e.code==='COMMAND_TIMEOUT'&&!e.written&&e.replied&&/risposta MeshCore è arrivata/.test(e.message));assert.equal(radio.ready,false,'GATT write timeout must fire even after a response notification');
 m=mock();await radio.connect();m.drop=true;
 // A bridge write that never settles and never delivers a notification.
 radio.rx.writeValueWithResponse=()=>new Promise(()=>{});
 await assert.rejects(radio.command([10],[10],10),e=>e.code==='COMMAND_TIMEOUT'&&!e.written&&!e.replied&&/abbinamento o PIN/.test(e.message));
 // The first command gets the longer pairing budget; later commands keep their default.
 m=mock();const originalCommand=radio.command;const budgets=[];
 radio.command=function(bytes,expected,timeout,...rest){budgets.push([bytes[0],timeout]);return originalCommand.call(this,bytes,expected,timeout,...rest);};
 await radio.connect();assert.deepEqual(budgets.slice(0,2),[[1,30000],[22,undefined]]);radio.command=originalCommand;radio.close();
 m=mock();m.state.contactFrames=[];await radio.connect();assert.deepEqual(radio.contacts,[]);radio.close();
 m=mock();m.state.contactFrames=[Uint8Array.of(3)];await assert.rejects(radio.connect(),/Contatto non valido/);assert.equal(radio.ready,false);
 radio.close();
 // Safari/extension regression: getPrimaryService reports a disconnected GATT server.
 radio.setupDelayMs=0;radio.stateWaitMs=10;
 m=mock();let discoveries=0,connections=0;
 let getService=m.device.gatt.getPrimaryService.bind(m.device.gatt),connectGatt=m.device.gatt.connect.bind(m.device.gatt);
 m.device.gatt.connect=async()=>{connections++;return connectGatt();};
 m.device.gatt.getPrimaryService=async()=>{
  if(++discoveries===1){m.device.gatt.connected=false;m.device.emit('gattserverdisconnected');throw Object.assign(Error('GATT Server is disconnected. Cannot retrieve services.'),{name:'NetworkError'});}
  return getService();
 };
 const progress=[];radio.onprogress=text=>progress.push(text);
 await radio.connect();assert.equal(connections,2);assert.equal(discoveries,2);assert.equal(radio.ready,true);
 assert.equal(m.writes.filter(f=>f[0]===1).length,1,'startup retries must not repeat protocol commands');
 assert.ok(progress.some(text=>text.includes('2/3')));radio.close();
 // connect() may settle before the bridge exposes connected=true.
 m=mock();let checkedBeforeReady=false;
 m.device.gatt.connect=async()=>{const server=m.device.gatt;setTimeout(()=>{server.connected=true;},2);return server;};
 getService=m.device.gatt.getPrimaryService.bind(m.device.gatt);
 m.device.gatt.getPrimaryService=async()=>{if(!m.device.gatt.connected)checkedBeforeReady=true;return getService();};
 await radio.connect();assert.equal(checkedBeforeReady,false);radio.close();
 // Use the connected server returned by connect(), even if device.gatt is another wrapper.
 m=mock();const actualServer=m.device.gatt;
 m.device.gatt={connected:false,connect:()=>actualServer.connect(),disconnect:()=>actualServer.disconnect()};
 await radio.connect();await radio.send(1,part);assert.equal(radio.server,actualServer);radio.close();assert.equal(actualServer.connected,false);
 // Recovery also covers a link drop during characteristic discovery: start afresh.
 m=mock();getService=m.device.gatt.getPrimaryService.bind(m.device.gatt);let characteristics=0;
 m.device.gatt.getPrimaryService=async()=>{
  const service=await getService(),getChar=service.getCharacteristic;
  service.getCharacteristic=async uuid=>{
   if(++characteristics===1){m.device.gatt.connected=false;m.device.emit('gattserverdisconnected');throw Object.assign(Error('GATT disconnected'),{name:'NetworkError'});}
   return getChar(uuid);
  };return service;
 };
 await radio.connect();assert.equal(radio.ready,true);radio.close();
 // Exhaustion is bounded and keeps a diagnostic stage; no radio messages are sent.
 m=mock();connections=0;discoveries=0;
 m.device.gatt.connect=async()=>{connections++;return m.device.gatt;};
 m.device.gatt.getPrimaryService=async()=>{discoveries++;throw Error('must not discover while disconnected');};
 await assert.rejects(radio.connect(),e=>e.code==='GATT_DISCONNECTED'&&e.stage==='apertura Bluetooth');
 assert.equal(connections,3);assert.equal(discoveries,0);assert.equal(m.writes.length,0);assert.equal(radio.ready,false);
 // Permissions and missing services cannot be fixed by retrying the connection.
 for(const name of ['NotAllowedError','SecurityError','NotFoundError']){
  m=mock();discoveries=0;
  m.device.gatt.getPrimaryService=async()=>{discoveries++;throw Object.assign(Error('Service unavailable'),{name});};
  await assert.rejects(radio.connect(),e=>e.name===name&&e.stage==='ricerca servizio MeshCore');assert.equal(discoveries,1);assert.equal(m.writes.length,0);
 }
 radio.close();
 console.log('OK: BLE startup recovery (delayed state, transient disconnect, fresh discovery, distinct GATT wrappers), bounded attempts and diagnostic errors.');
 console.log('OK: BLE handshake, streaming contacts, channels, serialized writes, direct/channel legacy+V3, ACK matching/early/wrong/missing, cancellation, ambiguous contacts, disconnects and timeouts.');
})().catch(e=>{console.error(e);process.exitCode=1;});
