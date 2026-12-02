'use strict';
(()=>{
 const button=document.getElementById('network'),label=document.getElementById('updateStatus');
 let busy=false,transfer=false,newVersion=false;
 const supported='serviceWorker' in navigator&&/^https?:$/.test(location.protocol);
 const initialController=supported?navigator.serviceWorker.controller:null;
 function refresh(){
  button.disabled=busy||transfer||!supported;
  button.textContent=busy?'Controllo aggiornamenti…':newVersion?'Aggiorna app':navigator.onLine?'Pronto sul dispositivo':'Modalità offline';
  button.title=transfer?'Aggiornamento disponibile al termine dell’invio':newVersion?'Carica la nuova versione':'Controlla aggiornamenti';
 }
 window.addEventListener('online',refresh);
 window.addEventListener('offline',refresh);
 function report(text){label.textContent=text;label.hidden=false;}
 window.addEventListener('meshimage-transfer',event=>{transfer=event.detail;refresh();});
 if(supported)navigator.serviceWorker.addEventListener('controllerchange',()=>{
  if(initialController){newVersion=true;report('Nuova versione pronta. Premi Aggiorna app in alto per caricarla.');refresh();}
 });
 function waitForActivation(worker){
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>finish(Error('Aggiornamento troppo lento. Riprova.')),30000);
   function finish(error){clearTimeout(timer);worker.removeEventListener('statechange',changed);error?reject(error):resolve();}
   function changed(){if(worker.state==='activated')finish();else if(worker.state==='redundant')finish(Error('Installazione non riuscita. Riprova.'));}
   worker.addEventListener('statechange',changed);changed();
  });
 }
 function refreshAssets(worker){
  return new Promise((resolve,reject)=>{
   const channel=new MessageChannel();
   const timer=setTimeout(()=>finish(Error('Il controllo non risponde. Riprova con una connessione Internet attiva.')),45000);
   function finish(error,result){clearTimeout(timer);channel.port1.close();error?reject(error):resolve(result);}
   channel.port1.onmessage=event=>{
    const result=event.data;
    if(result?.type!=='ASSETS_REFRESHED')return;
    finish(result.error?Error(result.error):null,result);
   };
   worker.postMessage({type:'REFRESH_ASSETS'},[channel.port2]);
  });
 }
 button.onclick=async()=>{
  if(busy||transfer||!supported)return;
  busy=true;refresh();report('Controllo aggiornamenti…');
  try{
   if(!navigator.onLine)throw Error('Sei offline. Connettiti a Internet e riprova.');
   const registration=await navigator.serviceWorker.getRegistration();
   if(!registration)throw Error('App non ancora pronta. Ricarica la pagina e riprova.');
   const previousWorker=registration.active;
   await registration.update();
   const installing=registration.installing||registration.waiting;
   if(installing)await waitForActivation(installing);
   if(registration.active!==previousWorker)newVersion=true;
   const result=await refreshAssets(registration.active);
   if(!result.changed&&!newVersion){report('App già aggiornata.');return;}
   newVersion=true;
   if(transfer){report('Aggiornamento pronto. Termina il trasferimento e premi Aggiorna app.');return;}
   // Always confirm: this also covers queued BLE parts held outside the receive session.
   if(!window.confirm('Aggiornamento pronto. Ricaricare l’app? Le immagini non salvate, le parti ricevute e il testo inserito andranno persi. Salva ciò che ti serve prima di continuare.')){
    report('Aggiornamento pronto. Salva i dati e premi Aggiorna app quando vuoi ricaricare.');return;
   }
   location.reload();
  }catch(error){report(error.message||'Aggiornamento non riuscito. Controlla la connessione e riprova.');}
  finally{busy=false;refresh();}
 };
 refresh();
 if(!supported)report('Per aggiornare l’app usa HTTPS o localhost.');
})();
