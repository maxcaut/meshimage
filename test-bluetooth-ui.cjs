'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const MeshCodec=require('./codec.js');
const ALICE='010203040506'+'11'.repeat(26),BOB='102030405060'+'22'.repeat(26);
const tick=()=>new Promise(setImmediate);
async function scenario(supported){
 const ids=['bleRecover','bleRecoveryStatus','bleConnect','bleDisconnect','bleMode','bleChannelGroup','bleContactGroup','bleChannel','bleContact','bleInterval','bleRetries','bleStatus','bleSend','bleStop','bleProgress','reset','outputBox','allOutput','sendDialog','sendDialogTitle','sendDialogWarning','sendDialogCount','sendDialogBar','sendDialogStatus','sendDialogStop','sendDialogClose'];
 const els=Object.fromEntries(ids.map(id=>[id,{disabled:false,hidden:false,value:'',textContent:'',classList:{toggle(){}},addEventListener(type,fn){this[type]=fn;},showModal(){this.open=true;},close(){this.open=false;},focus(){},replaceChildren(){this.value='';},append(o){if(!this.value)this.value=o.value;}}]));
 els.bleInterval.value='0';els.bleRetries.value='1';els.bleMode.value='channel';els.reset.onclick=()=>{context.session=null;};
 const windowEvents=new Map(),documentEvents=new Map();
 const received=[],sent=[],direct=[];let radio,directImpl=async()=>{};
 class FakeRadio{
  constructor(){radio=this;this.ready=false;this.device={name:'Test'};this.contacts=[{key:ALICE,type:1,name:'Alice'},{key:BOB,type:1,name:'Bob'}];}
  async connect(){this.ready=true;return[{index:1,name:'Images'}];}
  async drain(){}
  async send(channel,text){sent.push({channel,text});}
  async sendDirect(key,text,options){if(text.startsWith('MeshImage '))return;direct.push({key,text,...options});return directImpl(key,text,options);}
  close(){this.ready=false;this.ondisconnect();}
 }
 const context=vm.createContext({CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},window:{dispatchEvent(){},isSecureContext:true,addEventListener:(name,fn)=>windowEvents.set(name,fn)},navigator:{bluetooth:supported?{}:undefined},MeshCoreBLE:FakeRadio,MeshCodec,session:null,receiveParts:async text=>{received.push(text);context.session={};},$:id=>els[id],status:(id,text)=>{els[id].textContent=text;},MutationObserver:class{observe(){}},document:{createElement:()=>({}),addEventListener:(name,fn)=>documentEvents.set(name,fn)},setInterval:()=>1,clearInterval(){},setTimeout,Date,Promise,AbortController});
 vm.runInContext(fs.readFileSync('bluetooth-ui.js','utf8'),context);
 if(!supported){
  assert.equal(els.bleConnect.disabled,true);assert.match(els.bleStatus.textContent,/Beacio/);
  // Model Safari after enabling an extension: capability detection, independent of user agent.
  context.navigator.bluetooth={};windowEvents.get('focus')();
  assert.equal(els.bleConnect.disabled,false);assert.match(els.bleStatus.textContent,/disponibile/);
  delete context.navigator.bluetooth;windowEvents.get('pageshow')();assert.equal(els.bleConnect.disabled,true);
  context.navigator.bluetooth={};documentEvents.get('visibilitychange')();assert.equal(els.bleConnect.disabled,false);
  return;
 }
 await els.bleConnect.onclick();assert.equal(els.bleSend.disabled,false);assert.equal(els.bleChannel.value,'1');
 const part=MeshCodec.messages(Uint8Array.of(1,1,1,1,0))[0];els.allOutput.value=part;
 await els.bleSend.onclick();assert.equal(sent[0].channel,1);assert.match(sent[0].text,/^MeshImage /);assert.equal(sent[1].text,part);assert.match(els.bleProgress.textContent,/completato/);assert.equal(els.sendDialog.open,true);assert.equal(els.sendDialogBar.value,1);assert.equal(els.sendDialogTitle.textContent,'Invio completato');assert.equal(els.sendDialogClose.hidden,false);els.sendDialogClose.onclick();assert.equal(els.sendDialog.open,false);
 radio.onmessage({channel:0,text:`Alice: ${part}`});radio.onmessage({channel:1,text:`Alice: ${part}`});
 await tick();assert.deepEqual(received,[part]);
 radio.onmessage({channel:1,text:`Bob: ${part}`});await tick();assert.equal(received.length,1);
 els.reset.onclick();await tick();radio.onmessage({channel:1,text:`Bob: ${part}`});await tick();assert.equal(received.length,2);
 els.reset.onclick();await tick();
 els.bleMode.value='direct';els.bleMode.onchange();assert.equal(els.bleSend.disabled,true,'explicit recipient selection required');assert.equal(els.bleContactGroup.hidden,false);
 els.bleContact.value=ALICE;els.bleContact.onchange();assert.equal(els.bleSend.disabled,false);
 directImpl=async(key,text,options)=>{if(options.attempt===0)throw Object.assign(Error('Missing ACK'),{code:'ACK_TIMEOUT'});};
 await els.bleSend.onclick();assert.equal(direct.length,2);assert.equal(direct[0].key,ALICE);assert.equal(direct[0].text,part);assert.equal(direct[0].timestamp,direct[1].timestamp);assert.equal(direct[1].attempt,1);assert.match(els.bleProgress.textContent,/confermate dal companion destinatario/);
 radio.onmessage({channel:1,text:`Alice: ${part}`});radio.onmessage({type:'direct',sender:BOB.slice(0,12),text:part});radio.onmessage({type:'direct',sender:ALICE.slice(0,12),text:'garbage'});await tick();assert.equal(received.length,2);
 radio.onmessage({type:'direct',sender:ALICE.slice(0,12),text:part});await tick();assert.equal(received.length,3);
 els.bleContact.value=BOB;els.bleContact.onchange();radio.onmessage({type:'direct',sender:BOB.slice(0,12),text:part});await tick();assert.equal(received.length,3,'must reset before mixing senders');
 els.reset.onclick();await tick();radio.onmessage({type:'direct',sender:BOB.slice(0,12),text:part});await tick();assert.equal(received.length,4);
 const collision={key:BOB.slice(0,12)+'55'.repeat(26),type:1,name:'Ambiguous'};radio.contacts.push(collision);radio.onmessage({type:'direct',sender:BOB.slice(0,12),text:part});await tick();assert.equal(received.length,4);radio.contacts.pop();
 els.allOutput.value=MeshCodec.messages(new Uint8Array(100)).join('\n');
 direct.length=0;directImpl=async()=>{throw Object.assign(Error('Missing ACK'),{code:'ACK_TIMEOUT'});};
 await els.bleSend.onclick();assert.equal(direct.length,2,'stop at failed part after bounded attempts');assert.equal(direct[0].text,direct[1].text);assert.match(els.bleProgress.textContent,/Invio interrotto/);
 direct.length=0;directImpl=async()=>{throw Error('Radio error');};await els.bleSend.onclick();assert.equal(direct.length,1,'never retry command errors');
 direct.length=0;directImpl=async(key,text,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Object.assign(Error('Stopped'),{name:'AbortError'})),{once:true}));
 const sending=els.bleSend.onclick();await tick();assert.equal(els.bleMode.disabled,true);assert.equal(els.bleContact.disabled,true);assert.equal(els.sendDialog.open,true);assert.equal(els.sendDialogWarning.hidden,false);assert.equal(els.sendDialogBar.value,0);let prevented=false;els.sendDialog.cancel({preventDefault(){prevented=true;}});assert.equal(prevented,true);els.sendDialogStop.onclick();await sending;assert.equal(els.sendDialogTitle.textContent,'Invio fermato');assert.equal(els.sendDialogClose.hidden,false);assert.equal(direct.length,1);assert.match(els.bleProgress.textContent,/Invio fermato/);assert.equal(els.bleMode.disabled,false);
 els.reset.onclick();await tick();
 await els.bleRecover.onclick();await tick();assert.match(els.bleRecoveryStatus.textContent,/Recupero terminato/);
 els.bleDisconnect.onclick();assert.equal(els.bleSend.disabled,true);
 // Missing GATT services are diagnostic failures, not cancellation of the device picker.
 radio.connect=async()=>{radio.onprogress('Ricerca servizio MeshCore · tentativo 1/3…');throw Object.assign(Error('Connessione non completata: ricerca servizio MeshCore.'),{name:'NotFoundError',stage:'ricerca servizio MeshCore'});};
 await els.bleConnect.onclick();assert.match(els.bleStatus.textContent,/ricerca servizio MeshCore/);assert.doesNotMatch(els.bleStatus.textContent,/Selezione annullata/);
}
(async()=>{await scenario(false);await scenario(true);console.log('OK: browser fallback, channel/direct selection, ACK retries and identity, bounded failure, stop/cancel, sender/channel isolation, ambiguous prefixes, reset and disconnect UI.');})().catch(e=>{console.error(e);process.exitCode=1;});
