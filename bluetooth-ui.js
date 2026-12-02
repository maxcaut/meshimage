'use strict';
(()=>{
 const radio=new MeshCoreBLE();
 let connecting=false,sending=false,stop=false,poll=null,sendAbort=null;
 let receiveQueue=Promise.resolve(),receiveSource=null;
 const inbox=new Map();
 const supported=()=>window.isSecureContext&&!!navigator.bluetooth;
 let lastSupport=null;
 const directMode=()=>$('bleMode').value==='direct';
 function sendProgress(text,error=false){
  status('bleProgress',text,error);
  status('sendDialogStatus',text,error);
 }
 function updateSendCount(completed,total,unit){
  $('sendDialogBar').max=total;$('sendDialogBar').value=completed;
  $('sendDialogBar').textContent=`${Math.round(completed/total*100)}%`;
  $('sendDialogCount').textContent=`${completed}/${total} parti ${unit}`;
 }
 $('sendDialogStop').onclick=()=>$('bleStop').onclick();
 $('sendDialogClose').onclick=()=>$('sendDialog').close();
 $('sendDialog').addEventListener('cancel',event=>{if(sending)event.preventDefault();});
 function refresh(){
  const direct=directMode();
  $('bleConnect').disabled=!supported()||connecting||radio.ready;
  $('bleDisconnect').disabled=!radio.ready;
  $('bleMode').disabled=sending;
  $('bleChannelGroup').hidden=direct;
  $('bleContactGroup').hidden=!direct;
  $('bleChannel').disabled=!radio.ready||sending;
  $('bleContact').disabled=!radio.ready||sending;
  $('bleInterval').disabled=sending;
  $('bleRetries').disabled=sending;
  $('bleSend').disabled=!radio.ready||sending||!(direct?$('bleContact').value:$('bleChannel').value)||$('outputBox').hidden;
  $('bleStop').disabled=!sending;
  $('bleRecover').disabled=!radio.ready||sending;
 }
 function disconnected(){
  clearInterval(poll);stop=true;
  status('bleStatus','Radio scollegata. Le parti già ricevute restano disponibili.');refresh();
 }
 radio.ondisconnect=disconnected;
 radio.onprogress=text=>status('bleStatus',text);
 function drain(){radio.drain().catch(e=>status('bleStatus',e.message,true));}
 radio.onnotice=drain;
 function processMessage(message){
  const direct=message.type==='direct';
  if(direct!==directMode())return;
  let part,origin;
  if(direct){
   const key=$('bleContact').value;
   if(!key||message.sender!==key.slice(0,12))return;
   // The radio identifies senders using six bytes: reject ambiguous local contacts.
   if(radio.contacts.filter(c=>c.key.startsWith(message.sender)).length!==1)return;
   part=message.text;origin=`direct:${key}`;
  }else{
   if(String(message.channel)!==$('bleChannel').value)return;
   const match=/(?:^|: )(MI1:[a-f0-9]{8}:\d{4}:\d{4}:[A-Za-z0-9_-]{1,93})$/.exec(message.text);
   if(!match)return;
   part=match[1];origin=`channel:${message.channel}:${message.text.slice(0,match.index)}`;
  }
  try{MeshCodec.parse(part);}catch{return;}
  receiveQueue=receiveQueue.then(async()=>{
   if(session&&receiveSource!==null&&receiveSource!==origin){
    status('bleStatus','Parte di un altro mittente ignorata. Azzera la ricezione per cambiare immagine.',true);return;
   }
   await receiveParts(part);if(session)receiveSource=origin;
  }).catch(e=>status('bleStatus',e.message,true));
 }
 radio.onmessage=message=>{
  if(!message.text.includes('MI1:'))return;
  const identity=JSON.stringify([message.type,message.channel,message.sender,message.text]);
  if(!inbox.has(identity)){
   if(inbox.size>=4096){status('bleRecoveryStatus','Archivio della sessione pieno: recupera le parti o incolla la chat.',true);return;}
   inbox.set(identity,message);
  }
  processMessage(message);
 };
 async function recover(){
  if(!radio.ready||sending)return;
  status('bleRecoveryStatus','Lettura della coda del companion…');
  try{
   await radio.drain();
   for(const message of inbox.values())processMessage(message);
   await receiveQueue;
   status('bleRecoveryStatus',`Recupero terminato: ${inbox.size} messaggi MI1 conservati in questa sessione. Le parti della destinazione scelta sono state elaborate. I messaggi già prelevati da un’altra app vanno incollati dalla chat.`);
  }catch(e){status('bleRecoveryStatus',e.message,true);}
 }
 $('bleRecover').onclick=recover;
 function addOption(select,value,label,disabled=false){
  const o=document.createElement('option');o.value=value;o.textContent=label;o.disabled=disabled;select.append(o);
 }
 $('bleConnect').onclick=async()=>{
  connecting=true;refresh();status('bleStatus','Seleziona il companion e attendi la lettura di canali e contatti…');
  try{
   inbox.clear();
   const channels=await radio.connect();
   $('bleChannel').replaceChildren();$('bleContact').replaceChildren();
   for(const c of channels)addOption($('bleChannel'),String(c.index),`${c.index} · ${c.name}`);
   const contacts=radio.contacts.filter(c=>c.type===1);
   // A placeholder prevents a direct message being sent to a preselected contact.
   addOption($('bleContact'),'','Seleziona un contatto');
   for(const c of contacts){
    const ambiguous=radio.contacts.filter(other=>other.key.startsWith(c.key.slice(0,12))).length!==1;
    addOption($('bleContact'),c.key,`${c.name||'Senza nome'} · ${c.key.slice(0,12)}${ambiguous?' · prefisso ambiguo':''}`,ambiguous);
   }
   $('bleContact').value='';
   status('bleStatus',`Collegato a ${radio.device.name||'MeshCore'}. ${channels.length} canali e ${contacts.length} contatti personali. Scegli la destinazione prima del trasferimento.`);
   drain();poll=setInterval(drain,10000);
  }catch(e){status('bleStatus',e.name==='NotFoundError'&&!e.stage?'Selezione annullata o nessun companion disponibile.':e.message,true);}
  finally{connecting=false;refresh();}
 };
 $('bleDisconnect').onclick=()=>radio.close();
 $('bleChannel').onchange=()=>{refresh();for(const m of inbox.values())processMessage(m);};
 $('bleContact').onchange=()=>{refresh();for(const m of inbox.values())processMessage(m);};
 $('bleMode').onchange=()=>{
  refresh();sendProgress(directMode()?'Ogni parte attende la conferma del companion destinatario.':'La conferma della radio non garantisce la consegna al destinatario.');
 };
 $('bleStop').onclick=()=>{
  stop=true;sendAbort?.abort();$('sendDialogStop').disabled=true;
  sendProgress('Arresto richiesto: una parte già affidata alla radio può essere ancora trasmessa.');
 };
 async function pause(interval){
  const until=Date.now()+interval;
  while(!stop&&Date.now()<until)await new Promise(r=>setTimeout(r,Math.min(250,until-Date.now())));
 }
 $('bleSend').onclick=async()=>{
  if(sending||!radio.ready)return;
  const direct=directMode(),key=$('bleContact').value,channel=Number($('bleChannel').value);
  if(!(direct?key:$('bleChannel').value))return;
  const parts=$('allOutput').value.trim().split('\n');
  const interval=Number($('bleInterval').value),retries=Number($('bleRetries').value);
  try{parts.forEach(MeshCodec.parse);}catch(e){sendProgress(e.message,true);return;}
  sending=true;window.dispatchEvent(new CustomEvent('meshimage-transfer',{detail:true}));stop=false;sendAbort=new AbortController();refresh();let completed=0;
  const unit=direct?'confermate dal companion destinatario':'accettate dalla radio';
  $('sendDialogTitle').textContent='Invio in corso';
  $('sendDialogWarning').hidden=false;$('sendDialogStop').hidden=false;$('sendDialogStop').disabled=false;$('sendDialogClose').hidden=true;
  updateSendCount(0,parts.length,unit);sendProgress('Preparazione della prima parte…');
  $('sendDialog').showModal();
  try{
   const first=MeshCodec.parse(parts[0]),notice=MeshCodec.announcement(first.id,first.total);
   sendProgress('Invio avviso leggibile nella chat…');
   if(direct)await radio.sendDirect(key,notice,{signal:sendAbort.signal});
   else await radio.send(channel,notice);
   await pause(interval);
   for(const part of parts){
    if(stop)break;
    if(direct){
     // A retry preserves message identity; only the protocol attempt byte changes.
     const timestamp=Math.floor(Date.now()/1000);
     for(let attempt=0;attempt<=retries;attempt++){
      if(stop)break;
      sendProgress(`Parte ${completed+1}/${parts.length} · tentativo ${attempt+1}/${retries+1}: attendo conferma del destinatario…`);
      try{await radio.sendDirect(key,part,{attempt,timestamp,signal:sendAbort.signal});break;}
      catch(e){
       if(e.code!=='ACK_TIMEOUT'||attempt===retries||stop)throw e;
       sendProgress(`Conferma mancante per la parte ${completed+1}. Attendo prima del reinvio…`);
       await pause(interval);
      }
     }
     if(stop)break;
    }else{
     sendProgress(`Invio parte ${completed+1}/${parts.length} alla radio…`);
     await radio.send(channel,part);
    }
    completed++;updateSendCount(completed,parts.length,unit);
    sendProgress(`${completed}/${parts.length} parti ${unit}.`);
    if(completed<parts.length)await pause(interval);
   }
   sendProgress(`${stop?'Invio fermato':'Invio completato'}: ${completed}/${parts.length} parti ${unit}. ${stop?'Un nuovo invio riparte dalla prima parte; i duplicati sono ignorati dal destinatario.':'Controlla in MeshImage sul destinatario che l’immagine sia completa.'}`);
  }catch(e){
   const text=stop||e.name==='AbortError'?'Invio fermato. Una parte già inviata può ancora arrivare.':`${e.message} Invio interrotto.`;
   sendProgress(`${text} ${completed}/${parts.length} parti ${unit}. Un nuovo invio riparte dalla prima parte.`,!stop);
  }finally{
   $('sendDialogTitle').textContent=completed===parts.length?'Invio completato':stop?'Invio fermato':'Invio interrotto';
   $('sendDialogWarning').hidden=true;$('sendDialogStop').hidden=true;$('sendDialogClose').hidden=false;
   sending=false;window.dispatchEvent(new CustomEvent('meshimage-transfer',{detail:false}));sendAbort=null;refresh();$('sendDialogClose').focus();
  }
 };
 const reset=$('reset').onclick;
 $('reset').onclick=()=>{receiveQueue=receiveQueue.then(()=>{reset();receiveSource=null;});};
 new MutationObserver(refresh).observe($('outputBox'),{attributes:true,attributeFilter:['hidden']});
 function recheckSupport(){
  const available=supported();
  if(available!==lastSupport&&!connecting&&!radio.ready){
   status('bleStatus',available?'Bluetooth web disponibile. Collega un companion MeshCore BLE.':window.isSecureContext?'Bluetooth web non disponibile. Su Android usa Chrome. Su iPhone apri in Safari, abilita Beacio per questo sito e ricarica la pagina.':'Per collegare la radio apri MeshImage via HTTPS o localhost.',!available);
  }
  lastSupport=available;refresh();
 }
 window.addEventListener('focus',recheckSupport);
 window.addEventListener('pageshow',recheckSupport);
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)recheckSupport();
  else if(sending)sendProgress('Pagina in background: il trasferimento può essere sospeso. Torna qui per controllare lo stato.');
 });
 recheckSupport();
})();
